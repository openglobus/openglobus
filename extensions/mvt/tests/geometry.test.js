import { decodeMVTFeatures, getMVTClassProperties, getMVTDecodedTransferables } from "../src/tile/decodeMVTFeatures";
import {
    addLine,
    addPolygon,
    EXTRUDE_SCALE,
    FILL_VERTEX_BYTES,
    GEOMETRY_EXTENT,
    LINE_STEP,
    LINE_VERTEX_BYTES,
    markBox,
    markSegment,
    MASK_WORDS,
    maskHasBox,
    MeshWriter
} from "../src/tile/geometry";
import { MVT_LINESTRING, MVT_POINT, MVT_POLYGON } from "../src/tile/VectorTile";
import { command, encodeTile, zigzag } from "./pbfWriter";

// Line vertices as { x, y, ex, ey, side, dist }, the way to the edge in line half widths
function lineVertices(vertices) {
    const view = new DataView(vertices);
    const res = [];
    for (let o = 0; o < vertices.byteLength; o += LINE_VERTEX_BYTES) {
        res.push({
            x: view.getInt16(o, true),
            y: view.getInt16(o + 2, true),
            ex: view.getInt8(o + 4) / EXTRUDE_SCALE,
            ey: view.getInt8(o + 5) / EXTRUDE_SCALE,
            side: view.getInt8(o + 6),
            dist: view.getFloat32(o + 8, true)
        });
    }
    return res;
}

function fillVertices(vertices) {
    return Array.from(new Int16Array(vertices));
}

// The line as its points are, long segments aren't cut in pieces
const line = (part, scale = 1, maxStep = Infinity) => {
    const mesh = new MeshWriter(LINE_VERTEX_BYTES);
    addLine(mesh, part, scale, undefined, 0, maxStep);
    return { v: lineVertices(mesh.getVertices()), i: Array.from(mesh.getIndexes()) };
};

describe("addLine", () => {
    test("a segment is a quad across the line", () => {
        const { v, i } = line([100, 100, 300, 100]);

        expect(v.length).toBe(4);
        // Heading east the left side is up, y is down in a tile
        expect(v[0]).toEqual({ x: 100, y: 100, ex: 0, ey: -1, side: 1, dist: 0 });
        expect(v[1]).toEqual({ x: 100, y: 100, ex: 0, ey: 1, side: -1, dist: 0 });
        expect(v[2]).toMatchObject({ x: 300, y: 100, ex: 0, ey: -1, side: 1, dist: 200 });
        expect(v[3]).toMatchObject({ x: 300, y: 100, ex: 0, ey: 1, side: -1, dist: 200 });
        expect(i).toEqual([0, 1, 2, 1, 3, 2]);
    });

    test("a turn is joined with a miter", () => {
        // East, then south: a right turn
        const { v, i } = line([100, 100, 300, 100, 300, 400]);

        expect(v.length).toBe(6);
        expect(i.length).toBe(12);
        // The outer corner is up and to the right of the point, a square root of two away
        expect(v[2].ex).toBeCloseTo(1, 1);
        expect(v[2].ey).toBeCloseTo(-1, 1);
        expect(v[3].ex).toBeCloseTo(-1, 1);
        expect(v[3].ey).toBeCloseTo(1, 1);
        expect(v[4]).toMatchObject({ x: 300, y: 400, ex: 1, ey: 0, side: 1, dist: 500 });
    });

    test("a sharp turn is cut instead of a long miter", () => {
        // There and nearly back
        const { v, i } = line([100, 100, 300, 100, 100, 110]);

        // The segments end and start square at the turn, with a point on the line for the corner triangle
        expect(v.length).toBe(9);
        expect(i.length).toBe(6 + 3 + 6);
        expect(v[2]).toMatchObject({ x: 300, y: 100, ex: 0, ey: -1, side: 1 });
        expect(v[6]).toMatchObject({ x: 300, y: 100, ex: 0, ey: 0, side: 0 });
        // No vertex is farther than the miter limit
        v.forEach((p) => expect(Math.hypot(p.ex, p.ey)).toBeLessThanOrEqual(2.02));
    });

    test("skips repeated points and lines without a segment", () => {
        expect(line([100, 100, 100, 100, 300, 100, 300, 100]).v.length).toBe(4);
        expect(line([100, 100]).v.length).toBe(0);
        expect(line([100, 100, 100, 100]).v.length).toBe(0);
        expect(line([]).v.length).toBe(0);
    });

    test("scales the tile coordinates to the mesh extent", () => {
        const { v } = line([100, 50, 200, 50], 2);
        expect(v[0]).toMatchObject({ x: 200, y: 100 });
        expect(v[2]).toMatchObject({ x: 400, y: 100, dist: 200 });
    });

    test("a closed line is joined at its start", () => {
        const { v, i } = line([100, 100, 300, 100, 300, 300, 100, 300, 100, 100]);

        // Four corners and the first one again, all mitered
        expect(v.length).toBe(10);
        expect(i.length).toBe(4 * 6);
        expect(Math.hypot(v[0].ex, v[0].ey)).toBeCloseTo(Math.SQRT2, 1);
        expect(v[8]).toMatchObject({ x: 100, y: 100, dist: 800 });
        expect(v[8].ex).toBeCloseTo(v[0].ex, 5);
    });

    test("an end at the tile border goes on along the line", () => {
        // From the west border to the middle of the tile
        let { v } = line([0, 100, 1000, 100]);
        expect(v[0]).toMatchObject({ x: -GEOMETRY_EXTENT / 16, y: 100, dist: -GEOMETRY_EXTENT / 16 });
        expect(v[2]).toMatchObject({ x: 1000, dist: 1000 });

        // An end in the margin out of the tile
        ({ v } = line([1000, 100, GEOMETRY_EXTENT + 64, 100]));
        expect(v[0]).toMatchObject({ x: 1000, dist: 0 });
        expect(v[2].x).toBe(GEOMETRY_EXTENT + 64 + GEOMETRY_EXTENT / 16);

        // Ends inside stay
        ({ v } = line([10, 100, 1000, 100]));
        expect(v[0].x).toBe(10);
    });

    test("an end in the tile margin that heads into the tile stays where it is", () => {
        // A road that ends just behind the west border, coming from the north along it
        let { v } = line([-20, 100, -20, 900, 300, 1200, -10, 1300, 60, 1500, -5, 1500]);
        // The start heads north along the border, out of nothing: it is behind the west border and goes on west? no
        expect(v[0]).toMatchObject({ x: -20, y: 100, dist: 0 });

        // The last segment goes west and ends behind the border: it leaves the tile
        const last = v[v.length - 1];
        expect(last.x).toBe(-5 - GEOMETRY_EXTENT / 16);

        // The same end reached heading east, into the tile, isn't moved
        ({ v } = line([1000, 100, -40, 100, -5, 300]));
        expect(v[v.length - 1]).toMatchObject({ x: -5, y: 300 });

        // A start behind the border of a line that comes into the tile is moved away from it
        ({ v } = line([-5, 300, 400, 300]));
        expect(v[0].x).toBe(-5 - GEOMETRY_EXTENT / 16);

        // A start behind the border of a line that runs away along the border isn't
        ({ v } = line([-5, 300, -5, 900]));
        expect(v[0]).toMatchObject({ x: -5, y: 300 });
    });

    test("cuts long segments in pieces, to follow the terrain between its points", () => {
        const step = LINE_STEP;

        // Three and a half steps long: four pieces
        let { v, i } = line([1000, 1000, 1000 + step * 3.5, 1000], 1, step);
        expect(v.length).toBe(5 * 2);
        expect(i.length).toBe(4 * 6);
        expect(v[2]).toMatchObject({ x: 1000 + Math.round(step * 0.875), y: 1000, ex: 0, ey: -1 });
        expect(v[2].dist).toBeCloseTo(step * 0.875, 3);
        expect(v[8]).toMatchObject({ x: 1000 + step * 3.5, dist: step * 3.5 });

        // The default step
        const mesh = new MeshWriter(LINE_VERTEX_BYTES);
        addLine(mesh, [0, 4000, GEOMETRY_EXTENT, 4000], 1);
        // 64 pieces across the tile, and the piece the west end is moved on by isn't cut
        expect(mesh.vertexCount).toBeGreaterThanOrEqual(65 * 2);
        expect(mesh.vertexCount).toBeLessThanOrEqual(75 * 2);

        // A short segment stays as it is, a closed line is cut on its closing side too
        ({ v } = line([1000, 1000, 1050, 1000], 1, step));
        expect(v.length).toBe(4);
        ({ v } = line([1000, 1000, 1300, 1000, 1300, 1300, 1000, 1300, 1000, 1000], 1, step));
        // Four sides of 300 units, three pieces each, and the first point again
        expect(v.length).toBe((4 * 3 + 1) * 2);
    });

    test("doesn't cut what is far out of the tile", () => {
        const { v } = line([-5000, -4000, -3000, -4000, 1000, 1000], 1, LINE_STEP);
        // The first segment is whole (its end leaves the tile, so it is moved on), the second one comes into the tile
        expect(v[0]).toMatchObject({ x: -5000 - GEOMETRY_EXTENT / 16, y: -4000 });
        expect(v[2]).toMatchObject({ x: -3000, y: -4000 });
        expect(v.length).toBeGreaterThan(20);
    });

    test("marks the cells the line goes through", () => {
        const mesh = new MeshWriter(LINE_VERTEX_BYTES);
        const mask = new Uint32Array(MASK_WORDS * 2);
        // The second mask of the array, along the third row of cells
        addLine(mesh, [0, 1100, GEOMETRY_EXTENT, 1100], 1, mask, MASK_WORDS);

        expect(Array.from(mask.slice(0, MASK_WORDS))).toEqual(new Array(MASK_WORDS).fill(0));
        const m = mask.slice(MASK_WORDS);
        expect(maskHasBox(m, 0, 1024, 100, 1500)).toBe(true);
        expect(maskHasBox(m, 8000, 1024, 8192, 1500)).toBe(true);
        expect(maskHasBox(m, 0, 0, 8192, 1000)).toBe(false);
        expect(maskHasBox(m, 0, 1600, 8192, 8192)).toBe(false);
    });
});

describe("tile masks", () => {
    test("a segment sets the cells on its way, not its box", () => {
        const mask = new Uint32Array(MASK_WORDS);
        markSegment(mask, 0, 0, 0, GEOMETRY_EXTENT - 1, GEOMETRY_EXTENT - 1);
        expect(maskHasBox(mask, 0, 0, 500, 500)).toBe(true);
        expect(maskHasBox(mask, 4000, 4000, 4200, 4200)).toBe(true);
        expect(maskHasBox(mask, 7000, 0, 8000, 1000)).toBe(false);
        expect(maskHasBox(mask, 0, 7000, 1000, 8000)).toBe(false);
    });

    test("ignores what is out of the tile", () => {
        const mask = new Uint32Array(MASK_WORDS);
        markSegment(mask, 0, -5000, -100, -100, -100);
        markBox(mask, 0, 9000, 9000, 9500, 9500);
        expect(Array.from(mask)).toEqual(new Array(MASK_WORDS).fill(0));
        // A box partly in the tile
        markBox(mask, 0, -100, -100, 100, 100);
        expect(maskHasBox(mask, 0, 0, 10, 10)).toBe(true);
        expect(maskHasBox(mask, 600, 600, 700, 700)).toBe(false);
        // Nothing is out of the tile
        expect(maskHasBox(mask, -500, -500, -1, -1)).toBe(false);
    });
});

describe("addPolygon", () => {
    const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
    const reversed = (ring) => {
        const res = [];
        for (let i = ring.length - 2; i >= 0; i -= 2) {
            res.push(ring[i], ring[i + 1]);
        }
        return res;
    };

    const fill = (rings, scale = 1) => {
        const mesh = new MeshWriter(FILL_VERTEX_BYTES);
        addPolygon(mesh, rings, scale);
        return { v: fillVertices(mesh.getVertices()), i: Array.from(mesh.getIndexes()) };
    };

    test("triangulates a ring, the closing point isn't repeated", () => {
        const { v, i } = fill([square(100, 100, 300, 300)], 2);
        expect(v).toEqual([200, 200, 600, 200, 600, 600, 200, 600]);
        expect(i.length).toBe(6);
        expect(Math.max(...i)).toBe(3);
    });

    test("a ring wound the other way is a hole", () => {
        const { v, i } = fill([square(0, 0, 1000, 1000), reversed(square(400, 400, 600, 600))]);
        expect(v.length).toBe(16);
        // A square with a square hole is eight triangles
        expect(i.length).toBe(8 * 3);
    });

    test("a ring wound as the first one starts another polygon", () => {
        const { v, i } = fill([square(0, 0, 100, 100), square(500, 500, 600, 600)]);
        expect(v.length).toBe(16);
        expect(i.length).toBe(12);
        // The second polygon has its own vertices
        expect(i.slice(6).every((k) => k >= 4)).toBe(true);
    });

    test("the winding of the first ring tells the polygons from the holes", () => {
        const a = fill([square(0, 0, 1000, 1000), reversed(square(400, 400, 600, 600))]),
            b = fill([reversed(square(0, 0, 1000, 1000)), square(400, 400, 600, 600)]);
        expect(b.i.length).toBe(a.i.length);
    });

    test("skips rings without an area", () => {
        expect(fill([[0, 0, 100, 0, 0, 0]]).v.length).toBe(0);
        expect(fill([[0, 0, 100, 0, 200, 0, 0, 0]]).v.length).toBe(0);
        expect(fill([]).v.length).toBe(0);
    });

    test("marks the cells of the polygon box", () => {
        const mesh = new MeshWriter(FILL_VERTEX_BYTES);
        const mask = new Uint32Array(MASK_WORDS);
        addPolygon(mesh, [square(0, 0, 600, 600)], 1, mask);
        expect(maskHasBox(mask, 0, 0, 100, 100)).toBe(true);
        expect(maskHasBox(mask, 520, 520, 1000, 1000)).toBe(true);
        expect(maskHasBox(mask, 1100, 0, 2000, 2000)).toBe(false);
    });
});

describe("decodeMVTFeatures geometry", () => {
    const lineTo = (x, y, dx, dy) => [command(1, 1), zigzag(x), zigzag(y), command(2, 1), zigzag(dx), zigzag(dy)];

    const data = encodeTile([
        {
            name: "transportation",
            extent: 4096,
            features: [
                { type: MVT_LINESTRING, properties: { class: "motorway" }, geometry: lineTo(100, 100, 200, 0) },
                { type: MVT_LINESTRING, properties: { class: "minor" }, geometry: lineTo(100, 300, 200, 0) },
                { type: MVT_LINESTRING, properties: { class: "motorway" }, geometry: lineTo(100, 500, 200, 0) },
                // A square is not a road
                {
                    type: MVT_POLYGON,
                    properties: { class: "pier" },
                    geometry: [command(1, 1), 0, 0, command(2, 3), 20, 0, 0, 20, zigzag(-10), 0, command(7, 1)]
                },
                { type: MVT_POINT, properties: { class: "junction" }, geometry: [command(1, 1), 10, 10] }
            ]
        },
        {
            name: "water",
            extent: 4096,
            features: [
                {
                    type: MVT_POLYGON,
                    properties: { class: "lake" },
                    geometry: [
                        command(1, 1),
                        zigzag(1000),
                        zigzag(1000),
                        command(2, 3),
                        zigzag(1000),
                        0,
                        0,
                        zigzag(1000),
                        zigzag(-1000),
                        0,
                        command(7, 1)
                    ]
                }
            ]
        },
        { name: "empty", features: [] }
    ]).buffer;

    const request = (layers) => ({ z: 10, x: 582, y: 312, pointLayers: [], ...layers });

    test("makes a line mesh of a source layer, features with the same properties in a row", () => {
        const tile = decodeMVTFeatures(data.slice(0), request({ lineLayers: ["transportation", "nothing", "empty"] }));

        expect(tile.pointLayers).toEqual([]);
        expect(tile.fillLayers).toEqual([]);
        expect(tile.lineLayers.length).toBe(1);

        const layer = tile.lineLayers[0];

        expect(layer.name).toBe("transportation");
        // Two classes: the motorways and the minor road
        expect(layer.classTagOffsets.length).toBe(3);
        expect(getMVTClassProperties(layer, 0)).toEqual({ class: "motorway" });
        expect(getMVTClassProperties(layer, 1)).toEqual({ class: "minor" });
        // Only the values the classes use
        expect(layer.values).toEqual(["motorway", "minor"]);

        // Three lines 400 units long, each cut in four pieces: five points, eight triangles
        expect(layer.vertexCount).toBe(30);
        expect(layer.vertices.byteLength).toBe(30 * LINE_VERTEX_BYTES);
        expect(Array.from(layer.classIndexOffsets)).toEqual([0, 48, 72]);
        expect(layer.indexes.length).toBe(72);

        // The motorways first, in the mesh extent
        const v = lineVertices(layer.vertices);
        expect(v[0]).toMatchObject({ x: 200, y: 200 });
        expect(v[10]).toMatchObject({ x: 200, y: 1000 });
        expect(v[20]).toMatchObject({ x: 200, y: 600 });

        expect(layer.classMasks.length).toBe(2 * MASK_WORDS);
        expect(maskHasBox(layer.classMasks.slice(0, MASK_WORDS), 0, 0, 500, 500)).toBe(true);
    });

    test("makes a polygon mesh of a source layer", () => {
        const tile = decodeMVTFeatures(data.slice(0), request({ fillLayers: ["water", "transportation"] }));

        expect(tile.lineLayers).toEqual([]);
        expect(tile.fillLayers.map((l) => l.name)).toEqual(["water", "transportation"]);

        const water = tile.fillLayers[0];
        expect(fillVertices(water.vertices)).toEqual([2000, 2000, 4000, 2000, 4000, 4000, 2000, 4000]);
        expect(water.indexes.length).toBe(6);
        expect(Array.from(water.classIndexOffsets)).toEqual([0, 6]);
        expect(getMVTClassProperties(water, 0)).toEqual({ class: "lake" });

        // The polygons of the roads layer
        expect(getMVTClassProperties(tile.fillLayers[1], 0)).toEqual({ class: "pier" });
    });

    test("points, lines and polygons of a tile come in one result", () => {
        const tile = decodeMVTFeatures(
            data.slice(0),
            request({ pointLayers: ["transportation"], lineLayers: ["transportation"], fillLayers: ["water"] })
        );
        expect(tile.pointLayers.length).toBe(1);
        expect(tile.lineLayers.length).toBe(1);
        expect(tile.fillLayers.length).toBe(1);
    });

    test("an empty tile or request gives nothing", () => {
        const empty = { pointLayers: [], lineLayers: [], fillLayers: [], pathLayers: [] };
        expect(decodeMVTFeatures(new ArrayBuffer(0), request({ lineLayers: ["transportation"] }))).toEqual(empty);
        expect(decodeMVTFeatures(data.slice(0), request({}))).toEqual(empty);
    });

    test("the meshes move between threads without copying", () => {
        const tile = decodeMVTFeatures(
            data.slice(0),
            request({ lineLayers: ["transportation"], fillLayers: ["water"] })
        );
        const buffers = getMVTDecodedTransferables(tile);
        expect(buffers.length).toBe(12);
        expect(buffers).toContain(tile.lineLayers[0].vertices);
        expect(buffers).toContain(tile.fillLayers[0].indexes.buffer);
        expect(buffers.every((b) => b instanceof ArrayBuffer)).toBe(true);
    });
});
