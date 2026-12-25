import type { IGlyphSource, IMVTLabelStyle, MVTAnchor } from "./types";

/**
 * Line box center above the baseline, em. The text block is centered on it,
 * so mixed case text looks centered on its point.
 */
export const EM_CENTER = 0.25;

/** Advance of a letter the font has no glyph for, when it has no space either, em. */
const DEFAULT_ADVANCE = 0.3;

const SPACE = 32;
const NEW_LINE = 10;
const ZERO_WIDTH_SPACE = 0x200b;

// A line may end after these: - / en dash, em dash, soft hyphen
const BREAK_AFTER = new Set([0x2d, 0x2f, 0x2013, 0x2014, 0xad]);

export interface IShapeOptions {
    /** Line width the text is wrapped at, em. 0 keeps one line. */
    maxWidth?: number;
    /** Line height, em. */
    lineHeight?: number;
    /** Space added between letters, em. */
    letterSpacing?: number;
}

/**
 * Text laid out in lines, in em. The origin is the start of the first line baseline, y is up.
 * Lines aren't justified here: every line starts at x = 0, see getLineShift.
 */
export interface IShapedText {
    /** Drawn glyphs count, spaces and missing glyphs aren't drawn. */
    count: number;
    /** Glyph quads, 8 numbers each: left, top, width, height, then atlas u0, v top, u1, v bottom. */
    glyphs: Float32Array;
    /** Line index of every glyph. */
    line: Uint16Array;
    lineWidths: Float32Array;
    /** Widest line. */
    width: number;
    /** Block height: one em for the last line and lineHeight for every line above. */
    height: number;
    lineHeight: number;
}

const COMBINING_MARKS = /[̀-ͯ]/g;

// Letters that aren't a base letter with marks, and what stands for them when the font has none:
// Polish, Nordic, Icelandic, Maltese, Turkish and Azerbaijani letters, ligatures, the Greek final sigma
const SUBSTITUTES: Record<string, string> = {
    "\u0259": "e",
    "\u018f": "E",
    "\u0142": "l",
    "\u0141": "L",
    "\u00f8": "o",
    "\u00d8": "O",
    "\u00e6": "ae",
    "\u00c6": "Ae",
    "\u0153": "oe",
    "\u0152": "Oe",
    "\u00f0": "d",
    "\u00d0": "D",
    "\u0111": "d",
    "\u0110": "D",
    "\u00fe": "th",
    "\u00de": "Th",
    "\u0127": "h",
    "\u0126": "H",
    "\u0131": "i",
    "\u0167": "t",
    "\u0166": "T",
    "\u014b": "n",
    "\u014a": "N",
    "\u03c2": "\u03c3",
    "\u02bc": "\u2019",
    "\u02bb": "\u2018"
};

/**
 * Replaces letters missing in the font atlas with their base letters, e.g. "ā" with "a",
 * and a few letters without a base one with what is written for them, "ə" with "e".
 * Other letters the atlas has no glyph of are kept, they are drawn as spaces.
 * @param {string} text - Text.
 * @param {IGlyphSource} atlas - Font atlas.
 * @returns {string} -
 */
export function fitTextToAtlas(text: string, atlas: { get: (code: number) => unknown }): string {
    let res = "";
    for (const ch of text.normalize("NFKC")) {
        if (atlas.get(ch.codePointAt(0)!)) {
            res += ch;
            continue;
        }
        const base = SUBSTITUTES[ch] ?? ch.normalize("NFD").replace(COMBINING_MARKS, "");
        let fits = base.length > 0;
        for (const b of base) {
            if (!atlas.get(b.codePointAt(0)!)) {
                fits = false;
                break;
            }
        }
        res += fits ? base : ch;
    }
    return res;
}

function isSpace(code: number): boolean {
    return code === SPACE || code === 0xa0 || code === 9 || code === ZERO_WIDTH_SPACE;
}

/**
 * Picks the line ends of a paragraph so the lines are about equally wide, as Mapbox GL does:
 * the lines count comes from maxWidth, then the breaks with the least raggedness are taken.
 * @param {number[]} breaks - Char indexes a line may start at, ascending, without 0 and the paragraph end.
 * @param {Function} lineWidth - Width of the line of chars [from, to), em.
 * @param {number} from - Paragraph start.
 * @param {number} to - Paragraph end.
 * @param {number} maxWidth - Line width limit, em.
 * @returns {number[]} - Line starts after the first one.
 */
function balanceBreaks(
    breaks: number[],
    lineWidth: (from: number, to: number) => number,
    from: number,
    to: number,
    maxWidth: number
): number[] {
    const total = lineWidth(from, to);

    if (!(maxWidth > 0) || total <= maxWidth || !breaks.length) {
        return [];
    }

    const target = total / Math.ceil(total / maxWidth);

    // Positions: paragraph start, the possible breaks, paragraph end
    const pos = [from, ...breaks, to];
    const n = pos.length;
    const best = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(0);

    best[0] = 0;

    for (let j = 1; j < n; j++) {
        const isLast = j === n - 1;
        for (let i = 0; i < j; i++) {
            const d = lineWidth(pos[i], pos[j]) - target;
            let badness = d * d;
            if (isLast) {
                // A short last line is fine, a long one isn't
                badness = d < 0 ? badness * 0.5 : badness * 2;
            }
            if (best[i] + badness < best[j]) {
                best[j] = best[i] + badness;
                prev[j] = i;
            }
        }
    }

    const res: number[] = [];
    for (let j = prev[n - 1]; j > 0; j = prev[j]) {
        res.push(pos[j]);
    }

    return res.reverse();
}

/**
 * Lays the text out in lines.
 * @param {string} text - Text, "\n" starts a new line.
 * @param {IGlyphSource} atlas - Font glyphs.
 * @param {IShapeOptions} [options] - Wrap width, line height and letter spacing.
 * @returns {IShapedText} -
 */
export function shapeText(text: string, atlas: IGlyphSource, options: IShapeOptions = {}): IShapedText {
    const maxWidth = options.maxWidth ?? 0,
        lineHeight = options.lineHeight ?? 1.2,
        letterSpacing = options.letterSpacing ?? 0;

    const space = atlas.get(SPACE);
    const spaceAdvance = space ? space.metrics.nAdvance : DEFAULT_ADVANCE;

    const codes: number[] = [];
    for (const ch of text) {
        codes.push(ch.codePointAt(0)!);
    }

    const n = codes.length;

    // Pen position before every char, letter spacing follows every char
    const pen = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
        const c = codes[i];
        let adv = 0;
        if (c !== NEW_LINE && c !== ZERO_WIDTH_SPACE && c !== 0xad) {
            const g = atlas.get(c);
            adv = (g ? g.metrics.nAdvance : spaceAdvance) + letterSpacing;
        }
        pen[i + 1] = pen[i] + adv;
    }

    // Line of chars [from, to) without the spaces around it
    let trimFrom = 0,
        trimTo = 0;

    const trim = (from: number, to: number) => {
        while (from < to && isSpace(codes[from])) {
            from++;
        }
        while (to > from && isSpace(codes[to - 1])) {
            to--;
        }
        trimFrom = from;
        trimTo = to;
    };

    const lineWidth = (from: number, to: number): number => {
        trim(from, to);
        return trimTo > trimFrom ? pen[trimTo] - pen[trimFrom] - letterSpacing : 0;
    };

    // Line starts
    const starts: number[] = [0];

    let paragraph = 0;
    for (let i = 0; i <= n; i++) {
        if (i === n || codes[i] === NEW_LINE) {
            const breaks: number[] = [];
            for (let j = paragraph + 1; j < i; j++) {
                const p = codes[j - 1];
                if ((isSpace(p) && !isSpace(codes[j])) || (BREAK_AFTER.has(p) && !isSpace(codes[j]))) {
                    breaks.push(j);
                }
            }
            starts.push(...balanceBreaks(breaks, lineWidth, paragraph, i, maxWidth));
            if (i < n) {
                starts.push(i + 1);
                paragraph = i + 1;
            }
        }
    }

    const lines = starts.length;
    const lineWidths = new Float32Array(lines);

    const quads: number[] = [];
    const quadLines: number[] = [];

    let width = 0;

    for (let l = 0; l < lines; l++) {
        let to = l + 1 < lines ? starts[l + 1] : n;

        // The new line char belongs to the line it ends
        if (to > starts[l] && codes[to - 1] === NEW_LINE) {
            to--;
        }

        trim(starts[l], to);

        const from = trimFrom,
            end = trimTo;

        const w = end > from ? pen[end] - pen[from] - letterSpacing : 0;
        lineWidths[l] = w;
        width = Math.max(width, w);

        const baseline = -l * lineHeight;

        for (let i = from; i < end; i++) {
            const g = atlas.get(codes[i]);
            if (!g || isSpace(codes[i])) {
                continue;
            }
            const m = g.metrics;
            if (!(m.nWidth > 0 && m.nHeight > 0)) {
                continue;
            }
            const tc = g.texCoords;
            quads.push(pen[i] - pen[from] + m.nXOffset, baseline + m.nYOffset, m.nWidth, m.nHeight);
            quads.push(tc[0], tc[1], tc[4], tc[3]);
            quadLines.push(l);
        }
    }

    return {
        count: quadLines.length,
        glyphs: new Float32Array(quads),
        line: new Uint16Array(quadLines),
        lineWidths,
        width,
        height: (lines - 1) * lineHeight + 1,
        lineHeight
    };
}

/**
 * Returns how far the lines are pushed to the right in the text block: 0 left, 0.5 center, 1 right.
 * @param {string} [justify="auto"] - "left", "center", "right" or "auto" that follows the anchor.
 * @param {MVTAnchor} anchor - Text anchor.
 * @returns {number} -
 */
export function getJustify(justify: IMVTLabelStyle["justify"], anchor: MVTAnchor): number {
    if (justify === "left") {
        return 0;
    }
    if (justify === "right") {
        return 1;
    }
    if (justify === "center") {
        return 0.5;
    }
    return anchor === "left" ? 0 : anchor === "right" ? 1 : 0.5;
}

/**
 * Returns the x shift of the line in the text block, em.
 * @param {IShapedText} shaped - Shaped text.
 * @param {number} line - Line index.
 * @param {number} justify - 0 left, 0.5 center, 1 right.
 * @returns {number} -
 */
export function getLineShift(shaped: IShapedText, line: number, justify: number): number {
    return (shaped.width - shaped.lineWidths[line]) * justify;
}

/**
 * Returns where the shaped text origin (the first line baseline start) is placed for the anchor,
 * relative to the feature point, em, y is up.
 * @param {IShapedText} shaped - Shaped text.
 * @param {MVTAnchor} anchor - Side of the text block at the point.
 * @param {number} gap - Space between the point and the block for a side anchor, em.
 * @param {number[]} [out] - Result [x, y].
 * @returns {number[]} -
 */
export function getAnchorOrigin(
    shaped: IShapedText,
    anchor: MVTAnchor,
    gap: number = 0,
    out: number[] = [0, 0]
): number[] {
    // Block box relative to the origin
    const top = EM_CENTER + 0.5,
        bottom = top - shaped.height;

    let x = -shaped.width * 0.5,
        y = -(top + bottom) * 0.5;

    if (anchor === "left") {
        x = gap;
    } else if (anchor === "right") {
        x = -shaped.width - gap;
    } else if (anchor === "top") {
        y = -top - gap;
    } else if (anchor === "bottom") {
        y = -bottom + gap;
    }

    out[0] = x;
    out[1] = y;

    return out;
}

/**
 * Returns the text block box for the origin, em, y is up.
 * @param {IShapedText} shaped - Shaped text.
 * @param {number} originX - Origin x, see getAnchorOrigin.
 * @param {number} originY - Origin y.
 * @param {number[]} [out] - Result [minX, minY, maxX, maxY].
 * @returns {number[]} -
 */
export function getTextBox(
    shaped: IShapedText,
    originX: number,
    originY: number,
    out: number[] = [0, 0, 0, 0]
): number[] {
    const top = originY + EM_CENTER + 0.5;
    out[0] = originX;
    out[1] = top - shaped.height;
    out[2] = originX + shaped.width;
    out[3] = top;
    return out;
}
