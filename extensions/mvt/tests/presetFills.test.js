import { evaluateZoomValue } from "../src/labels/styleValue";
import { presetFills } from "../src/presets/presetFills";

const opacityAt = (r, zoom) => evaluateZoomValue(r.opacity, {}, zoom, 1);

describe("presetFills", () => {
    test("draws the water of the OpenMapTiles water layer", () => {
        const rules = presetFills();

        expect(rules.map((r) => r.id)).toEqual(["water-area"]);
        expect(rules[0].layer).toBe("water");

        // Seas, lakes and rivers, without the water that goes under the ground
        expect(rules[0].filter({ class: "ocean" }, 5)).toBe(true);
        expect(rules[0].filter({ class: "lake", intermittent: 0 }, 9)).toBe(true);
        expect(rules[0].filter({ class: "river", brunnel: "bridge" }, 12)).toBe(true);
        expect(rules[0].filter({ class: "river", brunnel: "tunnel" }, 12)).toBe(false);
    });

    test("the water is evened on far zooms and is seen itself on close ones, as in the Mapbox satellite style", () => {
        const [water] = presetFills();

        // hsl(200, 35%, 28%)
        expect(water.color).toBe("#2e5060");
        expect(opacityAt(water, 3)).toBe(0.8);
        expect(opacityAt(water, 10)).toBe(0.8);
        expect(opacityAt(water, 13)).toBeCloseTo(0.4, 9);
        expect(opacityAt(water, 16)).toBe(0);
        // Nothing is drawn where the color is gone
        expect(water.maxZoom).toBe(16);
        expect(water.minZoom).toBeUndefined();
    });

    test("the options turn the water off and set its color and opacity", () => {
        expect(presetFills({ waterAreas: false })).toEqual([]);
        expect(presetFills({ waterAreas: true }).length).toBe(1);

        const [water] = presetFills({ waterAreaColor: "#102030", waterAreaOpacity: 0.5 });
        expect(water.color).toBe("#102030");
        expect(opacityAt(water, 8)).toBe(0.4);
        expect(opacityAt(water, 13)).toBeCloseTo(0.2, 9);

        // An option that isn't set is the default
        expect(presetFills({ waterAreaColor: undefined })[0].color).toBe("#2e5060");
    });
});

describe("presetFills of another style", () => {
    const style = {
        version: 1,
        variables: { waterAreaColor: "#111111", waterAreaOpacity: 1 },
        kinds: { waterAreas: true },
        fills: [
            {
                id: "water",
                kind: "waterAreas",
                layer: "water",
                color: "@waterAreaColor",
                opacity: 0.5,
                opacityScale: "@waterAreaOpacity"
            }
        ]
    };

    test("the rules are of the style, the options set its kinds and variables", () => {
        expect(presetFills({ style })).toEqual([{ id: "water", layer: "water", color: "#111111", opacity: 0.5 }]);
        expect(presetFills({ style, waterAreaColor: "#222222", waterAreaOpacity: 0.5 })[0]).toMatchObject({
            color: "#222222",
            opacity: 0.25
        });
        expect(presetFills({ style, waterAreas: false })).toEqual([]);
    });
});
