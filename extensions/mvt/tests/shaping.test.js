import {
    EM_CENTER,
    fitTextToAtlas,
    getAnchorOrigin,
    getJustify,
    getLineShift,
    getTextBox,
    shapeText
} from "../src/labels/shaping";
import { createFakeAtlas } from "./fakeAtlas";

const atlas = createFakeAtlas();

// Texts of the lines, read back from the glyph texture coordinates. Spaces have no glyphs.
function lines(shaped, a = atlas) {
    const byU = new Map();
    a.nodes.forEach((node, code) => byU.set(`${node.texCoords[0]},${node.texCoords[1]}`, code));
    const res = [];
    for (let i = 0; i < shaped.count; i++) {
        const l = shaped.line[i];
        const u = Math.fround(0) + shaped.glyphs[i * 8 + 4],
            v = shaped.glyphs[i * 8 + 5];
        let code = 63;
        byU.forEach((c, key) => {
            const [ku, kv] = key.split(",").map(Number);
            if (Math.abs(ku - u) < 1e-6 && Math.abs(kv - v) < 1e-6) {
                code = c;
            }
        });
        res[l] = (res[l] || "") + String.fromCodePoint(code);
    }
    return res;
}

describe("shapeText", () => {
    test("lays out a single line", () => {
        const s = shapeText("Riga", atlas);
        expect(s.count).toBe(4);
        expect(s.lineWidths.length).toBe(1);
        expect(s.width).toBeCloseTo(2, 6);
        expect(s.height).toBe(1);
        // left, top, width, height of the second letter
        expect(Array.from(s.glyphs.slice(8, 12))).toEqual([0.55, 0.7, 0.4, 0.7].map(Math.fround));
    });

    test("letter spacing isn't counted after the last letter", () => {
        const s = shapeText("Riga", atlas, { letterSpacing: 0.1 });
        expect(s.width).toBeCloseTo(2.3, 6);
        expect(s.glyphs[8]).toBeCloseTo(0.65, 6);
    });

    test("spaces aren't drawn", () => {
        const s = shapeText("A B", atlas);
        expect(s.count).toBe(2);
        expect(s.width).toBeCloseTo(1.25, 6);
        expect(s.glyphs[8]).toBeCloseTo(0.8, 6);
    });

    test("wraps at the max width", () => {
        // 14 letters and a space: 7.25 em
        const s = shapeText("United Kingdom", atlas, { maxWidth: 6 });
        expect(lines(s)).toEqual(["United", "Kingdom"]);
        expect(s.lineWidths[0]).toBeCloseTo(3, 6);
        expect(s.lineWidths[1]).toBeCloseTo(3.5, 6);
        expect(s.width).toBeCloseTo(3.5, 6);
        expect(s.height).toBeCloseTo(2.2, 6);
        // The second line is a line height below, and starts at its own x = 0
        const k = s.line.indexOf(1);
        expect(s.glyphs[k * 8]).toBeCloseTo(0.05, 6);
        expect(s.glyphs[k * 8 + 1]).toBeCloseTo(0.7 - 1.2, 6);
    });

    test("keeps short text on one line", () => {
        expect(lines(shapeText("South Africa", atlas, { maxWidth: 6 }))).toEqual(["SouthAfrica"]);
        expect(lines(shapeText("United Kingdom", atlas, { maxWidth: 0 }))).toEqual(["UnitedKingdom"]);
    });

    test("balances the lines instead of filling the first one", () => {
        // Greedy wrapping would give "Democratic" / "Republic of" / "the Congo" too, but
        // "aaaa bb cc dd" at 5 em is "aaaa bb cc" / "dd" when greedy
        const s = shapeText("Democratic Republic of the Congo", atlas, { maxWidth: 6 });
        expect(lines(s)).toEqual(["Democratic", "Republicof", "theCongo"]);
        expect(lines(shapeText("aaaa bb cc dd", atlas, { maxWidth: 5.5 }))).toEqual(["aaaabb", "ccdd"]);
        // No line is much wider than the limit, and the widths are close
        const w = Array.from(s.lineWidths);
        expect(Math.max(...w)).toBeLessThan(6.5);
        expect(Math.max(...w) - Math.min(...w)).toBeLessThan(2.6);
    });

    test("doesn't break a long word", () => {
        const s = shapeText("Llanfairpwllgwyngyll", atlas, { maxWidth: 4 });
        expect(s.lineWidths.length).toBe(1);
        expect(s.width).toBeCloseTo(10, 6);
    });

    test("breaks after a hyphen", () => {
        expect(lines(shapeText("Rostov-on-Don", atlas, { maxWidth: 4 }))).toEqual(["Rostov-", "on-Don"]);
    });

    test("new line char starts a line", () => {
        const s = shapeText("New\nYork", atlas);
        expect(lines(s)).toEqual(["New", "York"]);
        expect(s.height).toBeCloseTo(2.2, 6);
    });

    test("missing glyphs take the space width and aren't drawn", () => {
        const s = shapeText("AéB", atlas);
        expect(s.count).toBe(2);
        expect(s.glyphs[8]).toBeCloseTo(0.5 + 0.25 + 0.05, 6);
    });

    test("empty text", () => {
        const s = shapeText("", atlas);
        expect(s.count).toBe(0);
        expect(s.width).toBe(0);
        expect(s.height).toBe(1);
    });

    test("letters outside the basic plane are one glyph", () => {
        const a = createFakeAtlas("\u{1F600}");
        expect(shapeText("A\u{1F600}", a).count).toBe(2);
    });
});

describe("text block placement", () => {
    const s = shapeText("United Kingdom", atlas, { maxWidth: 6 });

    test("justification follows the anchor", () => {
        expect(getJustify(undefined, "center")).toBe(0.5);
        expect(getJustify("auto", "left")).toBe(0);
        expect(getJustify("auto", "right")).toBe(1);
        expect(getJustify("auto", "top")).toBe(0.5);
        expect(getJustify("left", "right")).toBe(0);
        expect(getJustify("right", "center")).toBe(1);
    });

    test("shorter lines are shifted", () => {
        expect(getLineShift(s, 0, 0)).toBe(0);
        expect(getLineShift(s, 0, 0.5)).toBeCloseTo(0.25, 6);
        expect(getLineShift(s, 0, 1)).toBeCloseTo(0.5, 6);
        expect(getLineShift(s, 1, 1)).toBe(0);
    });

    test("center anchor puts the block center at the point", () => {
        const [x, y] = getAnchorOrigin(s, "center");
        const box = getTextBox(s, x, y);
        expect(box[0] + box[2]).toBeCloseTo(0, 6);
        expect(box[1] + box[3]).toBeCloseTo(0, 6);
        expect(box[3] - box[1]).toBeCloseTo(s.height, 6);
    });

    test("side anchors put the block beside the point with a gap", () => {
        let o = getAnchorOrigin(s, "left", 0.5);
        let box = getTextBox(s, o[0], o[1]);
        expect(box[0]).toBeCloseTo(0.5, 6);
        expect(box[1] + box[3]).toBeCloseTo(0, 6);

        o = getAnchorOrigin(s, "right", 0.5);
        box = getTextBox(s, o[0], o[1]);
        expect(box[2]).toBeCloseTo(-0.5, 6);

        // "top": the block top is at the point, the text is below (y is up)
        o = getAnchorOrigin(s, "top", 0.5);
        box = getTextBox(s, o[0], o[1]);
        expect(box[3]).toBeCloseTo(-0.5, 6);
        expect(box[0] + box[2]).toBeCloseTo(0, 6);

        o = getAnchorOrigin(s, "bottom", 0.5);
        box = getTextBox(s, o[0], o[1]);
        expect(box[1]).toBeCloseTo(0.5, 6);
    });

    test("single line is centered on its line box", () => {
        const one = shapeText("Riga", atlas);
        const [, y] = getAnchorOrigin(one, "center");
        expect(y).toBeCloseTo(-EM_CENTER, 6);
    });
});

describe("fitTextToAtlas", () => {
    test("replaces missing letters with base letters", () => {
        expect(fitTextToAtlas("Rīga", atlas)).toBe("Riga");
        expect(fitTextToAtlas("České Budějovice", atlas)).toBe("Ceske Budejovice");
    });

    test("writes a few letters without a base one the usual way", () => {
        const a = createFakeAtlas("GencKamyansk\u2019");
        expect(fitTextToAtlas("Gəncə", a)).toBe("Gence");
        expect(fitTextToAtlas("Kam\u02bcyanske", a)).toBe("Kam\u2019yanske");
        // Not when the font has the letter
        expect(fitTextToAtlas("Gəncə", createFakeAtlas("Gəncə"))).toBe("Gəncə");
    });

    test("writes the letters without a base one of European languages with Latin letters, when the font has none", () => {
        const a = createFakeAtlas("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZσ");
        expect(fitTextToAtlas("Wrocław", a)).toBe("Wroclaw");
        expect(fitTextToAtlas("Łódź", a)).toBe("Lodz");
        expect(fitTextToAtlas("København", a)).toBe("Kobenhavn");
        expect(fitTextToAtlas("Færøerne", a)).toBe("Faeroerne");
        expect(fitTextToAtlas("Œuvre", a)).toBe("Oeuvre");
        expect(fitTextToAtlas("Þórshöfn", a)).toBe("Thorshofn");
        expect(fitTextToAtlas("Grindavíkurbær Ðð", a)).toBe("Grindavikurbaer Dd");
        expect(fitTextToAtlas("Iğdır", a)).toBe("Igdir");
        expect(fitTextToAtlas("Ħal Għargħur", a)).toBe("Hal Gharghur");
        expect(fitTextToAtlas("Ζάκυνθος", createFakeAtlas("Ζακυνθοσ"))).toBe("Ζακυνθοσ");
    });

    test("keeps letters the atlas has, and the ones without a base letter", () => {
        const a = createFakeAtlas("é");
        expect(fitTextToAtlas("café", a)).toBe("café");
        expect(fitTextToAtlas("東京", a)).toBe("東京");
    });
});
