import { evaluateZoomValue } from "../src/labels/styleValue";
import { OPENFREEMAP_TILEJSON } from "../src/presets/openFreeMap";
import { presetLabels } from "../src/presets/presetLabels";

const ids = (rules) => rules.map((r) => r.id);
const rule = (rules, id) => rules.find((r) => r.id === id);
const style = (r, properties) => (typeof r.label === "function" ? r.label(properties, 0) : r.label);
const sizeAt = (r, properties, zoom) => evaluateZoomValue(style(r, properties).size, properties, zoom, 0);
const priority = (r, properties) => (typeof r.priority === "function" ? r.priority(properties, 0) : r.priority);

const STREETS = [
    "street-major",
    "street-primary",
    "street-tertiary",
    "street-minor",
    "street-service",
    "street-pedestrian",
    "street-path"
];

describe("presetLabels", () => {
    test("makes a rule for every kind of places", () => {
        expect(ids(presetLabels({ streets: false, houseNumbers: false }))).toEqual([
            "continent",
            "country",
            "state",
            "city",
            "town",
            "village",
            "water"
        ]);
        // And the street names and the house numbers
        expect(ids(presetLabels()).slice(7)).toEqual([...STREETS, "housenumber"]);
        expect(OPENFREEMAP_TILEJSON).toMatch(/^https:/);
    });

    test("leaves out the kinds that are off", () => {
        expect(
            ids(presetLabels({ regions: false, villages: false, water: false, streets: false, houseNumbers: false }))
        ).toEqual(["continent", "country", "city", "town"]);
        expect(
            presetLabels({
                continents: false,
                countries: false,
                regions: false,
                cities: false,
                towns: false,
                villages: false,
                water: false,
                streets: false,
                houseNumbers: false
            })
        ).toEqual([]);
    });

    test("rules read the OpenMapTiles layers", () => {
        const rules = presetLabels();
        expect(rules.filter((r) => r.layer === "place").length).toBe(6);
        expect(rule(rules, "water").layer).toBe("water_name");
    });

    test("filters the features by class", () => {
        const rules = presetLabels();
        expect(rule(rules, "country").filter({ class: "country" }, 0)).toBe(true);
        expect(rule(rules, "country").filter({ class: "city" }, 0)).toBe(false);
        expect(rule(rules, "city").filter({ class: "city" }, 0)).toBe(true);
        expect(rule(rules, "town").filter({ class: "town" }, 0)).toBe(true);
        expect(rule(rules, "village").filter({ class: "hamlet" }, 0)).toBe(true);
        expect(rule(rules, "village").filter({ class: "town" }, 0)).toBe(false);
    });

    test("takes the seven continents only", () => {
        const filter = rule(presetLabels(), "continent").filter;
        expect(filter({ class: "continent", name_en: "Europe" }, 0)).toBe(true);
        expect(filter({ class: "continent", name_en: "Oceania" }, 0)).toBe(true);
        expect(filter({ class: "continent", name_en: "Afro-Eurasia" }, 0)).toBe(false);
        expect(filter({ class: "continent", name_en: "Americas" }, 0)).toBe(false);
        expect(filter({ class: "continent", name: "Australia" }, 0)).toBe(false);
        expect(filter({ class: "country", name_en: "Europe" }, 0)).toBe(false);
    });

    test("shows the most important regions by default", () => {
        let filter = rule(presetLabels(), "state").filter;
        expect(filter({ class: "state", rank: 1 }, 0)).toBe(true);
        expect(filter({ class: "province", rank: 2 }, 0)).toBe(true);
        expect(filter({ class: "state", rank: 3 }, 0)).toBe(false);
        expect(filter({ class: "state" }, 0)).toBe(false);

        filter = rule(presetLabels({ regionRank: 6 }), "state").filter;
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
        const text = (language) => rule(presetLabels({ language }), "city").text(p, 0);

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
        const english = rule(presetLabels(), "city").text;
        expect(english({ name: "Rīga", "name:latin": "Rīga" }, 0)).toBe("Rīga");
        expect(english({ name: "東京" }, 0)).toBe("東京");
    });

    test("text grows with the zoom and with the importance of the place", () => {
        const rules = presetLabels();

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
                // The biggest names are of the capitals on the closest zooms
                expect(size).toBeLessThanOrEqual(27);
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
        const a = rule(presetLabels(), "country"),
            b = rule(presetLabels({ scale: 2 }), "country");
        expect(sizeAt(b, { rank: 1 }, 5)).toBeCloseTo(2 * sizeAt(a, { rank: 1 }, 5), 9);
    });

    test("more important places win the collisions", () => {
        const rules = presetLabels();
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
        const rules = presetLabels();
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

    test("cities and towns have dots under their names, until the dots option is off", () => {
        let rules = presetLabels();
        const city = style(rule(rules, "city"), { rank: 3 });

        expect(city.dot.radius).toBeGreaterThan(0);
        expect(city.dot.maxZoom).toBe(8);
        // The bottom of the name is at the dot
        expect(city.anchor).toBe("bottom");
        expect(style(rule(rules, "city"), { rank: 3, capital: 2 }).dot.radius).toBeGreaterThan(city.dot.radius);
        expect(style(rule(rules, "town"), { rank: 12 }).dot).toBeTruthy();
        expect(style(rule(rules, "country"), { rank: 1 }).dot).toBeUndefined();

        rules = presetLabels({ dots: false });
        expect(style(rule(rules, "city"), { rank: 3 }).dot).toBeUndefined();
        expect(style(rule(rules, "city"), { rank: 3 }).anchor).toBeUndefined();
    });

    test("water names are italic, in the water color", () => {
        const water = rule(presetLabels({ waterColor: "#123456" }), "water");
        const sea = style(water, { class: "sea" });
        expect(sea.italic).toBe(true);
        expect(sea.color).toBe("#123456");
        expect(style(water, { class: "ocean" }).letterSpacing).toBeGreaterThan(sea.letterSpacing);
    });

    test("colors and the face are applied to the names", () => {
        const rules = presetLabels({ textColor: "#ffeeaa", haloColor: "#001122", face: "Karla-Bold" });
        const country = style(rule(rules, "country"), { rank: 1 });
        expect(country.color).toBe("#ffeeaa");
        expect(country.haloColor).toBe("#001122");
        expect(country.face).toBe("Karla-Bold");
        expect(style(rule(rules, "city"), { rank: 1 }).color).toBe("#ffeeaa");
    });

    test("features of a kind share a style object, the layer parses it once", () => {
        const rules = presetLabels();
        const city = rule(rules, "city");
        expect(style(city, { rank: 3 })).toBe(style(city, { rank: 4 }));
        expect(style(city, { rank: 3 })).not.toBe(style(city, { rank: 9 }));
        expect(style(rule(rules, "country"), { rank: 1 })).toBe(style(rule(rules, "country"), { rank: 1 }));
    });

    test("city and country names are in the regular weight, the size tells them apart", () => {
        const rules = presetLabels();
        const country = rule(rules, "country"),
            city = rule(rules, "city"),
            town = rule(rules, "town");

        for (const properties of [{ rank: 1 }, { rank: 2 }, { rank: 5 }]) {
            expect(style(country, properties).weight).toBe(undefined);
        }

        for (const properties of [{ rank: 1 }, { rank: 4 }, { rank: 6 }, { rank: 9 }, { rank: 8, capital: 2 }]) {
            expect(style(city, properties).weight).toBe(undefined);
        }

        expect(style(town, { rank: 12 }).weight).toBe(undefined);

        // A big country, a capital, a city and a town at the same zoom
        expect(sizeAt(country, { rank: 1 }, 5)).toBe(18);
        expect(sizeAt(city, { rank: 1 }, 6)).toBe(13.5);
        expect(sizeAt(country, { rank: 1 }, 7)).toBeGreaterThan(sizeAt(city, { rank: 1 }, 7) * 1.3);
        expect(sizeAt(city, { rank: 1 }, 7)).toBeGreaterThan(sizeAt(city, { rank: 9 }, 7) * 1.3);
        expect(sizeAt(city, { rank: 9 }, 7)).toBeGreaterThan(sizeAt(town, { rank: 12 }, 7));
    });

    test("street names go along the streets and come by the road class, as in the Mapbox styles", () => {
        const rules = presetLabels().filter((r) => r.placement === "line");

        expect(ids(rules)).toEqual(STREETS);
        expect(rules.every((r) => r.layer === "transportation_name")).toBe(true);
        expect(rules.map((r) => r.minZoom)).toEqual([10, 12, 13, 13, 15, 12, 15]);
        expect(rules.every((r) => r.maxAngle === 30)).toBe(true);

        const takes = (id, properties) => !!rule(rules, id).filter(properties, 14);

        expect(takes("street-major", { class: "motorway" })).toBe(true);
        expect(takes("street-major", { class: "primary" })).toBe(false);
        expect(takes("street-primary", { class: "secondary" })).toBe(true);
        expect(takes("street-minor", { class: "minor" })).toBe(true);
        expect(takes("street-service", { class: "track" })).toBe(true);
        // A street for walking is a path of the pedestrian subclass
        expect(takes("street-pedestrian", { class: "path", subclass: "pedestrian" })).toBe(true);
        expect(takes("street-pedestrian", { class: "path", subclass: "footway" })).toBe(false);
        expect(takes("street-path", { class: "path", subclass: "footway" })).toBe(true);
        expect(takes("street-path", { class: "path", subclass: "pedestrian" })).toBe(false);
        // No names of the ferries and of what is being built
        expect(rules.some((r) => r.filter({ class: "ferry" }, 14))).toBe(false);
        expect(rules.some((r) => r.filter({ class: "minor_construction" }, 14))).toBe(false);
    });

    test("street names are in capitals, bigger for bigger roads, and below the places", () => {
        const rules = presetLabels({ scale: 2, language: "local" });
        const major = rule(rules, "street-major"),
            minor = rule(rules, "street-minor"),
            path = rule(rules, "street-path");

        expect(style(major, {}).textTransform).toBe("uppercase");
        expect(style(major, {}).letterSpacing).toBe(0.15);
        expect(sizeAt(major, {}, 10)).toBe(18);
        expect(sizeAt(major, {}, 18)).toBe(32);
        expect(sizeAt(minor, {}, 14)).toBe(22);
        expect(sizeAt(path, {}, 18)).toBe(26);

        expect(major.text({ name: "Brīvības iela", name_en: "Freedom Street" })).toBe("Brīvības iela");
        expect(rule(presetLabels(), "street-major").text({ name: "Brīvības iela" })).toBe("Brīvības iela");

        expect(priority(major, {})).toBeGreaterThan(priority(minor, {}));
        expect(priority(major, {})).toBeLessThan(priority(rule(rules, "village"), { class: "village", rank: 20 }));
    });

    test("a tilted camera has the street names of the near half of the view", () => {
        const distance = rule(presetLabels(), "street-minor").maxCenterDistance;

        expect(distance(0)).toBe(Infinity);
        expect(distance(39.9)).toBe(Infinity);
        // From a pitch on, as the steps of the style document
        expect(distance(40)).toBe(1);
        expect(distance(50)).toBe(1);
        expect(distance(57)).toBe(0);
        expect(distance(70)).toBe(-0.2);
    });

    test("house numbers come on the closest zooms, a few of them, below everything else", () => {
        const rules = presetLabels({ scale: 2 });
        const house = rule(rules, "housenumber");

        expect(house.layer).toBe("housenumber");
        expect(house.text).toBe("housenumber");
        expect(house.minZoom).toBe(17);
        expect(house.placement).toBe(undefined);

        // 13.75 px up to the zoom 18, 16.25 px from 20, with space around
        expect(sizeAt(house, {}, 17)).toBe(27.5);
        expect(sizeAt(house, {}, 20)).toBe(32.5);
        expect(style(house, {}).padding).toBe(20);

        expect(priority(house, {})).toBeLessThan(priority(rule(rules, "street-path"), {}));

        // A tilted camera has them close by only
        expect(house.maxCenterDistance(30)).toBe(Infinity);
        expect(house.maxCenterDistance(45)).toBe(0.4);
        expect(house.maxCenterDistance(57)).toBe(0);
        expect(house.maxCenterDistance(65)).toBe(-0.4);
    });
});

describe("the colors and the zooms of presetLabels", () => {
    test("blue water names, places on closer zooms", () => {
        const rules = presetLabels();
        expect(style(rule(rules, "water"), { class: "ocean" }).color).toBe("#5cbeff");
        expect(rules.map((r) => [r.id, r.minZoom]).filter(([id]) => /^(country|city|town|village)$/.test(id))).toEqual([
            ["country", 1.5],
            ["city", 4.5],
            ["town", 7.5],
            ["village", 11]
        ]);
    });

    test("the colors are the ones of the options", () => {
        const rules = presetLabels({ waterColor: "#123456", textColor: "#ffeeaa" });
        expect(style(rule(rules, "water"), { class: "lake" }).color).toBe("#123456");
        expect(style(rule(rules, "city"), { class: "city", rank: 3 }).color).toBe("#ffeeaa");
    });
});

describe("presetLabels of another style", () => {
    const style = {
        version: 1,
        variables: { textColor: "#111111" },
        kinds: { villages: true },
        labels: [{ id: "village", kind: "villages", layer: "place", label: { color: "@textColor", size: 12 } }]
    };

    test("the rules are of the style, the options set its kinds and variables", () => {
        const [village] = presetLabels({ style });
        expect(village.id).toBe("village");
        expect(village.label).toMatchObject({ color: "#111111", size: 12 });
        expect(presetLabels({ style, textColor: "#222222", scale: 2 })[0].label).toMatchObject({
            color: "#222222",
            size: 24
        });
        expect(presetLabels({ style, villages: false })).toEqual([]);
    });
});
