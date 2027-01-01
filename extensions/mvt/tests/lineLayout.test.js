import {
    CAPS_CENTER,
    getLineGlyphs,
    isPathReversed,
    LINE_BENT,
    LINE_FITS,
    LINE_SHORT,
    placeGlyphsOnPath
} from "../src/labels/lineLayout";
import { EM_CENTER, shapeText } from "../src/labels/shaping";
import { createFakeAtlas } from "./fakeAtlas";

// Every letter is half an em wide, its quad is 0.4 x 0.7 em
const atlas = createFakeAtlas();

const RAD = Math.PI / 180;

const glyphsOf = (text, caps) => getLineGlyphs(shapeText(text, atlas, { maxWidth: 0 }), caps);

const place = (path, anchor, text, { size = 20, flip = false, maxAngle = 30 * RAD } = {}) => {
    const glyphs = glyphsOf(text);
    const out = new Float32Array(glyphs.count * 3);
    const res = placeGlyphsOnPath(path, path.length / 2, anchor, glyphs, size, flip, maxAngle, out);
    return { res, out: Array.from(out).map((v) => +v.toFixed(4)) };
};

describe("getLineGlyphs", () => {
    test("gives the glyph centers from the text middle and the quads from the centers", () => {
        const g = glyphsOf("ABCD");

        expect(g.count).toBe(4);
        expect(g.width).toBeCloseTo(2, 6);
        expect(Array.from(g.centers).map((v) => +v.toFixed(4))).toEqual([-0.75, -0.25, 0.25, 0.75]);
        // Left, top, width, height: the quad is around its center, on the line that is a quarter of an em
        // over the baseline
        expect(Array.from(g.planes.slice(0, 4)).map((v) => +v.toFixed(4))).toEqual([-0.2, 0.45, 0.4, 0.7]);
        expect(g.centerY).toBe(EM_CENTER);
    });

    test("a text in capitals lies on its line by the middle of a capital", () => {
        const g = glyphsOf("ABCD", true);
        expect(g.centerY).toBe(CAPS_CENTER);
        expect(g.planes[1]).toBeCloseTo(0.7 - CAPS_CENTER, 6);
    });

    test("spaces take their place and have no glyph", () => {
        const g = glyphsOf("A B");
        expect(g.count).toBe(2);
        // The space of the test font is a quarter of an em
        expect(g.width).toBeCloseTo(1.25, 6);
        expect(g.centers[1] - g.centers[0]).toBeCloseTo(0.75, 6);
    });
});

describe("placeGlyphsOnPath", () => {
    test("puts the glyphs along a straight line, from the anchor point", () => {
        const { res, out } = place([0, 50, 100, 50, 200, 50], 1, "ABCD");

        expect(res).toBe(LINE_FITS);
        // x, y from the anchor and the angle of every glyph: 20 px letters, 10 px apart
        expect(out).toEqual([-15, 0, 0, -5, 0, 0, 5, 0, 0, 15, 0, 0]);
    });

    test("the anchor is any point of the path", () => {
        const { res, out } = place([0, 0, 40, 0, 200, 0], 1, "ABCD");
        expect(res).toBe(LINE_FITS);
        expect(out.filter((v, i) => i % 3 === 0)).toEqual([-15, -5, 5, 15]);
    });

    test("turns the glyphs as the line goes", () => {
        // Straight up
        let r = place([0, 0, 0, 100, 0, 200], 1, "ABCD");
        expect(r.res).toBe(LINE_FITS);
        expect(r.out[0]).toBeCloseTo(0, 4);
        expect(r.out[1]).toBeCloseTo(-15, 4);
        expect(r.out[2]).toBeCloseTo(Math.PI / 2, 4);
        expect(r.out[10]).toBeCloseTo(15, 4);

        // A bend of 20 degrees at the anchor: the letters after it are on the next piece
        const a = 20 * RAD;
        r = place([-100, 0, 0, 0, 100 * Math.cos(a), 100 * Math.sin(a)], 1, "ABCD");
        expect(r.res).toBe(LINE_FITS);
        expect(r.out.slice(0, 6)).toEqual([-15, 0, 0, -5, 0, 0]);
        expect(r.out[6]).toBeCloseTo(5 * Math.cos(a), 3);
        expect(r.out[7]).toBeCloseTo(5 * Math.sin(a), 3);
        expect(r.out[8]).toBeCloseTo(a, 4);
    });

    test("a turned around text goes against the line", () => {
        const { res, out } = place([0, 0, 100, 0, 200, 0], 1, "ABCD", { flip: true });

        expect(res).toBe(LINE_FITS);
        expect(out.filter((v, i) => i % 3 === 0)).toEqual([15, 5, -5, -15]);
        expect(out[2]).toBeCloseTo(Math.PI, 4);
    });

    test("needs the line under the whole text, with half a letter at its ends", () => {
        // 25 px each way are needed
        expect(place([76, 0, 100, 0, 124, 0], 1, "ABCD").res).toBe(LINE_SHORT);
        expect(place([74, 0, 100, 0, 126, 0], 1, "ABCD").res).toBe(LINE_FITS);
        // The anchor at the line end
        expect(place([100, 0, 200, 0], 0, "ABCD").res).toBe(LINE_SHORT);
        expect(place([0, 0], 0, "ABCD").res).toBe(LINE_SHORT);
    });

    test("isn't put on a line that turns too sharply under it", () => {
        // A corner of 90 degrees
        expect(place([-100, 0, 0, 0, 0, 100], 1, "ABCD").res).toBe(LINE_BENT);

        const bend = (a) => [-100, 0, 0, 0, 100 * Math.cos(a * RAD), 100 * Math.sin(a * RAD)];
        expect(place(bend(29), 1, "ABCD").res).toBe(LINE_FITS);
        expect(place(bend(31), 1, "ABCD").res).toBe(LINE_BENT);
        expect(place(bend(31), 1, "ABCD", { maxAngle: 45 * RAD }).res).toBe(LINE_FITS);

        // A sharp corner out of the text doesn't matter
        expect(place([-100, 0, 0, 0, 40, 0, 40, 100], 1, "ABCD").res).toBe(LINE_FITS);
    });

    test("turns within the length of a letter add up", () => {
        const a = 20 * RAD;
        // Two turns of 20 degrees, 10 px apart: 40 degrees within a 20 px letter
        const near = [-100, 0, 0, 0, 10 * Math.cos(a), 10 * Math.sin(a)];
        near.push(near[4] + 100 * Math.cos(2 * a), near[5] + 100 * Math.sin(2 * a));
        expect(place(near, 1, "ABCDEFGH").res).toBe(LINE_BENT);

        // The same turns 30 px apart: a smooth curve
        const far = [-100, 0, 0, 0, 30 * Math.cos(a), 30 * Math.sin(a)];
        far.push(far[4] + 100 * Math.cos(2 * a), far[5] + 100 * Math.sin(2 * a));
        expect(place(far, 1, "ABCDEFGH").res).toBe(LINE_FITS);
    });

    test("a point of the path repeated at the anchor doesn't turn the letters", () => {
        const { res, out } = place([0, 0, 100, 0, 100, 0, 200, 0], 1, "ABCD");
        expect(res).toBe(LINE_FITS);
        expect(out).toEqual([-15, 0, 0, -5, 0, 0, 5, 0, 0, 15, 0, 0]);
    });
});

describe("isPathReversed", () => {
    test("tells a line that goes from right to left on the screen", () => {
        expect(isPathReversed([0, 0, 100, 0, 200, 0], 3, 1, 20, false)).toBe(false);
        expect(isPathReversed([200, 0, 100, 0, 0, 0], 3, 1, 20, false)).toBe(true);
        // Whatever it was before
        expect(isPathReversed([0, 0, 100, 0, 200, 0], 3, 1, 20, true)).toBe(false);
        // Up to the left
        expect(isPathReversed([100, 0, 50, 50, 0, 100], 3, 1, 20, false)).toBe(true);
    });

    test("only the part under the text counts", () => {
        // The line turns back far from the anchor
        expect(isPathReversed([300, 80, 0, 0, 100, 0, 200, 0], 4, 2, 20, false)).toBe(false);
    });

    test("a line going about straight up keeps the text as it is", () => {
        const up = [100, 0, 101, 100, 102, 200],
            down = [102, 200, 101, 100, 100, 0];
        expect(isPathReversed(up, 3, 1, 20, false)).toBe(false);
        expect(isPathReversed(up, 3, 1, 20, true)).toBe(true);
        expect(isPathReversed(down, 3, 1, 20, false)).toBe(false);
        expect(isPathReversed(down, 3, 1, 20, true)).toBe(true);
    });
});
