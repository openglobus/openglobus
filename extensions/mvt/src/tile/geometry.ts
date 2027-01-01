import earcut from "earcut";

/**
 * Meshes of the line and polygon features of a vector tile, built in the decoding worker.
 * Coordinates are tile-local, scaled so that every tile is GEOMETRY_EXTENT wide whatever
 * its own extent is.
 */

/** Tile width in the mesh coordinates. */
export const GEOMETRY_EXTENT = 8192;

/** A tile is cut in MASK_SIZE x MASK_SIZE cells to tell which of its parts have geometry. */
export const MASK_SIZE = 16;

/** 32-bit words in a mask. */
export const MASK_WORDS = (MASK_SIZE * MASK_SIZE) / 32;

/**
 * Line vertex, 12 bytes:
 *   0  Int16 x, y      point on the line
 *   4  Int8 ex, ey     way to the line edge: a unit of line half width is EXTRUDE_SCALE
 *   6  Int8 side       1 left edge, -1 right edge, 0 on the line
 *   7  Int8 -
 *   8  Float32 dist    length of the line up to the point, for dashes
 */
export const LINE_VERTEX_BYTES = 12;

/** Polygon vertex: Int16 x, y. */
export const FILL_VERTEX_BYTES = 4;

/** Extrude vector length of one line half width. */
export const EXTRUDE_SCALE = 63;

// A join sharper than this is cut: the miter of a hairpin turn would be a long spike
const MITER_LIMIT = 2;

/**
 * Longest piece of a line, a longer segment is cut in pieces. A line is drawn on the terrain surface
 * at its points and straight between them, so a long straight segment would cut through the hills.
 */
export const LINE_STEP = GEOMETRY_EXTENT / 64;

// Pieces a segment is cut in at most
const MAX_PIECES = 256;

// A line cut at the tile border ends square there, a line crossing the border at an angle then has a notch
// in it. An end that leaves the tile is moved on along the line, so the cut is out of the tile.
const BORDER_EXTENSION = GEOMETRY_EXTENT / 16;

const INT16_MIN = -32768;
const INT16_MAX = 32767;

function clampInt16(v: number): number {
    return v < INT16_MIN ? INT16_MIN : v > INT16_MAX ? INT16_MAX : Math.round(v);
}

/**
 * Growing mesh: a vertex buffer of fixed size vertices and triangle indexes.
 */
export class MeshWriter {
    public vertexBytes: number;
    public vertexCount: number;
    public indexCount: number;
    public indexes: Uint32Array;
    protected _buffer: ArrayBuffer;
    protected _i16: Int16Array;
    protected _i8: Int8Array;
    protected _f32: Float32Array;

    constructor(vertexBytes: number) {
        this.vertexBytes = vertexBytes;
        this.vertexCount = 0;
        this.indexCount = 0;
        this.indexes = new Uint32Array(1024);
        this._buffer = new ArrayBuffer(vertexBytes * 512);
        this._i16 = new Int16Array(this._buffer);
        this._i8 = new Int8Array(this._buffer);
        this._f32 = new Float32Array(this._buffer);
    }

    protected _reserveVertices(count: number) {
        const need = (this.vertexCount + count) * this.vertexBytes;
        if (need > this._buffer.byteLength) {
            const buffer = new ArrayBuffer(Math.max(need, this._buffer.byteLength * 2));
            new Uint8Array(buffer).set(new Uint8Array(this._buffer));
            this._buffer = buffer;
            this._i16 = new Int16Array(buffer);
            this._i8 = new Int8Array(buffer);
            this._f32 = new Float32Array(buffer);
        }
    }

    public addLineVertex(x: number, y: number, ex: number, ey: number, side: number, dist: number): number {
        this._reserveVertices(1);
        const v = this.vertexCount++;
        const b = v * LINE_VERTEX_BYTES;
        this._i16[b >> 1] = clampInt16(x);
        this._i16[(b >> 1) + 1] = clampInt16(y);
        this._i8[b + 4] = Math.round(ex * EXTRUDE_SCALE);
        this._i8[b + 5] = Math.round(ey * EXTRUDE_SCALE);
        this._i8[b + 6] = side;
        this._i8[b + 7] = 0;
        this._f32[(b >> 2) + 2] = dist;
        return v;
    }

    public addFillVertex(x: number, y: number): number {
        this._reserveVertices(1);
        const v = this.vertexCount++;
        this._i16[v * 2] = clampInt16(x);
        this._i16[v * 2 + 1] = clampInt16(y);
        return v;
    }

    public addTriangle(a: number, b: number, c: number) {
        if (this.indexCount + 3 > this.indexes.length) {
            const indexes = new Uint32Array(this.indexes.length * 2);
            indexes.set(this.indexes);
            this.indexes = indexes;
        }
        const i = this.indexCount;
        this.indexes[i] = a;
        this.indexes[i + 1] = b;
        this.indexes[i + 2] = c;
        this.indexCount = i + 3;
    }

    /** Vertex data cut to its size. */
    public getVertices(): ArrayBuffer {
        return this._buffer.slice(0, this.vertexCount * this.vertexBytes);
    }

    /** Indexes cut to their size. */
    public getIndexes(): Uint32Array {
        return this.indexes.slice(0, this.indexCount);
    }
}

// Whether the line end at the point goes out of the tile: it is on a border of the tile or behind it,
// and heads away from the tile. An end that heads into the tile is a real end of the line: tiles have
// a margin, moving such an end on would draw a line that isn't there.
function leavesTile(x: number, y: number, dx: number, dy: number): boolean {
    return (
        (x <= 0 && dx < 0) || (y <= 0 && dy < 0) || (x >= GEOMETRY_EXTENT && dx > 0) || (y >= GEOMETRY_EXTENT && dy > 0)
    );
}

/**
 * Sets the mask cells the segment goes through.
 * @param {Uint32Array} mask - Mask, MASK_WORDS words.
 * @param {number} offset - First word of the mask in the array.
 */
export function markSegment(mask: Uint32Array, offset: number, x0: number, y0: number, x1: number, y1: number) {
    const k = MASK_SIZE / GEOMETRY_EXTENT;

    let cx0 = x0 * k,
        cy0 = y0 * k,
        cx1 = x1 * k,
        cy1 = y1 * k;

    // Half a cell steps don't miss a cell the segment crosses by more than its corner
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(cx1 - cx0), Math.abs(cy1 - cy0)) * 2));

    // A segment far out of the tile isn't walked along
    if (steps > MASK_SIZE * 8) {
        markBox(mask, offset, Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1));
        return;
    }

    const dx = (cx1 - cx0) / steps,
        dy = (cy1 - cy0) / steps;

    for (let i = 0; i <= steps; i++) {
        const cx = Math.floor(cx0 + dx * i),
            cy = Math.floor(cy0 + dy * i);
        if (cx >= 0 && cy >= 0 && cx < MASK_SIZE && cy < MASK_SIZE) {
            const bit = cy * MASK_SIZE + cx;
            mask[offset + (bit >> 5)] |= 1 << (bit & 31);
        }
    }
}

/**
 * Sets the mask cells of the box.
 * @param {Uint32Array} mask - Mask, MASK_WORDS words.
 * @param {number} offset - First word of the mask in the array.
 */
export function markBox(mask: Uint32Array, offset: number, minX: number, minY: number, maxX: number, maxY: number) {
    const k = MASK_SIZE / GEOMETRY_EXTENT;

    const cx0 = Math.max(0, Math.floor(minX * k)),
        cy0 = Math.max(0, Math.floor(minY * k)),
        cx1 = Math.min(MASK_SIZE - 1, Math.floor(maxX * k)),
        cy1 = Math.min(MASK_SIZE - 1, Math.floor(maxY * k));

    for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
            const bit = cy * MASK_SIZE + cx;
            mask[offset + (bit >> 5)] |= 1 << (bit & 31);
        }
    }
}

/**
 * Whether the mask has a set cell in the box.
 * @param {Uint32Array} mask - Mask, MASK_WORDS words.
 */
export function maskHasBox(mask: Uint32Array, minX: number, minY: number, maxX: number, maxY: number): boolean {
    const k = MASK_SIZE / GEOMETRY_EXTENT;

    const cx0 = Math.max(0, Math.floor(minX * k)),
        cy0 = Math.max(0, Math.floor(minY * k)),
        cx1 = Math.min(MASK_SIZE - 1, Math.floor(maxX * k)),
        cy1 = Math.min(MASK_SIZE - 1, Math.floor(maxY * k));

    for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
            const bit = cy * MASK_SIZE + cx;
            if (mask[bit >> 5] & (1 << (bit & 31))) {
                return true;
            }
        }
    }

    return false;
}

/**
 * Adds a line to the mesh: two vertices at every point, on the left and on the right of the line,
 * each with the way to its edge of the line. The line width is applied when the line is drawn.
 * @param {MeshWriter} mesh - Line mesh.
 * @param {number[]} part - Line points as [x0, y0, x1, y1, ...] in the tile coordinates.
 * @param {number} scale - GEOMETRY_EXTENT by the tile extent.
 * @param {Uint32Array} [mask] - Mask the cells of the line are set in.
 * @param {number} [maskOffset=0] - First word of the mask.
 * @param {number} [maxStep=LINE_STEP] - Longest piece of the line, longer segments are cut in pieces.
 */
export function addLine(
    mesh: MeshWriter,
    part: number[],
    scale: number,
    mask?: Uint32Array,
    maskOffset: number = 0,
    maxStep: number = LINE_STEP
) {
    // Points without the repeated ones
    let xs: number[] = [],
        ys: number[] = [];

    for (let i = 0; i < part.length; i += 2) {
        const x = part[i] * scale,
            y = part[i + 1] * scale;
        const n = xs.length;
        if (!n || x !== xs[n - 1] || y !== ys[n - 1]) {
            xs.push(x);
            ys.push(y);
        }
    }

    let n = xs.length;

    if (n < 2) {
        return;
    }

    const closed = n > 2 && xs[0] === xs[n - 1] && ys[0] === ys[n - 1];

    if (closed) {
        // The first point stands for the last one
        n--;
    }

    if (mask) {
        for (let i = 1; i < xs.length; i++) {
            markSegment(mask, maskOffset, xs[i - 1], ys[i - 1], xs[i], ys[i]);
        }
    }

    let dist = 0;

    if (!closed) {
        // Ends that leave the tile go on along the line
        let dx = xs[0] - xs[1],
            dy = ys[0] - ys[1],
            l = Math.sqrt(dx * dx + dy * dy);

        if (leavesTile(xs[0], ys[0], dx, dy)) {
            xs[0] += (dx / l) * BORDER_EXTENSION;
            ys[0] += (dy / l) * BORDER_EXTENSION;
            dist = -BORDER_EXTENSION;
        }

        dx = xs[n - 1] - xs[n - 2];
        dy = ys[n - 1] - ys[n - 2];
        l = Math.sqrt(dx * dx + dy * dy);

        if (leavesTile(xs[n - 1], ys[n - 1], dx, dy)) {
            xs[n - 1] += (dx / l) * BORDER_EXTENSION;
            ys[n - 1] += (dy / l) * BORDER_EXTENSION;
        }
    }

    if (maxStep > 0 && maxStep < Infinity) {
        const sx: number[] = [],
            sy: number[] = [];

        const segments = closed ? n : n - 1;

        for (let i = 0; i < segments; i++) {
            const j = (i + 1) % n;
            const x0 = xs[i],
                y0 = ys[i],
                x1 = xs[j],
                y1 = ys[j];

            sx.push(x0);
            sy.push(y0);

            // What is out of the tile isn't drawn
            if (
                Math.max(x0, x1) < -maxStep ||
                Math.max(y0, y1) < -maxStep ||
                Math.min(x0, x1) > GEOMETRY_EXTENT + maxStep ||
                Math.min(y0, y1) > GEOMETRY_EXTENT + maxStep
            ) {
                continue;
            }

            const len = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
            const pieces = Math.min(MAX_PIECES, Math.ceil(len / maxStep));

            for (let k = 1; k < pieces; k++) {
                const t = k / pieces;
                sx.push(x0 + (x1 - x0) * t);
                sy.push(y0 + (y1 - y0) * t);
            }
        }

        if (!closed) {
            sx.push(xs[n - 1]);
            sy.push(ys[n - 1]);
        }

        xs = sx;
        ys = sy;
        n = xs.length;
    }

    // Left and right vertices the next segment starts from
    let prevLeft = -1,
        prevRight = -1;

    const count = closed ? n + 1 : n;

    for (let k = 0; k < count; k++) {
        const i = k % n;
        const x = xs[i],
            y = ys[i];

        const hasPrev = closed || k > 0,
            hasNext = closed || k < n - 1;

        const ip = (i - 1 + n) % n,
            inx = (i + 1) % n;

        // Directions of the segments to and from the point
        let dxIn = 0,
            dyIn = 0,
            dxOut = 0,
            dyOut = 0;

        if (hasPrev) {
            dxIn = x - xs[ip];
            dyIn = y - ys[ip];
            const l = Math.sqrt(dxIn * dxIn + dyIn * dyIn);
            dxIn /= l;
            dyIn /= l;
            if (k > 0) {
                dist += l;
            }
        }

        if (hasNext) {
            dxOut = xs[inx] - x;
            dyOut = ys[inx] - y;
            const l = Math.sqrt(dxOut * dxOut + dyOut * dyOut);
            dxOut /= l;
            dyOut /= l;
        }

        if (!hasPrev) {
            dxIn = dxOut;
            dyIn = dyOut;
        }

        if (!hasNext) {
            dxOut = dxIn;
            dyOut = dyIn;
        }

        // Left normals of the segments, y is down in a tile
        const nxIn = dyIn,
            nyIn = -dxIn,
            nxOut = dyOut,
            nyOut = -dxOut;

        // The miter is along the sum of the normals, 1 / cos of the half turn long
        const d = 1 + nxIn * nxOut + nyIn * nyOut;
        const miter = d > 1e-6 ? Math.sqrt(2 / d) : Infinity;

        let left: number, right: number;

        if (miter <= MITER_LIMIT) {
            const mx = (nxIn + nxOut) / d,
                my = (nyIn + nyOut) / d;

            left = mesh.addLineVertex(x, y, mx, my, 1, dist);
            right = mesh.addLineVertex(x, y, -mx, -my, -1, dist);

            if (prevLeft !== -1) {
                mesh.addTriangle(prevLeft, prevRight, left);
                mesh.addTriangle(prevRight, right, left);
            }
        } else {
            // A sharp turn: the incoming segment ends square, the outgoing one starts square,
            // and a triangle fills the outer corner between them
            const inLeft = mesh.addLineVertex(x, y, nxIn, nyIn, 1, dist),
                inRight = mesh.addLineVertex(x, y, -nxIn, -nyIn, -1, dist);

            if (prevLeft !== -1) {
                mesh.addTriangle(prevLeft, prevRight, inLeft);
                mesh.addTriangle(prevRight, inRight, inLeft);
            }

            left = mesh.addLineVertex(x, y, nxOut, nyOut, 1, dist);
            right = mesh.addLineVertex(x, y, -nxOut, -nyOut, -1, dist);

            const center = mesh.addLineVertex(x, y, 0, 0, 0, dist);

            // The outer side is the one the line turns away from
            if (dxIn * dyOut - dyIn * dxOut > 0) {
                mesh.addTriangle(center, inLeft, left);
            } else {
                mesh.addTriangle(center, right, inRight);
            }
        }

        prevLeft = left;
        prevRight = right;
    }
}

function getRingArea(ring: number[]): number {
    let area = 0;
    for (let i = 0, n = ring.length; i < n; i += 2) {
        const j = (i + 2) % n;
        area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
    }
    return area;
}

/**
 * Adds the polygons of a feature to the mesh. A feature is a row of rings: a ring wound as the first
 * one starts a polygon, a ring wound the other way is a hole of the polygon before it.
 * @param {MeshWriter} mesh - Polygon mesh.
 * @param {number[][]} rings - Rings as [x0, y0, x1, y1, ...] in the tile coordinates, closed or not.
 * @param {number} scale - GEOMETRY_EXTENT by the tile extent.
 * @param {Uint32Array} [mask] - Mask the cells of the polygons are set in.
 * @param {number} [maskOffset=0] - First word of the mask.
 */
export function addPolygon(
    mesh: MeshWriter,
    rings: number[][],
    scale: number,
    mask?: Uint32Array,
    maskOffset: number = 0
) {
    let outerSign = 0;

    let coords: number[] = [],
        holes: number[] = [];

    const flush = () => {
        if (coords.length >= 6) {
            const base = mesh.vertexCount;

            let minX = Infinity,
                minY = Infinity,
                maxX = -Infinity,
                maxY = -Infinity;

            for (let i = 0; i < coords.length; i += 2) {
                const x = coords[i],
                    y = coords[i + 1];
                mesh.addFillVertex(x, y);
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
            }

            const triangles = earcut(coords, holes.length ? holes : undefined, 2);

            for (let i = 0; i < triangles.length; i += 3) {
                mesh.addTriangle(base + triangles[i], base + triangles[i + 1], base + triangles[i + 2]);
            }

            if (mask) {
                markBox(mask, maskOffset, minX, minY, maxX, maxY);
            }
        }
        coords = [];
        holes = [];
    };

    for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        let len = ring.length;

        // A closed ring repeats its first point
        if (len >= 4 && ring[0] === ring[len - 2] && ring[1] === ring[len - 1]) {
            len -= 2;
        }

        if (len < 6) {
            continue;
        }

        const area = getRingArea(len === ring.length ? ring : ring.slice(0, len));

        if (area === 0) {
            continue;
        }

        const sign = area > 0 ? 1 : -1;

        if (!outerSign) {
            outerSign = sign;
        }

        if (sign === outerSign) {
            flush();
        } else if (!coords.length) {
            // A hole without a polygon
            continue;
        } else {
            holes.push(coords.length / 2);
        }

        for (let i = 0; i < len; i++) {
            coords.push(ring[i] * scale);
        }
    }

    flush();
}
