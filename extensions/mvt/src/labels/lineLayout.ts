import { EM_CENTER } from "./shaping";
import type { IShapedText } from "./shaping";

/**
 * Text that goes along a line, a street name. Its letters stand on the line one by one:
 * every glyph has its place on the line by its center, and is turned as the line goes there.
 */

/** Middle of a capital letter above the baseline, em: a text in capitals is centered on its line by it. */
export const CAPS_CENTER = 0.36;

/**
 * Glyphs of a one line text for laying along a line.
 */
export interface ILineGlyphs {
    count: number;
    /** Glyph centers from the text middle, em, in the reading order. */
    centers: Float32Array;
    /** Glyph quads from their centers on the line, em, y is up: left, top, width, height. */
    planes: Float32Array;
    /** Text length, em. */
    width: number;
    /** The line the text lies on above the baseline, em. */
    centerY: number;
}

/**
 * Takes the glyphs of a shaped text apart, for a line.
 * @param {IShapedText} shaped - Text shaped in one line.
 * @param {boolean} [caps=false] - The text is in capitals.
 * @returns {ILineGlyphs} -
 */
export function getLineGlyphs(shaped: IShapedText, caps: boolean = false): ILineGlyphs {
    const n = shaped.count,
        g = shaped.glyphs;

    const centers = new Float32Array(n),
        planes = new Float32Array(n * 4);

    const middle = shaped.width * 0.5;
    const centerY = caps ? CAPS_CENTER : EM_CENTER;

    for (let j = 0; j < n; j++) {
        const q = j * 8,
            w = g[q + 2];
        centers[j] = g[q] + w * 0.5 - middle;
        planes[j * 4] = -w * 0.5;
        planes[j * 4 + 1] = g[q + 1] - centerY;
        planes[j * 4 + 2] = w;
        planes[j * 4 + 3] = g[q + 3];
    }

    return { count: n, centers, planes, width: shaped.width, centerY };
}

/** The text is on the line. */
export const LINE_FITS = 0;
/** The line ends under the text. */
export const LINE_SHORT = 1;
/** The line turns too sharply under the text. */
export const LINE_BENT = 2;

// Way along the path from the anchor point to every point, negative before it
let _arc = new Float64Array(64);

// Turn of the path at the start of every segment
let _turns = new Float64Array(64);

function measure(path: ArrayLike<number>, count: number, anchor: number) {
    if (_arc.length < count) {
        _arc = new Float64Array(count * 2);
    }
    const arc = _arc;
    arc[anchor] = 0;
    for (let i = anchor + 1; i < count; i++) {
        arc[i] = arc[i - 1] + Math.hypot(path[i * 2] - path[i * 2 - 2], path[i * 2 + 1] - path[i * 2 - 1]);
    }
    for (let i = anchor - 1; i >= 0; i--) {
        arc[i] = arc[i + 1] - Math.hypot(path[i * 2 + 2] - path[i * 2], path[i * 2 + 3] - path[i * 2 + 1]);
    }
}

// Index of the path segment the way s from the anchor is on, -1 out of the path
function findSegment(count: number, anchor: number, s: number): number {
    const arc = _arc;
    // A segment without a length has no direction, the next one is taken
    if (s >= 0) {
        for (let i = anchor; i < count - 1; i++) {
            if (s <= arc[i + 1] && arc[i + 1] > arc[i]) {
                return i;
            }
        }
    } else {
        for (let i = Math.min(anchor, count - 1) - 1; i >= 0; i--) {
            if (s >= arc[i] && arc[i + 1] > arc[i]) {
                return i;
            }
        }
    }
    return -1;
}

function wrapAngle(a: number): number {
    while (a > Math.PI) {
        a -= 2 * Math.PI;
    }
    while (a < -Math.PI) {
        a += 2 * Math.PI;
    }
    return a;
}

/**
 * Tells whether a text along the path would read from right to left on the screen, upside down:
 * it is turned around then.
 * @param {ArrayLike<number>} path - Line on the screen: x, y of its points, y is up.
 * @param {number} count - Points of the path.
 * @param {number} anchor - Index of the point the text middle is at.
 * @param {number} halfLength - Half of the text length, pixels.
 * @param {boolean} flipped - Whether the text is turned around now. It stays so on a line that goes
 * about straight up, where the answer would change back and forth.
 * @returns {boolean} -
 */
export function isPathReversed(
    path: ArrayLike<number>,
    count: number,
    anchor: number,
    halfLength: number,
    flipped: boolean
): boolean {
    measure(path, count, anchor);

    const arc = _arc;
    const from = Math.max(arc[0], -halfLength),
        to = Math.min(arc[count - 1], halfLength);

    const i0 = findSegment(count, anchor, from),
        i1 = findSegment(count, anchor, to);

    if (i0 < 0 || i1 < 0 || to - from < 1e-6) {
        return flipped;
    }

    const l0 = arc[i0 + 1] - arc[i0],
        l1 = arc[i1 + 1] - arc[i1];

    const t0 = l0 > 0 ? (from - arc[i0]) / l0 : 0,
        t1 = l1 > 0 ? (to - arc[i1]) / l1 : 0;

    const x0 = path[i0 * 2] + (path[i0 * 2 + 2] - path[i0 * 2]) * t0,
        x1 = path[i1 * 2] + (path[i1 * 2 + 2] - path[i1 * 2]) * t1;

    const dx = x1 - x0;

    // About a sixth of the text length across: steeper than 80 degrees
    if (Math.abs(dx) < (to - from) * 0.17) {
        return flipped;
    }

    return dx < 0;
}

/**
 * Puts the glyphs of a text on a line of the screen.
 * @param {ArrayLike<number>} path - Line on the screen: x, y of its points, y is up.
 * @param {number} count - Points of the path.
 * @param {number} anchor - Index of the point the text middle is at.
 * @param {ILineGlyphs} glyphs - Glyphs of the text.
 * @param {number} size - Font size, pixels.
 * @param {boolean} flip - The text goes against the line.
 * @param {number} maxAngle - The line may turn this much within a letter, radians.
 * @param {Float32Array} out - Result, three numbers a glyph: x, y of its center from the anchor point
 * and its angle, counter clockwise.
 * @returns {number} - LINE_FITS, or why the text can't be there.
 */
export function placeGlyphsOnPath(
    path: ArrayLike<number>,
    count: number,
    anchor: number,
    glyphs: ILineGlyphs,
    size: number,
    flip: boolean,
    maxAngle: number,
    out: Float32Array
): number {
    const n = glyphs.count;

    if (!n || count < 2) {
        return LINE_SHORT;
    }

    measure(path, count, anchor);

    const arc = _arc;
    const centers = glyphs.centers;

    // The text with half a letter at its ends
    const half = (glyphs.width * 0.5 + 0.25) * size;

    if (-half < arc[0] || half > arc[count - 1]) {
        return LINE_SHORT;
    }

    // Turns of the line under the text, summed over the length of a letter
    let sum = 0,
        tail = -1,
        prevAngle = 0,
        hasPrev = false;

    const turns = _turns.length < count ? (_turns = new Float64Array(count * 2)) : _turns;

    for (let i = 0; i < count - 1; i++) {
        const dx = path[i * 2 + 2] - path[i * 2],
            dy = path[i * 2 + 3] - path[i * 2 + 1];

        turns[i] = 0;

        if (dx * dx + dy * dy < 1e-12) {
            continue;
        }

        const a = Math.atan2(dy, dx);

        if (hasPrev && arc[i] > -half && arc[i] < half) {
            turns[i] = Math.abs(wrapAngle(a - prevAngle));

            if (tail === -1) {
                tail = i;
            }

            sum += turns[i];

            while (arc[i] - arc[tail] > size) {
                sum -= turns[tail++];
            }

            if (sum > maxAngle) {
                return LINE_BENT;
            }
        }

        prevAngle = a;
        hasPrev = true;
    }

    const ax = path[anchor * 2],
        ay = path[anchor * 2 + 1];

    const dir = flip ? -1 : 1,
        turn = flip ? Math.PI : 0;

    for (let j = 0; j < n; j++) {
        const s = centers[j] * size * dir;
        const i = findSegment(count, anchor, s);

        if (i < 0) {
            return LINE_SHORT;
        }

        const x0 = path[i * 2],
            y0 = path[i * 2 + 1],
            dx = path[i * 2 + 2] - x0,
            dy = path[i * 2 + 3] - y0;

        const l = arc[i + 1] - arc[i];
        const t = l > 0 ? (s - arc[i]) / l : 0;

        out[j * 3] = x0 + dx * t - ax;
        out[j * 3 + 1] = y0 + dy * t - ay;
        out[j * 3 + 2] = Math.atan2(dy, dx) + turn;
    }

    return LINE_FITS;
}
