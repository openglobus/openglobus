import { evaluateZoomValue } from "../src/labels/styleValue";
import { OPENFREEMAP_TILEJSON, satelliteLabels } from "../src/presets/satelliteLabels";

const ids = (rules) => rules.map((r) => r.id);
const rule = (rules, id) => rules.find((r) => r.id === id);
const style = (r, properties) => (typeof r.label === "function" ? r.label(properties, 0) : r.label);
const sizeAt = (r, properties, zoom) => evaluateZoomValue(style(r, properties).size, properties, zoom, 0);
const priority = (r, properties) => (typeof r.priority === "function" ? r.priority(properties, 0) : r.priority);

describe("satelliteLabels", () => {
    test("makes a rule for every kind of places", () => {
        expect(ids(satelliteLabels())).toEqual(["continent", "country", "state", "city", "town", "village", "water"]);
        expect(OPENFREEMAP_TILEJSON).toMatch(/^https:/);
    });

    test("leaves out the kinds that are off", () => {
        expect(ids(satelliteLabels({ regions: false, villages: false, water: false }))).toEqual([
            "continent",
            "country",
            "city",
            "town"
        ]);
        expect(
            satelliteLabels({
                continents: false,
                countries: false,
                regions: false,
                cities: false,
                towns: false,
                villages: false,
                water: false
            })
        ).toEqual([]);
    });

    test("rules read the OpenMapTiles layers", () => {
        const rules = satelliteLabels();
        expect(rules.filter((r) => r.layer === "place").length).toBe(6);
        expect(rule(rules, "water").layer).toBe("water_name");
    });

    test("filters the features by class", () => {
        const rules = satelliteLabels();
        expect(rule(rules, "country").filter({ class: "country" }, 0)).toBe(true);
        expect(rule(rules, "country").filter({ class: "city" }, 0)).toBe(false);
        expect(rule(rules, "city").filter({ class: "city" }, 0)).toBe(true);
        expect(rule(rules, "town").filter({ class: "town" }, 0)).toBe(true);
        expect(rule(rules, "village").filter({ class: "hamlet" }, 0)).toBe(true);
        expect(rule(rules, "village").filter({ class: "town" }, 0)).toBe(false);
    });

    test("takes the seven continents only", () => {
        const filter = rule(satelliteLabels(), "continent").filter;
        expect(filter({ class: "continent", name_en: "Europe" }, 0)).toBe(true);
        expect(filter({ class: "continent", name_en: "Oceania" }, 0)).toBe(true);
        expect(filter({ class: "continent", name_en: "Afro-Eurasia" }, 0)).toBe(false);
        expect(filter({ class: "continent", name_en: "Americas" }, 0)).toBe(false);
        expect(filter({ class: "continent", name: "Australia" }, 0)).toBe(false);
        expect(filter({ class: "country", name_en: "Europe" }, 0)).toBe(false);
    });

    test("shows the most important regions by default", () => {
        let filter = rule(satelliteLabels(), "state").filter;
        expect(filter({ class: "state", rank: 1 }, 0)).toBe(true);
        expect(filter({ class: "province", rank: 2 }, 0)).toBe(true);
        expect(filter({ class: "state", rank: 3 }, 0)).toBe(false);
        expect(filter({ class: "state" }, 0)).toBe(false);

        filter = rule(satelliteLabels({ regionRank: 6 }), "state").filter;
        expect(filter({ class: "state", rank: 5 }, 0)).toBe(true);
        expect(filter({ class: "state" }, 0)).toBe(true);
    });

    test("names language", () => {
        const p = {
            name: "Wien",
            name_en: "Vienna",
            "name:latin": "Wien",
            "name:fr": "Vienne",
            name_de: "Wien!",
            "name:nonlatin": "Вена"
        };
        const text = (language) => rule(satelliteLabels({ language }), "city").text(p, 0);

        expect(text(undefined)).toBe("Vienna");
        expect(text("en")).toBe("Vienna");
        expect(text("latin")).toBe("Wien");
        expect(text("local")).toBe("Wien");
        expect(text("fr")).toBe("Vienne");
        // name_de of the schema, then the name in Latin letters
        expect(text("de")).toBe("Wien!");
        expect(text("it")).toBe("Wien");
        expect(text((props) => props["name:nonlatin"])).toBe("Вена");

        // Falls back to what the feature has
        const english = rule(satelliteLabels(), "city").text;
        expect(english({ name: "Rīga", "name:latin": "Rīga" }, 0)).toBe("Rīga");
        expect(english({ name: "東京" }, 0)).toBe("東京");
    });

    test("text grows with the zoom and with the importance of the place", () => {
        const rules = satelliteLabels();

        for (const [id, properties] of [
            ["country", { rank: 1 }],
            ["country", { rank: 3 }],
            ["city", { rank: 1, capital: 2 }],
            ["city", { rank: 4 }],
            ["city", { rank: 9 }],
            ["town", { rank: 12 }],
            ["village", { class: "village" }],
            ["water", { class: "ocean" }],
            ["water", { class: "sea" }]
        ]) {
            const r = rule(rules, id);
            let prev = 0;
            for (let z = 0; z <= 16; z += 0.5) {
                const size = sizeAt(r, properties, z);
                expect(size).toBeGreaterThanOrEqual(prev);
                expect(size).toBeGreaterThanOrEqual(8);
                expect(size).toBeLessThanOrEqual(26);
                prev = size;
            }
        }

        const country = rule(rules, "country"),
            city = rule(rules, "city"),
            town = rule(rules, "town");

        expect(sizeAt(country, { rank: 1 }, 5)).toBeGreaterThan(sizeAt(country, { rank: 3 }, 5));
        expect(sizeAt(city, { rank: 2 }, 7)).toBeGreaterThan(sizeAt(city, { rank: 5 }, 7));
        expect(sizeAt(city, { rank: 5 }, 7)).toBeGreaterThan(sizeAt(city, { rank: 9 }, 7));
        expect(sizeAt(city, { rank: 9 }, 7)).toBeGreaterThan(sizeAt(town, { rank: 12 }, 7));
        // A capital is drawn as the biggest cities
        expect(sizeAt(city, { rank: 6, capital: 2 }, 7)).toBe(sizeAt(city, { rank: 1 }, 7));
    });

    test("scale multiplies the sizes", () => {
        const a = rule(satelliteLabels(), "country"),
            b = rule(satelliteLabels({ scale: 2 }), "country");
        expect(sizeAt(b, { rank: 1 }, 5)).toBeCloseTo(2 * sizeAt(a, { rank: 1 }, 5), 9);
    });

    test("more important places win the collisions", () => {
        const rules = satelliteLabels();
        const p = (id, properties) => priority(rule(rules, id), properties);

        expect(p("continent", {})).toBeGreaterThan(p("country", { rank: 1 }));
        expect(p("country", { rank: 6 })).toBeGreaterThan(p("city", { rank: 1, capital: 2 }));
        expect(p("city", { rank: 10 })).toBeGreaterThan(p("state", { rank: 1 }));
        expect(p("state", { rank: 6 })).toBeGreaterThan(p("town", { rank: 1 }));
        expect(p("town", { rank: 20 })).toBeGreaterThan(p("village", { class: "village", rank: 1 }));

        expect(p("country", { rank: 1 })).toBeGreaterThan(p("country", { rank: 2 }));
        expect(p("city", { rank: 3 })).toBeGreaterThan(p("city", { rank: 4 }));
        // A capital goes before the cities of its rank
        expect(p("city", { rank: 3, capital: 2 })).toBeGreaterThan(p("city", { rank: 3 }));
        expect(p("water", { class: "ocean" })).toBeGreaterThan(p("water", { class: "sea" }));
    });

    test("continents and regions are uppercase and fade with the zoom", () => {
        const rules = satelliteLabels();
        const continent = style(rule(rules, "continent"), {});

        expect(continent.textTransform).toBe("uppercase");
        expect(continent.letterSpacing).toBeGreaterThan(0);
        expect(evaluateZoomValue(continent.opacity, {}, 0, 1)).toBeGreaterThan(0.5);
        expect(evaluateZoomValue(continent.opacity, {}, 3, 1)).toBe(0);
        expect(rule(rules, "continent").maxZoom).toBe(3);

        // A region of the first rank comes in before a region of the second one
        const state = rule(rules, "state");
        const first = style(state, { rank: 1 }),
            second = style(state, { rank: 2 });
        expect(first.textTransform).toBe("uppercase");
        expect(evaluateZoomValue(first.opacity, {}, 4.5, 1)).toBeGreaterThan(0);
        expect(evaluateZoomValue(second.opacity, {}, 4.5, 1)).toBe(0);
        expect(evaluateZoomValue(second.opacity, {}, 6, 1)).toBeGreaterThan(0);
    });

    test("cities and towns have dots with the name beside, until the dots option is off", () => {
        let rules = satelliteLabels();
        const city = style(rule(rules, "city"), { rank: 3 });

        expect(city.dot.radius).toBeGreaterThan(0);
        expect(city.dot.maxZoom).toBe(8);
        expect(city.anchor).toEqual(["left", "right", "bottom", "top"]);
        expect(style(rule(rules, "city"), { rank: 3, capital: 2 }).dot.radius).toBeGreaterThan(city.dot.radius);
        expect(style(rule(rules, "town"), { rank: 12 }).dot).toBeTruthy();
        expect(style(rule(rules, "country"), { rank: 1 }).dot).toBeUndefined();

        rules = satelliteLabels({ dots: false });
        expect(style(rule(rules, "city"), { rank: 3 }).dot).toBeUndefined();
        expect(style(rule(rules, "city"), { rank: 3 }).anchor).toBeUndefined();
    });

    test("water names are italic, in the water color", () => {
        const water = rule(satelliteLabels({ waterColor: "#123456" }), "water");
        const sea = style(water, { class: "sea" });
        expect(sea.italic).toBe(true);
        expect(sea.color).toBe("#123456");
        expect(style(water, { class: "ocean" }).letterSpacing).toBeGreaterThan(sea.letterSpacing);
    });

    test("colors and the face are applied to the names", () => {
        const rules = satelliteLabels({ textColor: "#ffeeaa", haloColor: "#001122", face: "Karla-Bold" });
        const country = style(rule(rules, "country"), { rank: 1 });
        expect(country.color).toBe("#ffeeaa");
        expect(country.haloColor).toBe("#001122");
        expect(country.face).toBe("Karla-Bold");
        expect(style(rule(rules, "city"), { rank: 1 }).color).toBe("#ffeeaa");
    });

    test("features of a kind share a style object, the layer parses it once", () => {
        const rules = satelliteLabels();
        const city = rule(rules, "city");
        expect(style(city, { rank: 3 })).toBe(style(city, { rank: 4 }));
        expect(style(city, { rank: 3 })).not.toBe(style(city, { rank: 9 }));
        expect(style(rule(rules, "country"), { rank: 1 })).toBe(style(rule(rules, "country"), { rank: 1 }));
    });
});
