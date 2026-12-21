import { evaluateZoomValue } from "../src/labels/styleValue";
import { satelliteLines as presetLines } from "../src/presets/satelliteLines";
import { SATELLITE_SOFT_STYLE, SATELLITE_STYLE } from "../src/presets/satelliteStyle";

// The rules of the satellite style: the default one of the presets is the soft one, made of it
const satelliteLines = (options = {}) => presetLines({ style: SATELLITE_STYLE, ...options });

const ids = (rules) => rules.map((r) => r.id);
const rule = (rules, id) => rules.find((r) => r.id === id);
const widthAt = (r, zoom) => evaluateZoomValue(r.width, {}, zoom, 1);

describe("satelliteLines", () => {
    test("draws roads under borders, minor roads first", () => {
        expect(ids(satelliteLines())).toEqual([
            "road-minor",
            "road-middle",
            "road-primary",
            "road-major",
            "border-region",
            "border-country"
        ]);
    });

    test("leaves out what is off", () => {
        expect(ids(satelliteLines({ roads: false }))).toEqual(["border-region", "border-country"]);
        expect(ids(satelliteLines({ minorRoads: false }))).toEqual([
            "road-primary",
            "road-major",
            "border-region",
            "border-country"
        ]);
        expect(ids(satelliteLines({ borders: false, regionBorders: false, roads: false }))).toEqual([]);
        expect(ids(satelliteLines({ regionBorders: false })).includes("border-region")).toBe(false);
    });

    test("rules read the OpenMapTiles layers", () => {
        const rules = satelliteLines();
        expect(rules.filter((r) => r.layer === "transportation").length).toBe(4);
        expect(rules.filter((r) => r.layer === "boundary").length).toBe(2);
    });

    test("roads are taken by class, without the ones in tunnels", () => {
        const rules = satelliteLines();
        const takes = (id, p) => rule(rules, id).filter(p, 10);

        expect(takes("road-major", { class: "motorway" })).toBe(true);
        expect(takes("road-major", { class: "trunk" })).toBe(true);
        expect(takes("road-major", { class: "primary" })).toBe(false);
        expect(takes("road-primary", { class: "primary" })).toBe(true);
        expect(takes("road-middle", { class: "secondary" })).toBe(true);
        expect(takes("road-middle", { class: "tertiary" })).toBe(true);
        expect(takes("road-minor", { class: "minor" })).toBe(true);
        expect(takes("road-minor", { class: "rail" })).toBe(false);
        expect(takes("road-major", { class: "ferry" })).toBe(false);

        expect(takes("road-major", { class: "motorway", brunnel: "tunnel" })).toBe(false);
        expect(takes("road-major", { class: "motorway", brunnel: "bridge" })).toBe(true);
    });

    test("borders in the sea are drawn when they are asked for, dashed, under the borders on land", () => {
        expect(ids(satelliteLines()).includes("border-maritime")).toBe(false);

        const rules = satelliteLines({ maritimeBorders: true });
        expect(ids(rules)).toEqual([
            "road-minor",
            "road-middle",
            "road-primary",
            "road-major",
            "border-maritime",
            "border-region",
            "border-country"
        ]);

        const sea = rule(rules, "border-maritime");
        expect(sea.layer).toBe("boundary");
        expect(sea.dash).toEqual([4, 3]);
        expect(sea.minZoom).toBeUndefined();

        // Country borders in the sea only, as the tiles have them
        expect(sea.filter({ admin_level: 2, maritime: 1 }, 5)).toBe(true);
        expect(sea.filter({ admin_level: 2, maritime: 1, disputed: 1, adm0_l: "GRC" }, 7)).toBe(true);
        expect(sea.filter({ admin_level: 2, maritime: 0 }, 5)).toBe(false);
        expect(sea.filter({ admin_level: 2 }, 5)).toBe(false);
        expect(sea.filter({ admin_level: 4, maritime: 1 }, 5)).toBe(false);

        // Each border is drawn by one rule
        expect(rule(rules, "border-country").filter({ admin_level: 2, maritime: 1 }, 5)).toBe(false);

        expect(
            ids(satelliteLines({ maritimeBorders: true, borders: false, regionBorders: false, roads: false }))
        ).toEqual(["border-maritime"]);
    });

    test("borders are taken by the administrative level, without the ones in the sea", () => {
        const rules = satelliteLines();
        const country = rule(rules, "border-country").filter,
            region = rule(rules, "border-region").filter;

        expect(country({ admin_level: 2, maritime: 0 }, 5)).toBe(true);
        expect(country({ admin_level: 2, maritime: 1 }, 5)).toBe(false);
        expect(country({ admin_level: 4 }, 5)).toBe(false);
        expect(region({ admin_level: 4 }, 5)).toBe(true);
        expect(region({ admin_level: 2 }, 5)).toBe(false);
        expect(region({ admin_level: 6 }, 5)).toBe(false);
    });

    test("borders in the sea have a color of their own and follow the scale", () => {
        const a = satelliteLines({ maritimeBorders: true }),
            b = satelliteLines({ maritimeBorders: true, scale: 2, borderColor: "#00ff00", maritimeColor: "#123456" });

        expect(rule(a, "border-maritime").color).not.toBe(rule(a, "border-country").color);
        expect(rule(b, "border-maritime").color).toBe("#123456");
        expect(widthAt(rule(b, "border-maritime"), 6)).toBeCloseTo(2 * widthAt(rule(a, "border-maritime"), 6), 9);
    });

    test("region borders are dashed, country borders are solid", () => {
        const rules = satelliteLines();
        expect(rule(rules, "border-region").dash).toEqual([3, 2.5]);
        expect(rule(rules, "border-country").dash).toBeUndefined();
    });

    test("lines get wider with the zoom, more important roads are wider", () => {
        const rules = satelliteLines({ maritimeBorders: true });

        for (const r of rules) {
            let prev = 0;
            for (let z = 0; z <= 18; z += 0.5) {
                const w = widthAt(r, z);
                expect(w).toBeGreaterThanOrEqual(prev);
                expect(w).toBeGreaterThan(0);
                expect(w).toBeLessThanOrEqual(24);
                prev = w;
            }
        }

        for (const z of [12, 14, 16]) {
            expect(widthAt(rule(rules, "road-major"), z)).toBeGreaterThan(widthAt(rule(rules, "road-primary"), z));
            expect(widthAt(rule(rules, "road-primary"), z)).toBeGreaterThan(widthAt(rule(rules, "road-middle"), z));
            expect(widthAt(rule(rules, "road-middle"), z)).toBeGreaterThan(widthAt(rule(rules, "road-minor"), z));
        }
    });

    test("less important roads come in later", () => {
        const rules = satelliteLines();
        expect(rule(rules, "road-major").minZoom).toBeLessThan(rule(rules, "road-primary").minZoom);
        expect(rule(rules, "road-primary").minZoom).toBeLessThan(rule(rules, "road-middle").minZoom);
        expect(rule(rules, "road-middle").minZoom).toBeLessThan(rule(rules, "road-minor").minZoom);
        expect(rule(rules, "border-country").minZoom).toBeUndefined();
    });

    test("scale, colors and the roads opacity are applied", () => {
        const a = satelliteLines(),
            b = satelliteLines({ scale: 2, roadColor: "#ffee00", borderColor: "#00ff00", roadOpacity: 0.5 });

        expect(widthAt(rule(b, "road-major"), 12)).toBeCloseTo(2 * widthAt(rule(a, "road-major"), 12), 9);
        expect(widthAt(rule(b, "border-country"), 6)).toBeCloseTo(2 * widthAt(rule(a, "border-country"), 6), 9);
        expect(rule(b, "road-minor").color).toBe("#ffee00");
        expect(rule(b, "border-region").color).toBe("#00ff00");
        expect(rule(b, "road-primary").opacity).toBeCloseTo(0.5 * rule(a, "road-primary").opacity, 9);
        expect(evaluateZoomValue(rule(b, "road-major").opacity, {}, 12, 1)).toBeCloseTo(
            0.5 * evaluateZoomValue(rule(a, "road-major").opacity, {}, 12, 1),
            9
        );
    });
});

describe("the default style of satelliteLines", () => {
    test("is the soft one: wide light country borders, no region borders, see-through roads", () => {
        const rules = presetLines();
        expect(ids(rules)).toEqual(ids(presetLines({ style: SATELLITE_SOFT_STYLE })));
        expect(ids(rules)).toEqual(["road-minor", "road-middle", "road-primary", "road-major", "border-country"]);
        expect(rule(rules, "border-country")).toMatchObject({ color: "rgba(255,196,148,0.5)", minZoom: 2 });
        expect(widthAt(rule(rules, "border-country"), 12)).toBe(8);
        expect(rule(rules, "road-major").color).toBe("rgba(184,195,210,0.6)");
    });

    test("its colors are the ones of the options", () => {
        const rules = presetLines({ borderColor: "#ff0000", roadColor: "#00ff00", maritimeBorders: true });
        expect(rule(rules, "border-country").color).toBe("#ff0000");
        expect(rules.filter((r) => r.id.startsWith("road-")).map((r) => r.color)).toEqual([
            "#00ff00",
            "#00ff00",
            "#00ff00",
            "#00ff00"
        ]);
        expect(rule(rules, "border-maritime").color).toBe("#7fd0ff");
    });
});
