import { LabelPlacement, updateLabelZoom } from "../src/labels/placement";
import { createFakeAtlas } from "./fakeAtlas";
import { createLabel, createLine, createView } from "./labelFactory";

const atlas = createFakeAtlas();

// Texts of the labels that are placed (fading in or shown)
const placed = (p) =>
    p.states
        .filter((s) => s.target === 1)
        .map((s) => s.label.sourceText)
        .sort();

describe("LabelPlacement", () => {
    test("places labels that don't overlap, the first in the order wins", () => {
        const p = new LabelPlacement();
        // "Riga" is 28 x 14 px at the default size
        const a = createLabel("Riga", { sx: 100, sy: 100 }),
            b = createLabel("Rome", { sx: 110, sy: 104, mx: 5e6 }),
            c = createLabel("Oslo", { sx: 300, sy: 100, mx: 9e6 });

        p.run([a, b, c], createView(atlas), 0);

        expect(placed(p)).toEqual(["Oslo", "Riga"]);
        expect(p.changed).toBe(true);
    });

    test("without declutter everything is placed", () => {
        const p = new LabelPlacement();
        const a = createLabel("Riga", { sx: 100, sy: 100 }),
            b = createLabel("Rome", { sx: 110, sy: 104, mx: 5e6 });
        p.run([a, b], createView(atlas, { declutter: false }), 0);
        expect(placed(p)).toEqual(["Riga", "Rome"]);
    });

    test("allowOverlap label is placed over others and takes no space", () => {
        const p = new LabelPlacement();
        const a = createLabel("Riga", { sx: 100, sy: 100, style: { allowOverlap: true } }),
            b = createLabel("Rome", { sx: 110, sy: 104, mx: 5e6 });
        p.run([a, b], createView(atlas), 0);
        expect(placed(p)).toEqual(["Riga", "Rome"]);
    });

    test("padding and strength change the collision box", () => {
        // 28 px wide boxes, 8 px apart
        const make = () => [
            createLabel("Riga", { sx: 100, sy: 100 }),
            createLabel("Rome", { sx: 136, sy: 100, mx: 5e6 })
        ];

        let p = new LabelPlacement();
        p.run(make(), createView(atlas), 0);
        expect(placed(p).length).toBe(2);

        p = new LabelPlacement();
        p.run(make(), createView(atlas, { padding: 5 }), 0);
        expect(placed(p)).toEqual(["Riga"]);

        p = new LabelPlacement();
        p.run(make(), createView(atlas, { strength: 2 }), 0);
        expect(placed(p)).toEqual(["Riga"]);

        // The style padding is used instead of the view one
        p = new LabelPlacement();
        const labels = make();
        labels.forEach((l) => (l.style.padding = 0));
        p.run(labels, createView(atlas, { padding: 5 }), 0);
        expect(placed(p).length).toBe(2);
    });

    test("skips labels out of the rule zoom range, behind the horizon and out of the screen", () => {
        const p = new LabelPlacement();
        const low = createLabel("Low", { sx: 100, sy: 100, minZoom: 6 }),
            high = createLabel("High", { sx: 200, sy: 100, maxZoom: 5, mx: 1e6 }),
            inRange = createLabel("In", { sx: 300, sy: 100, minZoom: 5, maxZoom: 6, mx: 2e6 }),
            behind = createLabel("Behind", { sx: 400, sy: 100, mx: 3e6 }),
            off = createLabel("Off", { sx: 2000, sy: 100, mx: 4e6 }),
            transparent = createLabel("None", { sx: 500, sy: 100, mx: 5e6, style: { opacity: 0 } });

        behind.hidden = true;

        p.run([low, high, inRange, behind, off, transparent], createView(atlas, { zoom: 5 }), 0);

        expect(placed(p)).toEqual(["In"]);
        // A label out of the screen isn't laid out
        expect(off.shaped).toBe(null);
    });

    test("waits for the font", () => {
        const p = new LabelPlacement();
        const a = createLabel("Riga");
        const view = createView(atlas, { shape: () => false });
        p.run([a], view, 0);
        expect(p.states.length).toBe(0);
    });

    test("evaluates size and opacity at the style zoom, with the scale", () => {
        const a = createLabel("Riga", {
            style: {
                size: {
                    stops: [
                        [4, 10],
                        [6, 20]
                    ]
                },
                opacity: {
                    stops: [
                        [4, 0.5],
                        [6, 1]
                    ]
                }
            }
        });
        expect(updateLabelZoom(a, 5, 1)).toBe(true);
        expect(a.size).toBeCloseTo(15, 9);
        expect(a.opacity).toBeCloseTo(0.75, 9);
        expect(updateLabelZoom(a, 5, 1)).toBe(false);
        updateLabelZoom(a, 5, 2);
        expect(a.size).toBeCloseTo(30, 9);
    });
});

describe("LabelPlacement dots and anchors", () => {
    const style = { anchor: ["left", "right"], dot: { radius: 3, ringWidth: 1, maxZoom: 8 } };

    test("takes the first anchor that fits", () => {
        const p = new LabelPlacement();
        // The blocker is to the right of the city dot
        const blocker = createLabel("Wall", { sx: 130, sy: 100 }),
            city = createLabel("Riga", { sx: 100, sy: 100, mx: 1e6, style });

        p.run([blocker, city], createView(atlas), 0);

        const s = p.states.find((s) => s.label === city);
        expect(s.target).toBe(1);
        expect(s.anchor).toBe("right");
        expect(s.dot).toBe(true);
    });

    test("keeps the anchor a label has while it still fits", () => {
        const p = new LabelPlacement();
        const blocker = createLabel("Wall", { sx: 130, sy: 100 }),
            city = createLabel("Riga", { sx: 100, sy: 100, mx: 1e6, style });

        p.run([blocker, city], createView(atlas), 0);
        p.advance(300);

        // The blocker is gone, "left" fits again, but the text stays where it is
        p.run([city], createView(atlas), 1000);
        p.advance(1300);
        p.changed = false;

        expect(p.states.length).toBe(1);
        expect(p.states[0].anchor).toBe("right");

        // Nothing to repack while the label stays as it is
        p.run([city], createView(atlas), 2000);
        expect(p.changed).toBe(false);
    });

    test("the dot needs a place too", () => {
        const p = new LabelPlacement();
        // Over the dot, not over the text on either side
        const blocker = createLabel("i", { sx: 100, sy: 100 }),
            city = createLabel("Riga", { sx: 100, sy: 100, mx: 1e6, style });

        p.run([blocker, city], createView(atlas), 0);

        expect(placed(p)).toEqual(["i"]);
    });

    test("from the dot max zoom the text is centered on the point", () => {
        const p = new LabelPlacement();
        const city = createLabel("Riga", { sx: 100, sy: 100, style });

        p.run([city], createView(atlas, { zoom: 7 }), 0);
        expect(p.states[0].dot).toBe(true);
        expect(p.states[0].anchor).toBe("left");

        p.changed = false;
        p.run([city], createView(atlas, { zoom: 8 }), 100);
        expect(p.states[0].dot).toBe(false);
        expect(p.states[0].anchor).toBe("center");
        expect(p.changed).toBe(true);
    });
});

describe("LabelPlacement fades", () => {
    test("a placed label fades in", () => {
        const p = new LabelPlacement(300);
        const a = createLabel("Riga");

        p.run([a], createView(atlas), 1000);
        expect(p.states[0].fade).toBe(0);
        expect(p.isAnimating).toBe(true);

        expect(p.advance(1150)).toBe(true);
        expect(p.states[0].fade).toBeCloseTo(0.5, 9);

        p.advance(1300);
        expect(p.states[0].fade).toBe(1);
        expect(p.isAnimating).toBe(false);
        expect(p.advance(1400)).toBe(false);
    });

    test("a label waits its delay before it fades in, and isn't shown at all when it loses its place by then", () => {
        const p = new LabelPlacement(300);
        const a = createLabel("Riga");
        // It isn't sure that the terrain doesn't hide it
        a.fadeDelay = 250;

        p.run([a], createView(atlas), 1000);
        expect(p.states[0].t0).toBe(1250);

        p.advance(1200);
        expect(p.states[0].fade).toBe(0);
        expect(p.isAnimating).toBe(true);

        p.advance(1400);
        expect(p.states[0].fade).toBeCloseTo(0.5, 9);

        const q = new LabelPlacement(300);
        q.run([a], createView(atlas), 1000);
        q.advance(1100);
        expect(q.states[0].fade).toBe(0);

        // The terrain hides it
        q.run([], createView(atlas), 1100);
        expect(q.states.length).toBe(0);
    });

    test("a label that lost its place fades out and is removed", () => {
        const p = new LabelPlacement(300);
        const a = createLabel("Riga");

        p.run([a], createView(atlas), 0);
        p.advance(300);
        p.changed = false;

        p.run([], createView(atlas), 1000);
        expect(p.states[0].target).toBe(0);
        expect(p.states[0].fade).toBe(1);

        p.advance(1150);
        expect(p.states[0].fade).toBeCloseTo(0.5, 9);
        expect(p.changed).toBe(false);

        p.advance(1300);
        expect(p.states.length).toBe(0);
        expect(p.changed).toBe(true);
        expect(p.isAnimating).toBe(false);
    });

    test("a fade turns back from where it is", () => {
        const p = new LabelPlacement(300);
        const a = createLabel("Riga");

        p.run([a], createView(atlas), 0);
        p.advance(300);
        p.run([], createView(atlas), 1000);
        p.advance(1100);
        expect(p.states[0].fade).toBeCloseTo(2 / 3, 9);

        // Placed again a third of the way out
        p.run([a], createView(atlas), 1100);
        p.advance(1160);
        expect(p.states[0].fade).toBeCloseTo(2 / 3 + 0.2, 9);
        p.advance(1200);
        expect(p.states[0].fade).toBe(1);
    });

    test("zero duration shows and hides at once", () => {
        const p = new LabelPlacement(0);
        const a = createLabel("Riga");
        p.run([a], createView(atlas), 0);
        expect(p.states[0].fade).toBe(1);
        p.run([], createView(atlas), 1);
        expect(p.states.length).toBe(0);
    });

    test("clear removes everything at once", () => {
        const p = new LabelPlacement();
        p.run([createLabel("Riga")], createView(atlas), 0);
        p.changed = false;
        p.clear();
        expect(p.states.length).toBe(0);
        expect(p.changed).toBe(true);
        expect(p.isAnimating).toBe(false);
    });

    test("updates the sizes of the drawn labels on a zoom change", () => {
        const p = new LabelPlacement();
        const a = createLabel("Riga", {
            style: {
                size: {
                    stops: [
                        [4, 10],
                        [6, 20]
                    ]
                }
            }
        });
        p.run([a], createView(atlas, { zoom: 4 }), 0);
        expect(a.size).toBe(10);
        expect(p.updateZoom(5, 1)).toBe(true);
        expect(a.size).toBe(15);
        expect(p.updateZoom(5, 1)).toBe(false);
    });
});

describe("LabelPlacement feature identity", () => {
    test("the label of another tile of the same feature keeps the fade", () => {
        const p = new LabelPlacement(300);
        // The same city in a zoom 5 tile and in a zoom 6 one, a few meters apart
        const parent = createLabel("Riga", { zoom: 5, mx: 2684000, my: 7750000 }),
            child = createLabel("Riga", { zoom: 6, mx: 2684300, my: 7749800 });

        p.run([parent], createView(atlas), 0);
        p.advance(300);
        p.changed = false;

        p.run([child], createView(atlas), 1000);

        expect(p.states.length).toBe(1);
        expect(p.states[0].label).toBe(child);
        expect(p.states[0].fade).toBe(1);
        expect(p.states[0].target).toBe(1);
        // The renderer repacks: the label, so its position, has changed
        expect(p.changed).toBe(true);
        expect(p.isAnimating).toBe(false);
    });

    test("a feature is placed once when two of its labels are candidates", () => {
        const p = new LabelPlacement();
        const parent = createLabel("Riga", { zoom: 5, mx: 2684000, my: 7750000, sx: 100, sy: 100 }),
            child = createLabel("Riga", { zoom: 6, mx: 2684300, my: 7749800, sx: 500, sy: 400 });

        p.run([parent, child], createView(atlas), 0);

        expect(p.states.length).toBe(1);
        expect(p.states[0].label).toBe(parent);
    });

    test("places far apart and other rules are different features", () => {
        const p = new LabelPlacement();
        const riga = createLabel("Riga", { mx: 2684000, my: 7750000, sx: 100, sy: 100 }),
            other = createLabel("Riga", { mx: 9000000, my: 1000000, sx: 300, sy: 300 }),
            station = createLabel("Riga", { ruleId: "station", mx: 2684000, my: 7750000, sx: 500, sy: 500 });

        p.run([riga, other, station], createView(atlas), 0);

        expect(p.states.length).toBe(3);
    });

    test("a faded out feature is forgotten", () => {
        const p = new LabelPlacement(300);
        const a = createLabel("Riga");
        p.run([a], createView(atlas), 0);
        p.advance(300);
        p.run([], createView(atlas), 400);
        p.advance(800);
        expect(p.states.length).toBe(0);

        // It fades in again
        p.run([a], createView(atlas), 1000);
        expect(p.states[0].fade).toBe(0);
    });
});

describe("LabelPlacement along lines", () => {
    // A street name on a straight street through its point: "MAIN" is 28 px long at the default size,
    // the test font has letters half an em wide
    const street = (text, sx, sy, options = {}) => {
        const label = createLabel(text, { sx, sy, line: options.line || createLine(options), ...options });
        const dx = options.dx ?? 100,
            dy = options.dy ?? 0;
        // The path of the screen: x, y, y is up. The label point is its second point
        label.path = options.path || [sx - dx, -sy - dy, sx, -sy, sx + dx, -sy + dy];
        label.pathAnchor = 1;
        return label;
    };

    test("puts the glyphs of a label where its line is", () => {
        const p = new LabelPlacement();
        const a = street("MAIN", 400, 300);

        p.run([a], createView(atlas), 0);

        expect(placed(p)).toEqual(["MAIN"]);

        const state = p.states[0];
        expect(state.fits).toBe(true);
        expect(state.flip).toBe(false);
        // x, y from the label point and the angle of every glyph
        expect(Array.from(state.glyphs).map((v) => +v.toFixed(3))).toEqual([
            -10.5, 0, 0, -3.5, 0, 0, 3.5, 0, 0, 10.5, 0, 0
        ]);
    });

    test("turns the text around on a line that goes from right to left", () => {
        const p = new LabelPlacement();
        p.run([street("MAIN", 400, 300, { dx: -100 })], createView(atlas), 0);

        const state = p.states[0];
        expect(state.flip).toBe(true);
        // It still reads from left to right
        expect(
            Array.from(state.glyphs)
                .filter((v, i) => i % 3 === 0)
                .map((v) => +v.toFixed(3))
        ).toEqual([-10.5, -3.5, 3.5, 10.5]);
    });

    test("isn't placed where its line has no place for it", () => {
        const p = new LabelPlacement();
        const short = street("MAIN", 400, 300, { dx: 10 }),
            corner = street("SIDE", 200, 300, { path: [100, -300, 200, -300, 200, -200], mx: 1e6 });

        p.run([short, corner], createView(atlas), 0);

        expect(placed(p)).toEqual([]);
    });

    test("labels of crossing streets don't lie on each other", () => {
        const make = () => [
            street("MAIN", 400, 300),
            street("SIDE", 400, 300, { dx: 0, dy: 100, mx: 1e6 }),
            // The same crossing, far enough along the street
            street("NEXT", 400, 340, { dx: 0, dy: 100, mx: 2e6 })
        ];

        let p = new LabelPlacement();
        p.run(make(), createView(atlas), 0);
        expect(placed(p)).toEqual(["MAIN", "NEXT"]);

        p = new LabelPlacement();
        p.run(make(), createView(atlas, { declutter: false }), 0);
        expect(placed(p)).toEqual(["MAIN", "NEXT", "SIDE"]);
    });

    test("a label at a point and a label along a line don't lie on each other", () => {
        const p = new LabelPlacement();
        const city = createLabel("Riga", { sx: 400, sy: 300 }),
            a = street("MAIN", 400, 300, { mx: 1e6 }),
            b = street("SIDE", 400, 330, { mx: 2e6 });

        p.run([city, a, b], createView(atlas), 0);

        expect(placed(p)).toEqual(["Riga", "SIDE"]);
    });

    test("the same name isn't repeated close by, on other pieces of the street either", () => {
        // Three quarters of the spacing of the line: 187.5 px
        const make = (distance) => [
            street("MAIN", 200, 300),
            street("MAIN", 200 + distance, 300, { mx: 1e6 }),
            street("SIDE", 200, 340, { mx: 2e6 })
        ];

        let p = new LabelPlacement();
        p.run(make(150), createView(atlas), 0);
        expect(placed(p)).toEqual(["MAIN", "SIDE"]);

        p = new LabelPlacement();
        p.run(make(200), createView(atlas), 0);
        expect(placed(p)).toEqual(["MAIN", "MAIN", "SIDE"]);

        // A line with labels closer to each other
        p = new LabelPlacement();
        const labels = make(150);
        labels[1].line.spacing = 100;
        p.run(labels, createView(atlas), 0);
        expect(placed(p)).toEqual(["MAIN", "MAIN", "SIDE"]);
    });

    test("keeps the label while it is placed, and fades it out when its line has no place for it", () => {
        const p = new LabelPlacement(300);
        const a = street("MAIN", 400, 300);
        const view = createView(atlas);

        p.run([a], view, 0);
        p.run([a], view, 300);

        const state = p.states[0];
        expect(state.fade).toBe(1);

        // The street has moved on the screen: the glyphs follow it
        a.sx = 420;
        a.path = [320, -300, 420, -300, 520, -270];
        p.changed = false;
        p.run([a], view, 400);

        expect(p.states[0]).toBe(state);
        expect(p.changed).toBe(false);
        expect(state.glyphs[9]).toBeLessThan(10.5);
        expect(state.glyphs[10]).toBeGreaterThan(0);

        // The street is too short now
        a.path = [415, -300, 420, -300, 425, -300];
        p.run([a], view, 500);
        expect(state.target).toBe(0);
    });
});
