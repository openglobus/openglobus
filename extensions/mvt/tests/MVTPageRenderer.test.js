import { MVTPageRenderer } from "../src/drape/MVTPageRenderer";
import { FILL_PROGRAM } from "../src/drape/shaders";
import { createDrape, FILL_RULES } from "./drapeFixtures";
import { createGL, createHandler, draws, names, uniform } from "./glMock";

// The engine framebuffer needs a real context
const framebuffer = vi.hoisted(() => ({ calls: [] }));

vi.mock("@openglobus/og", async (importOriginal) => {
    const og = await importOriginal();
    return {
        ...og,
        Framebuffer: class {
            constructor(handler, options) {
                framebuffer.calls.push(["new", options]);
            }
            init() {}
            activate() {
                framebuffer.calls.push(["activate"]);
            }
            deactivate() {
                framebuffer.calls.push(["deactivate"]);
            }
            setSize(w, h) {
                framebuffer.calls.push(["setSize", w, h]);
            }
            bindOutputTexture(texture) {
                framebuffer.calls.push(["bindOutputTexture", texture]);
            }
            destroy() {
                framebuffer.calls.push(["destroy"]);
            }
        }
    };
});

function createRenderer(rules = FILL_RULES) {
    const { gl, calls } = createGL();
    const handler = createHandler(gl);
    const renderer = { handler, enableBlendOneSrcAlpha: vi.fn(), enableBlendDefault: vi.fn() };

    const pages = new MVTPageRenderer();
    pages.setRules(rules);
    pages.attach(renderer);

    framebuffer.calls.length = 0;
    calls.length = 0;

    return { pages, renderer, handler, calls };
}

describe("MVTPageRenderer", () => {
    test("adds its program once for the renderer", () => {
        const { pages, renderer, handler } = createRenderer();
        expect(handler.added).toEqual([FILL_PROGRAM]);
        expect(pages.isAttached).toBe(true);

        const other = new MVTPageRenderer();
        other.attach(renderer);
        expect(handler.added).toEqual([FILL_PROGRAM]);
    });

    test("tells whether a page has something to draw", () => {
        const { pages } = createRenderer();
        const drape = createDrape();

        // The vector tile of the zoom 8 itself
        expect(pages.hasGeometry(drape, 8, 0, 0, 8, 0, 0, 9)).toBe(true);
        // Its quarters: the lake is in the north-west, the park in the south-east
        expect(pages.hasGeometry(drape, 8, 0, 0, 9, 0, 0, 9)).toBe(true);
        expect(pages.hasGeometry(drape, 8, 0, 0, 9, 1, 1, 9)).toBe(true);
        expect(pages.hasGeometry(drape, 8, 0, 0, 9, 1, 0, 9)).toBe(false);
        // The park rule ends at the zoom 12
        expect(pages.hasGeometry(drape, 8, 0, 0, 9, 1, 1, 12)).toBe(false);
        // A terrain tile far deeper than the vector tile, over the lake and aside of it
        expect(pages.hasGeometry(drape, 8, 0, 0, 12, 2, 2, 9)).toBe(true);
        expect(pages.hasGeometry(drape, 8, 0, 0, 12, 15, 0, 9)).toBe(false);
    });

    test("draws the polygons of the rules into the page texture", () => {
        const { pages, calls } = createRenderer();
        const drape = createDrape();
        const texture = pages.createTexture(256);

        calls.length = 0;
        pages.begin();
        const count = pages.renderToTexture(texture, drape, 8, 0, 0, 8, 0, 0, 256, 9);
        pages.end();

        expect(count).toBe(2);
        expect(framebuffer.calls).toEqual([["activate"], ["bindOutputTexture", texture], ["deactivate"]]);

        expect(calls).toContainEqual(["viewport", 0, 0, 256, 256]);
        expect(calls).toContainEqual(["clear", "COLOR_BUFFER_BIT"]);

        const d = draws(calls);
        expect(d.length).toBe(2);
        expect(d[0]).toEqual(["drawElements", "TRIANGLES", 6, "UNSIGNED_INT", 0]);

        // Blue at a half, premultiplied, then the green park
        expect(uniform(calls, "u_color")).toEqual([
            [0, 0, 0.5, 0.5],
            [0, 1, 0, 1]
        ]);
        // The mesh is 8192 wide, the page 256 px
        expect(uniform(calls, "u_scale")).toEqual([[256 / 8192]]);
        expect(uniform(calls, "u_offset")).toEqual([[0, 0]]);
    });

    test("a page of a deeper terrain tile is a part of the vector tile, magnified", () => {
        const { pages, calls } = createRenderer();
        const drape = createDrape();

        pages.begin();
        calls.length = 0;
        // The south-east quarter
        pages.drawPage(pages._renderer.handler.gl, drape, 8, 0, 0, 9, 1, 1, 256, 9);

        expect(uniform(calls, "u_scale")).toEqual([[512 / 8192]]);
        expect(uniform(calls, "u_offset")).toEqual([[-256, -256]]);
        // Both rules are drawn, the page isn't cleared here: it is of the caller
        expect(draws(calls).length).toBe(2);
        expect(names(calls)).not.toContain("clear");
    });

    test("skips the rules out of their zooms and the transparent ones", () => {
        const { pages, calls } = createRenderer([
            { layer: "water", minZoom: 10 },
            { layer: "park", opacity: 0 },
            {
                layer: "park",
                opacity: {
                    stops: [
                        [8, 0],
                        [10, 1]
                    ]
                },
                color: "#ffffff"
            }
        ]);
        const drape = createDrape(undefined, [{ layer: "water" }, { layer: "park" }, { layer: "park" }]);

        pages.begin();
        calls.length = 0;
        expect(pages.drawPage(pages._renderer.handler.gl, drape, 8, 0, 0, 8, 0, 0, 256, 9)).toBe(1);
        expect(uniform(calls, "u_color")).toEqual([[0.5, 0.5, 0.5, 0.5]]);
    });

    test("sets its state, gives the engine one back and makes the mipmaps", () => {
        const { pages, renderer, calls } = createRenderer();
        const drape = createDrape();
        const a = pages.createTexture(256),
            b = pages.createTexture(256);

        calls.length = 0;
        pages.begin();

        expect(calls).toContainEqual(["disable", "DEPTH_TEST"]);
        expect(calls).toContainEqual(["disable", "CULL_FACE"]);
        expect(renderer.enableBlendOneSrcAlpha).toHaveBeenCalledTimes(1);

        pages.renderToTexture(a, drape, 8, 0, 0, 8, 0, 0, 256, 9);
        pages.renderToTexture(b, drape, 8, 0, 0, 9, 0, 0, 256, 9);

        calls.length = 0;
        pages.end();

        expect(calls).toContainEqual(["enable", "DEPTH_TEST"]);
        expect(calls).toContainEqual(["enable", "CULL_FACE"]);
        expect(renderer.enableBlendDefault).toHaveBeenCalledTimes(1);
        expect(names(calls).filter((n) => n === "generateMipmap").length).toBe(2);
        expect(calls).toContainEqual(["texParameteri", "TEXTURE_2D", "TEXTURE_MIN_FILTER", "LINEAR_MIPMAP_LINEAR"]);

        // Without mipmaps the page is sampled as it is
        pages.mipmaps = false;
        pages.begin();
        pages.renderToTexture(a, drape, 8, 0, 0, 8, 0, 0, 256, 9);
        calls.length = 0;
        pages.end();
        expect(names(calls)).not.toContain("generateMipmap");
        expect(calls).toContainEqual(["texParameteri", "TEXTURE_2D", "TEXTURE_MIN_FILTER", "LINEAR"]);
    });

    test("the page size follows the layer", () => {
        const { pages } = createRenderer();
        const drape = createDrape();

        pages.begin();
        pages.renderToTexture(pages.createTexture(512), drape, 8, 0, 0, 8, 0, 0, 512, 9);
        expect(framebuffer.calls).toContainEqual(["setSize", 512, 512]);

        framebuffer.calls.length = 0;
        pages.renderToTexture(pages.createTexture(512), drape, 8, 0, 0, 8, 0, 0, 512, 9);
        expect(framebuffer.calls.some((c) => c[0] === "setSize")).toBe(false);
    });

    test("makes page textures of linear colors kept as sRGB", () => {
        const { pages, calls } = createRenderer();
        pages.createTexture(256);
        expect(calls.find((c) => c[0] === "texImage2D").slice(1, 9)).toEqual([
            "TEXTURE_2D",
            0,
            "SRGB8_ALPHA8",
            256,
            256,
            0,
            "RGBA",
            "UNSIGNED_BYTE"
        ]);
    });

    test("detach frees the framebuffer", () => {
        const { pages } = createRenderer();
        pages.detach();
        expect(pages.isAttached).toBe(false);
        expect(framebuffer.calls).toEqual([["destroy"]]);
    });
});
