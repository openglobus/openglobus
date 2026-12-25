import { evaluateZoomValue } from "../src/labels/styleValue";
import { presetLines } from "../src/presets/presetLines";

const ids = (rules) => rules.map((r) => r.id);
const rule = (rules, id) => rules.find((r) => r.id === id);
const widthAt = (r, zoom) => evaluateZoomValue(r.width, {}, zoom, 1);
const rules = (all, prefix) => all.filter((r) => r.id.startsWith(prefix));

describe("presetLines", () => {
    test("draws streams and rivers under roads and roads under borders, minor roads first", () => {
        expect(ids(presetLines())).toEqual([
            "stream",
            "river",
            "road-minor",
            "road-middle",
            "road-primary",
            "road-major",
            "border-region",
            "border-country"
        ]);
    });

    test("leaves out what is off", () => {
        const noBorders = { borders: false, regionBorders: false };

        expect(ids(presetLines({ roads: false }))).toEqual(["stream", "river", "border-region", "border-country"]);
        expect(ids(presetLines({ minorRoads: false, rivers: false, regionBorders: false }))).toEqual([
            "road-primary",
            "road-major",
            "border-country"
        ]);
        // Region borders are drawn without the country borders too
        expect(ids(presetLines({ roads: false, rivers: false, borders: false }))).toEqual(["border-region"]);
        expect(ids(presetLines({ ...noBorders, roads: false }))).toEqual(["stream", "river"]);
        expect(ids(presetLines({ ...noBorders, roads: false, streams: false }))).toEqual(["river"]);
        // Streams are drawn when the rivers are, as the minor roads with the roads
        expect(ids(presetLines({ ...noBorders, roads: false, rivers: false, streams: true }))).toEqual([]);
        expect(ids(presetLines({ ...noBorders, roads: false, rivers: false }))).toEqual([]);
    });

    test("rules read the OpenMapTiles layers", () => {
        const rules = presetLines();
        expect(rules.filter((r) => r.layer === "transportation").length).toBe(4);
        expect(rules.filter((r) => r.layer === "boundary").length).toBe(2);
        expect(rules.filter((r) => r.layer === "waterway").length).toBe(2);
    });

    test("rivers and canals are thin blue lines from the zoom 5, without the ones under the ground", () => {
        const river = rule(presetLines(), "river");

        expect(river.filter({ class: "river" }, 6)).toBe(true);
        expect(river.filter({ class: "canal", brunnel: "bridge" }, 12)).toBe(true);
        expect(river.filter({ class: "river", brunnel: "tunnel" }, 12)).toBe(false);
        // Streams have a rule of their own
        expect(river.filter({ class: "stream" }, 14)).toBe(false);
        expect(river.filter({ class: "ditch" }, 14)).toBe(false);

        expect(river).toMatchObject({ color: "#5cbeff", opacity: 0.8, minZoom: 5 });
        expect(river.dash).toBeUndefined();
        expect([5, 9, 12, 16].map((z) => widthAt(river, z))).toEqual([0.75, 1.25, 2, 4]);

        // Thinner than the main roads over it
        const rules = presetLines();
        for (const z of [8, 12, 16]) {
            expect(widthAt(river, z)).toBeLessThan(widthAt(rule(rules, "road-major"), z));
        }

        const other = rule(presetLines({ riverColor: "#123456", scale: 2 }), "river");
        expect(other.color).toBe("#123456");
        expect(widthAt(other, 12)).toBe(4);
    });

    test("streams come on close zooms, thinner and fainter than the rivers, in their color", () => {
        const rules = presetLines();
        const stream = rule(rules, "stream"),
            river = rule(rules, "river");

        expect(stream.layer).toBe("waterway");
        expect(stream.filter({ class: "stream" }, 13)).toBe(true);
        expect(stream.filter({ class: "stream", intermittent: 1 }, 13)).toBe(true);
        expect(stream.filter({ class: "stream", brunnel: "tunnel" }, 13)).toBe(false);
        // A feature is drawn by one rule; ditches and drains would cover flat land
        expect(stream.filter({ class: "river" }, 13)).toBe(false);
        expect(stream.filter({ class: "ditch" }, 13)).toBe(false);
        expect(stream.filter({ class: "drain" }, 13)).toBe(false);

        // The tiles have streams from the zoom 13, which is drawn from the zoom 12
        expect(stream).toMatchObject({ color: "#5cbeff", opacity: 0.65, minZoom: 12 });
        expect([12, 14, 16].map((z) => widthAt(stream, z))).toEqual([0.75, 1.25, 2]);
        expect(stream.opacity).toBeLessThan(river.opacity);
        for (const z of [12, 14, 16, 18]) {
            expect(widthAt(stream, z)).toBeLessThan(widthAt(river, z));
        }

        expect(rule(presetLines({ riverColor: "#123456" }), "stream").color).toBe("#123456");
    });

    test("roads are taken by class, without the ones in tunnels", () => {
        const rules = presetLines();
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
        expect(ids(presetLines()).includes("border-maritime")).toBe(false);

        const rules = presetLines({ maritimeBorders: true });
        expect(ids(rules)).toEqual([
            "stream",
            "river",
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
            ids(
                presetLines({
                    maritimeBorders: true,
                    borders: false,
                    regionBorders: false,
                    roads: false,
                    rivers: false
                })
            )
        ).toEqual(["border-maritime"]);
    });

    test("borders are taken by the administrative level, without the ones in the sea", () => {
        const rules = presetLines();
        const country = rule(rules, "border-country").filter,
            region = rule(rules, "border-region").filter;

        expect(country({ admin_level: 2, maritime: 0 }, 5)).toBe(true);
        expect(country({ admin_level: 2, maritime: 1 }, 5)).toBe(false);
        expect(country({ admin_level: 4 }, 5)).toBe(false);

        // States and provinces, not the districts and the towns under them
        expect(region({ admin_level: 4 }, 5)).toBe(true);
        expect(region({ admin_level: 4, maritime: 0 }, 5)).toBe(true);
        expect(region({ admin_level: 4, maritime: 1 }, 5)).toBe(false);
        expect(region({ admin_level: 2 }, 5)).toBe(false);
        expect(region({ admin_level: 6 }, 10)).toBe(false);

        // Each border is drawn by one rule
        expect(rules.filter((r) => r.filter({ admin_level: 4 }, 8)).map((r) => r.id)).toEqual(["border-region"]);
    });

    test("region borders are thin, dashed and light, with a color of their own", () => {
        const rules = presetLines();
        const region = rule(rules, "border-region");

        expect(region).toMatchObject({ layer: "boundary", color: "#ffc494", opacity: 0.9, minZoom: 3, dash: [5, 3] });
        expect([3, 7, 12].map((z) => widthAt(region, z))).toEqual([0.75, 1.25, 2]);
        for (const z of [4, 8, 12]) {
            expect(widthAt(region, z)).toBeLessThan(widthAt(rule(rules, "border-country"), z));
        }

        const other = presetLines({ regionBorderColor: "#123456", borderColor: "#00ff00", scale: 2 });
        expect(rule(other, "border-region").color).toBe("#123456");
        expect(rule(other, "border-country").color).toBe("#00ff00");
        expect(widthAt(rule(other, "border-region"), 7)).toBe(2.5);
        // The country borders color isn't the one of the regions
        expect(rule(presetLines({ borderColor: "#00ff00" }), "border-region").color).toBe("#ffc494");
    });

    test("borders in the sea have a color of their own and follow the scale", () => {
        const a = presetLines({ maritimeBorders: true }),
            b = presetLines({ maritimeBorders: true, scale: 2, borderColor: "#00ff00", maritimeColor: "#123456" });

        expect(rule(a, "border-maritime").color).not.toBe(rule(a, "border-country").color);
        expect(rule(b, "border-maritime").color).toBe("#123456");
        expect(widthAt(rule(b, "border-maritime"), 6)).toBeCloseTo(2 * widthAt(rule(a, "border-maritime"), 6), 9);
    });

    test("country borders are solid, wide and light, roads see-through", () => {
        const rules = presetLines();
        const country = rule(rules, "border-country");
        expect(country).toMatchObject({ color: "rgba(255,196,148,0.5)", minZoom: 2 });
        expect(country.dash).toBeUndefined();
        expect([4, 8, 12].map((z) => widthAt(country, z))).toEqual([2.75, 3, 8]);
        expect(rule(rules, "road-major").color).toBe("rgba(184,195,210,0.6)");
    });

    test("lines get wider with the zoom, more important roads are wider", () => {
        const rules = presetLines({ maritimeBorders: true });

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
        const rules = presetLines();
        expect(rule(rules, "road-major").minZoom).toBeLessThan(rule(rules, "road-primary").minZoom);
        expect(rule(rules, "road-primary").minZoom).toBeLessThan(rule(rules, "road-middle").minZoom);
        expect(rule(rules, "road-middle").minZoom).toBeLessThan(rule(rules, "road-minor").minZoom);
        expect(rule(rules, "border-country").minZoom).toBe(2);
    });

    test("scale, colors and the roads opacity are applied", () => {
        const a = presetLines(),
            b = presetLines({ scale: 2, roadColor: "#ffee00", borderColor: "#00ff00", roadOpacity: 0.5 });

        expect(widthAt(rule(b, "road-major"), 12)).toBeCloseTo(2 * widthAt(rule(a, "road-major"), 12), 9);
        expect(widthAt(rule(b, "border-country"), 6)).toBeCloseTo(2 * widthAt(rule(a, "border-country"), 6), 9);
        expect(rule(b, "road-minor").color).toBe("#ffee00");
        expect(rule(b, "border-country").color).toBe("#00ff00");
        expect(rules(b, "road-").map((r) => r.color)).toEqual(["#ffee00", "#ffee00", "#ffee00", "#ffee00"]);
        expect(rule(b, "road-primary").opacity).toBeCloseTo(0.5 * rule(a, "road-primary").opacity, 9);
        expect(evaluateZoomValue(rule(b, "road-major").opacity, {}, 12, 1)).toBeCloseTo(
            0.5 * evaluateZoomValue(rule(a, "road-major").opacity, {}, 12, 1),
            9
        );
    });
});

describe("presetLines of another style", () => {
    const style = {
        version: 1,
        variables: { roadColor: "#111111" },
        kinds: { roads: true },
        lines: [{ id: "road", kind: "roads", layer: "transportation", color: "@roadColor", width: 2 }]
    };

    test("the rules are of the style, the options set its kinds and variables", () => {
        expect(presetLines({ style }).map((r) => [r.id, r.color, r.width])).toEqual([["road", "#111111", 2]]);
        expect(presetLines({ style, roadColor: "#222222", scale: 2 })[0]).toMatchObject({ color: "#222222", width: 4 });
        expect(presetLines({ style, roads: false })).toEqual([]);
    });
});
