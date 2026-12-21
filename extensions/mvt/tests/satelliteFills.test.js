import { evaluateZoomValue } from "../src/labels/styleValue";
import { satelliteFills } from "../src/presets/satelliteFills";

const opacityAt = (r, zoom) => evaluateZoomValue(r.opacity, {}, zoom, 1);

describe("satelliteFills", () => {
    test("draws the water of the OpenMapTiles water layer", () => {
        const rules = satelliteFills();

        expect(rules.map((r) => r.id)).toEqual(["water-area"]);
        expect(rules[0].layer).toBe("water");

        // Seas, lakes and rivers, without the water that goes under the ground
        expect(rules[0].filter({ class: "ocean" }, 5)).toBe(true);
        expect(rules[0].filter({ class: "lake", intermittent: 0 }, 9)).toBe(true);
        expect(rules[0].filter({ class: "river", brunnel: "bridge" }, 12)).toBe(true);
        expect(rules[0].filter({ class: "river", brunnel: "tunnel" }, 12)).toBe(false);
    });

    test("the water is evened on far zooms and is seen itself on close ones, as in the Mapbox satellite style", () => {
        const [water] = satelliteFills();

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
        expect(satelliteFills({ waterAreas: false })).toEqual([]);
        expect(satelliteFills({ waterAreas: true }).length).toBe(1);

        const [water] = satelliteFills({ waterAreaColor: "#102030", waterAreaOpacity: 0.5 });
        expect(water.color).toBe("#102030");
        expect(opacityAt(water, 8)).toBe(0.4);
        expect(opacityAt(water, 13)).toBeCloseTo(0.2, 9);

        // An option that isn't set is the default
        expect(satelliteFills({ waterAreaColor: undefined })[0].color).toBe("#2e5060");
    });
});
