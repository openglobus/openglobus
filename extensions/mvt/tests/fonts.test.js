import {
    ARIAL_FONT,
    DEFAULT_FONT,
    ensureFont,
    EXTENSION_FONTS,
    FALLBACK_FONT,
    getDefaultFontsSrc,
    GOOGLE_SANS_FONT,
    isEngineFont
} from "../src/labels/fonts";
import { createFakeAtlas } from "./fakeAtlas";

// Font atlas of a renderer: fonts registered with initFont, or loaded by the engine by their face
function createRenderer(engineFonts = { arial: createFakeAtlas() }) {
    const empty = { nodes: new Map(), width: 0, height: 0 };

    const fontAtlas = {
        atlasIndexes: {},
        atlasesArr: [],
        _textureArrayWidth: 0,
        _textureArrayHeight: 0,
        getFullIndex: (face) => face.trim().toLowerCase(),
        initFont: vi.fn((face) => {
            fontAtlas.atlasIndexes[fontAtlas.getFullIndex(face)] = fontAtlas.atlasesArr.push(createFakeAtlas()) - 1;
        }),
        // The engine takes a slot for the face even when it has no files for it
        getFontIndex: vi.fn((face) => {
            const key = fontAtlas.getFullIndex(face);
            if (fontAtlas.atlasIndexes[key] === undefined) {
                fontAtlas.atlasIndexes[key] = fontAtlas.atlasesArr.push(engineFonts[key] || empty) - 1;
            }
            return Promise.resolve(fontAtlas.atlasIndexes[key]);
        })
    };

    return { fontAtlas };
}

const okFetch = () =>
    vi.fn((url) =>
        Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ atlas: {}, glyphs: [], url }),
            blob: () => Promise.resolve({})
        })
    );

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("ensureFont", () => {
    test("loads the atlas files and registers the font", async () => {
        const renderer = createRenderer();
        const fetchFn = okFetch();

        const info = await ensureFont(renderer, {
            face: GOOGLE_SANS_FONT,
            fontsSrc: "https://cdn.example/fonts/",
            fetch: fetchFn
        });

        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            "https://cdn.example/fonts/GoogleSans-Regular-LGC.json",
            "https://cdn.example/fonts/GoogleSans-Regular-LGC.png"
        ]);
        expect(renderer.fontAtlas.initFont).toHaveBeenCalledTimes(1);
        expect(renderer.fontAtlas.initFont.mock.calls[0][0]).toBe(GOOGLE_SANS_FONT);
        expect(info).toMatchObject({ face: GOOGLE_SANS_FONT, index: 0, fallback: false });
        expect(info.atlas).toBe(renderer.fontAtlas.atlasesArr[0]);
    });

    test("the directory may end with slashes, a long run of slashes is read at once", async () => {
        const fetchFn = okFetch();

        await ensureFont(createRenderer(), { face: "A", fontsSrc: "https://cdn.example/fonts///", fetch: fetchFn });
        expect(fetchFn.mock.calls[0][0]).toBe("https://cdn.example/fonts/A.json");

        // Slashes that don't end the url stay, as many of them as there are
        const many = "/".repeat(200000) + "x";
        await ensureFont(createRenderer(), { face: "B", fontsSrc: many, fetch: fetchFn });
        expect(fetchFn.mock.calls[2][0]).toBe(`${many}/B.json`);

        await ensureFont(createRenderer(), { face: "C", fontsSrc: many + "/".repeat(200000), fetch: fetchFn });
        expect(fetchFn.mock.calls[4][0]).toBe(`${many}/C.json`);
    });

    test("loads a face once for a renderer", async () => {
        const renderer = createRenderer();
        const fetchFn = okFetch();
        const options = { face: GOOGLE_SANS_FONT, fontsSrc: "/fonts", fetch: fetchFn };

        const [a, b] = await Promise.all([ensureFont(renderer, options), ensureFont(renderer, options)]);

        expect(a).toBe(b);
        expect(fetchFn).toHaveBeenCalledTimes(2);
        expect(renderer.fontAtlas.initFont).toHaveBeenCalledTimes(1);

        // Another renderer has its own font atlas
        await ensureFont(createRenderer(), options);
        expect(fetchFn).toHaveBeenCalledTimes(4);
    });

    test("falls back to the engine font when the files are missing, without taking a font slot", async () => {
        const renderer = createRenderer();
        const fetchFn = vi.fn(() => Promise.resolve({ ok: false }));

        const info = await ensureFont(renderer, { face: GOOGLE_SANS_FONT, fontsSrc: "/fonts", fetch: fetchFn });

        expect(renderer.fontAtlas.initFont).not.toHaveBeenCalled();
        expect(info).toMatchObject({ face: FALLBACK_FONT, fallback: true });
        expect(Object.keys(renderer.fontAtlas.atlasIndexes)).toEqual([FALLBACK_FONT]);
        expect(console.warn).toHaveBeenCalled();
    });

    test("falls back when the request fails", async () => {
        const renderer = createRenderer();
        const info = await ensureFont(renderer, {
            face: GOOGLE_SANS_FONT,
            fontsSrc: "/fonts",
            fetch: () => Promise.reject(new Error("offline"))
        });
        expect(info.fallback).toBe(true);
    });

    test("falls back when the atlas size differs from the fonts of the renderer", async () => {
        const renderer = createRenderer();
        renderer.fontAtlas._textureArrayWidth = 512;
        renderer.fontAtlas._textureArrayHeight = 512;

        // The font atlas of the tests is 1024 x 1024
        const info = await ensureFont(renderer, { face: "Big", fontsSrc: "/fonts", fetch: okFetch() });

        expect(info.fallback).toBe(true);
    });

    test("without a directory the engine loads the face", async () => {
        const renderer = createRenderer({ arial: createFakeAtlas(), karla: createFakeAtlas() });
        const fetchFn = okFetch();

        const info = await ensureFont(renderer, { face: "Karla", fontsSrc: null, fetch: fetchFn });

        expect(fetchFn).not.toHaveBeenCalled();
        expect(renderer.fontAtlas.getFontIndex).toHaveBeenCalledWith("Karla");
        expect(info).toMatchObject({ face: "Karla", fallback: false });

        // A face the engine has no files for is empty
        expect((await ensureFont(renderer, { face: "Nothing", fontsSrc: null })).fallback).toBe(true);
    });

    test("uses a face another layer has registered", async () => {
        const renderer = createRenderer();
        renderer.fontAtlas.initFont("Mine");
        renderer.fontAtlas.initFont.mockClear();
        const fetchFn = okFetch();

        const info = await ensureFont(renderer, { face: "Mine", fontsSrc: "/fonts", fetch: fetchFn });

        expect(fetchFn).not.toHaveBeenCalled();
        expect(renderer.fontAtlas.initFont).not.toHaveBeenCalled();
        expect(info.fallback).toBe(false);
    });

    test("rejects when the fallback font is missing too", async () => {
        const renderer = createRenderer({});
        await expect(ensureFont(renderer, { face: FALLBACK_FONT, fontsSrc: null })).rejects.toThrow();
    });
});

describe("fonts", () => {
    test("the labels are in the Arial of the extension by default, it has Google Sans too", () => {
        expect(DEFAULT_FONT).toBe("Arial-Regular-LGC");
        expect(DEFAULT_FONT).toBe(ARIAL_FONT);
        expect(EXTENSION_FONTS).toEqual(["Arial-Regular-LGC", "GoogleSans-Regular-LGC"]);

        // The engine has an Arial of its own, another font
        expect(isEngineFont(FALLBACK_FONT)).toBe(true);
        expect(isEngineFont(" Arial ")).toBe(true);
        expect(isEngineFont(ARIAL_FONT)).toBe(false);
        expect(isEngineFont(GOOGLE_SANS_FONT)).toBe(false);
    });

    test("the default font is loaded from its files", async () => {
        const renderer = createRenderer();
        const fetchFn = okFetch();

        const info = await ensureFont(renderer, { face: DEFAULT_FONT, fontsSrc: "/fonts", fetch: fetchFn });

        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            "/fonts/Arial-Regular-LGC.json",
            "/fonts/Arial-Regular-LGC.png"
        ]);
        // Not the Arial of the engine
        expect(Object.keys(renderer.fontAtlas.atlasIndexes)).toEqual(["arial-regular-lgc"]);
        expect(info).toMatchObject({ face: ARIAL_FONT, fallback: false });
    });

    test("the engine font is loaded by the engine", async () => {
        const renderer = createRenderer();
        const fetchFn = okFetch();

        const info = await ensureFont(renderer, { face: FALLBACK_FONT, fontsSrc: null, fetch: fetchFn });

        expect(fetchFn).not.toHaveBeenCalled();
        expect(info).toMatchObject({ face: "arial", fallback: false });
        expect(console.warn).not.toHaveBeenCalled();
    });
});

describe("getDefaultFontsSrc", () => {
    test("is the fonts directory next to the module", () => {
        expect(getDefaultFontsSrc("https://cdn.example/ext-mvt/dist/index.js")).toBe(
            "https://cdn.example/ext-mvt/dist/fonts"
        );
        expect(getDefaultFontsSrc("file:///app/node_modules/ext-mvt/dist/index.js")).toBe(
            "file:///app/node_modules/ext-mvt/dist/fonts"
        );
    });

    test("a module imported from a blob has no files beside it", () => {
        expect(getDefaultFontsSrc("blob:https://example.com/0b1e")).toBe(null);
        expect(getDefaultFontsSrc(undefined)).toBe(null);
        expect(getDefaultFontsSrc("")).toBe(null);
    });
});
