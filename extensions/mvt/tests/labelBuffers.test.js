import { getLabelLayout, getLabelTextBox, parseColor, resolveStyle } from "../src/labels/label";
import {
    DYNAMIC_FLOATS,
    LabelBuffers,
    OFFSET_COLOR,
    OFFSET_HALO,
    PICKING_FLOATS,
    STATIC_FLOATS,
    STATIC_STRIDE
} from "../src/labels/labelBuffers";
import { createFakeAtlas } from "./fakeAtlas";
import { createLabel, createLine, shapeLabel } from "./labelFactory";

const atlas = createFakeAtlas();

function createState(text, options = {}, state = {}) {
    const label = createLabel(text, options);
    shapeLabel(label, atlas);
    return {
        key: text,
        label,
        t0: 0,
        from: 0,
        target: 1,
        fade: 1,
        anchor: "center",
        dot: false,
        pass: 1,
        glyphs: null,
        flip: false,
        fits: true,
        ...state
    };
}

describe("label style", () => {
    test("parses colors to bytes", () => {
        expect(parseColor("#ff0000", "#000")).toEqual([255, 0, 0, 255]);
        expect(parseColor("rgba(0, 128, 255, 0.5)", "#000")).toEqual([0, 128, 255, 128]);
        expect(parseColor([1, 0.5, 0], "#000")).toEqual([255, 128, 0, 255]);
        expect(parseColor([1, 1, 1, 0.2], "#000")).toEqual([255, 255, 255, 51]);
        expect(parseColor(undefined, "#00ff00")).toEqual([0, 255, 0, 255]);
    });

    test("applies the defaults", () => {
        const s = resolveStyle({}, "MyFont");
        expect(s.face).toBe("MyFont");
        expect(s.color).toEqual([255, 255, 255, 255]);
        expect(s.haloWidth).toBeGreaterThan(0);
        expect(s.anchors).toEqual(["center"]);
        expect(s.maxWidth).toBe(10);
        expect(s.lineHeight).toBe(1.2);
        expect(s.dot).toBe(null);
        expect(s.isDynamic).toBe(false);
        expect(s.padding).toBe(-1);
    });

    test("takes the engine label names for the halo and the alignment", () => {
        const s = resolveStyle({ outline: 2, outlineColor: "#0000ff", align: "left", offset: [3, 4] }, "f");
        expect(s.haloWidth).toBe(2);
        expect(s.haloColor).toEqual([0, 0, 255, 255]);
        expect(s.anchors).toEqual(["left"]);
        expect(s.offsetX).toBe(3);
        expect(s.offsetY).toBe(4);
    });

    test("resolves the dot, weight and italic", () => {
        const s = resolveStyle(
            { dot: true, weight: "bold", italic: true, size: { stops: [[0, 1]] }, face: "Other" },
            "f"
        );
        expect(s.dot.radius).toBeGreaterThan(0);
        expect(s.dot.maxZoom).toBe(Infinity);
        expect(s.weight).toBeGreaterThan(0);
        expect(s.skew).toBeGreaterThan(0);
        expect(s.isDynamic).toBe(true);
        expect(s.face).toBe("Other");
        expect(resolveStyle({ dot: { radius: 5, maxZoom: 8 } }, "f").dot).toMatchObject({ radius: 5, maxZoom: 8 });
    });

    test("with a dot the text of a side anchor starts behind the dot edge", () => {
        const label = createLabel("Riga", { style: { dot: { radius: 3, ringWidth: 1 }, offset: [1, 2] } });
        shapeLabel(label, atlas);
        const out = { originX: 0, originY: 0, offsetX: 0, offsetY: 0 };

        expect(getLabelLayout(label, "left", true, out)).toMatchObject({ originX: 0, offsetX: 5, offsetY: 2 });
        expect(getLabelLayout(label, "right", true, out)).toMatchObject({ originX: -2, offsetX: -3, offsetY: 2 });
        expect(getLabelLayout(label, "top", true, out)).toMatchObject({ offsetX: 1, offsetY: -2 });
        expect(getLabelLayout(label, "bottom", true, out)).toMatchObject({ offsetX: 1, offsetY: 6 });
        // Without the dot only the style offset is left
        expect(getLabelLayout(label, "left", false, out)).toMatchObject({ offsetX: 1, offsetY: 2 });

        // 2 x 1 em at 14 px, from the dot edge
        getLabelLayout(label, "left", true, out);
        expect(getLabelTextBox(label, out)).toEqual([5, -5, 33, 9]);
    });
});

describe("LabelBuffers", () => {
    test("packs a quad per glyph", () => {
        const b = new LabelBuffers();
        const riga = createState("Riga", { x: 100, y: 200, z: 300, style: { color: "#ff0000", haloColor: "#00ff00" } });

        b.pack([riga]);

        expect(b.count).toBe(4);
        expect(b.staticData.byteLength % STATIC_STRIDE).toBe(0);

        const f = new Float32Array(b.staticData),
            u8 = new Uint8Array(b.staticData);

        // The second letter: centered 2 em wide text, quad 0.05 em from its pen
        const o = STATIC_FLOATS;
        expect(Array.from(f.slice(o, o + 6))).toEqual([0, 0, 0, 100, 200, 300]);
        expect(f[o + 6]).toBeCloseTo(-1 + 0.5 + 0.05, 6);
        expect(f[o + 8]).toBeCloseTo(0.4, 6);
        expect(f[o + 9]).toBeCloseTo(0.7, 6);
        // Font index, then the baseline the italic shear is around
        expect(f[o + 16]).toBe(0);
        expect(f[o + 17]).toBeCloseTo(f[o + 7] - 0.7, 6);
        expect(Array.from(u8.slice(o * 4 + OFFSET_COLOR, o * 4 + OFFSET_COLOR + 4))).toEqual([255, 0, 0, 255]);
        expect(Array.from(u8.slice(o * 4 + OFFSET_HALO, o * 4 + OFFSET_HALO + 4))).toEqual([0, 255, 0, 255]);
    });

    test("splits the position in two floats that give it back", () => {
        const b = new LabelBuffers();
        const x = 4189123.456,
            y = -1234567.891,
            z = 4712345.678;

        b.pack([createState("A", { x, y, z })]);

        const f = new Float32Array(b.staticData);

        expect(f[0] + f[3]).toBeCloseTo(x, 1);
        expect(f[1] + f[4]).toBeCloseTo(y, 1);
        expect(f[2] + f[5]).toBeCloseTo(z, 1);
        // The high part is exact in a float
        expect(f[0] % 65536).toBe(0);
        expect(Math.abs(f[3])).toBeLessThan(65536);
    });

    test("justifies the lines and applies the anchor", () => {
        const b = new LabelBuffers();
        const uk = createState("United Kingdom", { style: { maxWidth: 6 } }, { anchor: "left" });

        b.pack([uk]);

        const f = new Float32Array(b.staticData);
        // Left anchor: both lines start at the point
        expect(f[6]).toBeCloseTo(0.05, 6);
        expect(f[6 * STATIC_FLOATS + 6]).toBeCloseTo(0.05, 6);

        uk.anchor = "center";
        b.pack([uk]);
        // Centered: the first line is 0.5 em shorter than the second one, 3.5 em wide
        expect(f[6]).toBeCloseTo(-1.75 + 0.25 + 0.05, 6);
        expect(f[6 * STATIC_FLOATS + 6]).toBeCloseTo(-1.75 + 0.05, 6);
        // The second line is a line height lower
        expect(f[7] - f[6 * STATIC_FLOATS + 7]).toBeCloseTo(1.2, 6);
    });

    test("packs the dot before its text", () => {
        const b = new LabelBuffers();
        const style = { dot: { radius: 3, ringWidth: 1.5, color: "#ffffff", ringColor: "#000000" } };
        const city = createState("Riga", { style }, { anchor: "left", dot: true });

        b.pack([city]);

        expect(b.count).toBe(5);

        const f = new Float32Array(b.staticData);
        // -1 instead of the font index, then the radius and the ring width
        expect(f[16]).toBe(-1);
        expect(f[17]).toBe(3);
        expect(f[18]).toBe(1.5);
        // The text starts behind the dot edge
        expect(f[STATIC_FLOATS + 14]).toBe(4.5);
        expect(f[STATIC_FLOATS + 16]).toBe(0);

        // The dot isn't drawn from its max zoom
        city.dot = false;
        b.pack([city]);
        expect(b.count).toBe(4);
    });

    test("writes sizes and opacities", () => {
        const b = new LabelBuffers();
        const a = createState("AB", {}, { fade: 0.5 });
        a.label.size = 20;
        a.label.opacity = 0.8;

        b.pack([a]);

        // Size and opacity, then the place of a glyph along a line: none for a label at a point
        expect(Array.from(b.dynamicData.slice(0, 2 * DYNAMIC_FLOATS))).toEqual(
            [20, 0.4, 0, 0, 0, 20, 0.4, 0, 0, 0].map(Math.fround)
        );

        a.fade = 1;
        a.label.size = 22;
        b.packDynamic();

        expect(Array.from(b.dynamicData.slice(0, 2 * DYNAMIC_FLOATS))).toEqual(
            [22, 0.8, 0, 0, 0, 22, 0.8, 0, 0, 0].map(Math.fround)
        );
    });

    test("a label along a line has every glyph on its own, turned at its place", () => {
        const b = new LabelBuffers();
        const street = createState(
            "AB",
            { line: createLine(), style: { dot: true, italic: true } },
            { fade: 0.5, glyphs: new Float32Array([-5, 1, 0.1, 5, 2, 0.2]), dot: true }
        );
        street.label.size = 20;

        b.pack([street]);

        // No dot
        expect(b.count).toBe(2);

        const f = new Float32Array(b.staticData);

        // The quad of a glyph from its center on the line: left, top, width, height
        expect(Array.from(f.slice(6, 10)).map((v) => +v.toFixed(4))).toEqual([-0.2, 0.45, 0.4, 0.7]);
        expect(Array.from(f.slice(STATIC_FLOATS + 6, STATIC_FLOATS + 10)).map((v) => +v.toFixed(4))).toEqual([
            -0.2, 0.45, 0.4, 0.7
        ]);
        // No offset of the whole text, the font, the baseline from the line for the slant
        expect(Array.from(f.slice(14, 18)).map((v) => +v.toFixed(4))).toEqual([0, 0, 0, -0.25]);

        // Size, opacity, then the place and the angle of the glyph
        expect(Array.from(b.dynamicData.slice(0, 2 * DYNAMIC_FLOATS)).map((v) => +v.toFixed(4))).toEqual([
            20, 0.5, -5, 1, 0.1, 20, 0.5, 5, 2, 0.2
        ]);

        // The line has no place for the text in the frame
        street.fits = false;
        b.packDynamic();
        expect(Array.from(b.dynamicData.slice(0, 2 * DYNAMIC_FLOATS))).toEqual([20, 0, 0, 0, 0, 20, 0, 0, 0, 0]);
    });

    test("a label along a line isn't picked", () => {
        const b = new LabelBuffers();
        const street = createState("AB", { line: createLine() }, { glyphs: new Float32Array(6) }),
            city = createState("Riga");
        street.label.picking = { _pickingColorU: [0.1, 0.2, 0.3] };
        city.label.picking = { _pickingColorU: [0.4, 0.5, 0.6] };

        b.pack([street, city]);
        b.packPicking();

        expect(b.pickingCount).toBe(1);
        expect(b.pickingData[10]).toBeCloseTo(0.4, 6);
    });

    test("skips labels that aren't shaped, and keeps the capacity", () => {
        const b = new LabelBuffers();
        const a = createState("Riga");
        const raw = createState("Rome");
        raw.label.shaped = null;

        b.pack([a, raw]);
        expect(b.count).toBe(4);
        expect(b.states).toEqual([a]);

        const size = b.staticData.byteLength;
        b.pack([]);
        expect(b.count).toBe(0);
        expect(b.staticData.byteLength).toBe(size);
    });

    test("packs picking boxes of the labels with a picking color", () => {
        const b = new LabelBuffers();
        const a = createState("Riga", { x: 10, y: 20, z: 30 });
        const noColor = createState("Rome");
        const fading = createState("Oslo", {}, { target: 0 });

        a.label.picking = { _pickingColorU: new Float32Array([0.1, 0.2, 0.3]) };
        fading.label.picking = { _pickingColorU: new Float32Array([0.4, 0.5, 0.6]) };

        b.pack([a, noColor, fading]);
        b.packPicking(1);

        expect(b.pickingCount).toBe(1);

        const f = b.pickingData;
        expect(Array.from(f.slice(0, 6))).toEqual([0, 0, 0, 10, 20, 30]);
        // 28 x 14 px box around the point
        expect(Array.from(f.slice(6, 10))).toEqual([-14, -7, 14, 7]);
        expect(Array.from(f.slice(10, PICKING_FLOATS))).toEqual([0.1, 0.2, 0.3].map(Math.fround));

        b.packPicking(2);
        expect(Array.from(f.slice(6, 10))).toEqual([-28, -14, 28, 14]);
    });
});
