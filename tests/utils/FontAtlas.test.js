import fs from "fs";
import { afterEach, expect, test, vi } from "vitest";
import { LabelHandler } from "../../src/entity/label/LabelHandler";
import { FontAtlas } from "../../src/utils/FontAtlas";

const arial = JSON.parse(fs.readFileSync("res/fonts/arial.json", "utf8"));

const pairsCount = arial.kerning.filter((k) => k.advance !== 0).length;

const code = (char) => char.codePointAt(0);

const getKerning = (atlas, pair) => {
    const [a, b] = Array.from(pair, (char) => atlas.get(code(char)).metrics.index);
    return atlas.kernings[a]?.[b] ?? 0;
};

const countPairs = (atlas) => atlas.kernings.flatMap((row) => row || []).filter((k) => k !== 0).length;

function createFontAtlas(json) {
    const fontAtlas = new FontAtlas();
    fontAtlas.initFont("test", json, "");
    return fontAtlas;
}

// Pen position of every letter
function layout(fontAtlas, text, letterSpacing = 0) {
    const handler = Object.create(LabelHandler.prototype);
    handler._renderer = { fontAtlas, requestRedraw() {} };
    handler._maxLetters = text.length;
    handler._texCoordArr = new Float32Array(24 * text.length);
    handler._gliphParamArr = new Float32Array(24 * text.length);
    handler._changedBuffers = [];
    handler.setText(0, text, 0, -1, letterSpacing);
    return Array.from(text, (_, i) => handler._texCoordArr[i * 24 + 2]);
}

afterEach(() => vi.unstubAllGlobals());

test("Kerning pairs of the font are found by the glyph index", () => {
    const [atlas] = createFontAtlas(arial).atlasesArr;

    expect(countPairs(atlas)).toBe(pairsCount);
    expect(getKerning(atlas, "AV")).toBeCloseTo(-0.0742, 4);
    expect(getKerning(atlas, "Та")).toBeCloseTo(-0.0449, 3);
    expect(getKerning(atlas, "AB")).toBe(0);
});

test("Loaded font has the kerning too", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve({ ok: true, json: () => Promise.resolve(arial) }));
    const fontAtlas = new FontAtlas("fonts");
    fontAtlas.loadFont("arial", "fonts", "arial.json");

    await vi.waitFor(() => expect(countPairs(fontAtlas.atlasesArr[0])).toBe(pairsCount));
    expect(getKerning(fontAtlas.atlasesArr[0], "AV")).toBeCloseTo(-0.0742, 4);
});

test("Kerning of a font made by glyph indexes stays as it is", () => {
    const [atlas] = createFontAtlas({
        ...arial,
        kerning: [{ index1: 3000, index2: 3001, advance: -0.5 }]
    }).atlasesArr;

    expect(countPairs(atlas)).toBe(1);
    expect(atlas.kernings[3000][3001]).toBe(-0.5);
});

test("Glyphs and kerning rows have no gaps", () => {
    const [atlas] = createFontAtlas(arial).atlasesArr;

    expect(atlas.get(code("B")).metrics.char).toBe("B");
    expect(atlas.get(5000)).toBeUndefined();
    expect(atlas.get(1000000)).toBeUndefined();

    for (const list of [atlas.nodes, atlas.kernings, atlas.kernings[code("A")]]) {
        expect(Object.keys(list).length).toBe(list.length);
    }
    expect(atlas.kernings[code("A")][code("B")]).toBe(0);
});

test("Label moves the letters of a kerning pair closer", () => {
    const fontAtlas = createFontAtlas(arial);
    const advance = (char) => fontAtlas.atlasesArr[0].get(code(char)).metrics.nAdvance;

    const [a, v, b] = layout(fontAtlas, "AVB", 0.1);
    expect(a).toBe(0);
    expect(v).toBeCloseTo(advance("A") - 0.0742 + 0.1, 4);
    expect(b).toBeCloseTo(v + advance("V") + 0.1, 4);

    expect(layout(fontAtlas, "AB")[1]).toBeCloseTo(advance("A"), 5);
});

test.each(["AVATAR To Ty WAVE", "Тара Гдов Уда ГАТА"])("Letters of %s go one after another", (text) => {
    const x = layout(createFontAtlas(arial), text);
    for (let i = 1; i < x.length; i++) {
        expect(x[i]).toBeGreaterThan(x[i - 1]);
    }
});
