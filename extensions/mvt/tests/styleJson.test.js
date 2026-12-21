import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { satelliteLabels } from "../src/presets/satelliteLabels";
import { satelliteLines } from "../src/presets/satelliteLines";
import { MVT_STYLES, SATELLITE_SOFT_STYLE, SATELLITE_STYLE } from "../src/presets/satelliteStyle";
import { compileStyleFilter, getNameGetter, labelRulesFromStyle, lineRulesFromStyle } from "../src/presets/styleJson";

const label = (rule, p = {}) => (typeof rule.label === "function" ? rule.label(p, 10) : rule.label);
const priority = (rule, p) => (typeof rule.priority === "function" ? rule.priority(p, 10) : rule.priority);

describe("style filters", () => {
    test("a value, a list of values", () => {
        const f = compileStyleFilter({ class: "city", rank: [1, 2] });
        expect(f({ class: "city", rank: 1 })).toBe(true);
        expect(f({ class: "city", rank: 3 })).toBe(false);
        expect(f({ class: "town", rank: 1 })).toBe(false);
        expect(f({ rank: 1 })).toBe(false);
        // Not converted
        expect(compileStyleFilter({ capital: 2 })({ capital: "2" })).toBe(false);
    });

    test("not, of a value or a list; a feature without the property passes", () => {
        const f = compileStyleFilter({ brunnel: { not: "tunnel" }, class: { not: ["rail", "ferry"] } });
        expect(f({ class: "primary" })).toBe(true);
        expect(f({ class: "primary", brunnel: "bridge" })).toBe(true);
        expect(f({ class: "primary", brunnel: "tunnel" })).toBe(false);
        expect(f({ class: "ferry" })).toBe(false);
    });

    test("min and max of a number, with a default for a feature without it", () => {
        const f = compileStyleFilter({ rank: { min: 2, max: 4 } });
        expect([1, 2, 3, 4, 5].map((rank) => f({ rank }))).toEqual([false, true, true, true, false]);
        expect(f({})).toBe(false);
        expect(f({ rank: "3" })).toBe(false);

        const g = compileStyleFilter({ rank: { max: 2, default: 6 } });
        expect(g({})).toBe(false);
        expect(compileStyleFilter({ rank: { max: 6, default: 6 } })({})).toBe(true);
    });

    test("truthy", () => {
        const sea = compileStyleFilter({ maritime: { truthy: true } }),
            land = compileStyleFilter({ maritime: { truthy: false } });
        expect([1, true, 0, false, undefined].map((maritime) => sea({ maritime }))).toEqual([
            true,
            true,
            false,
            false,
            false
        ]);
        expect([1, true, 0, false].map((maritime) => land({ maritime }))).toEqual([false, false, true, true]);
        expect(land({})).toBe(true);
    });

    test("the first of the properties a feature has; any of the filters", () => {
        const f = compileStyleFilter({ "name_en|name": { not: "Eurasia" } });
        expect(f({ name_en: "Europe", name: "Eurasia" })).toBe(true);
        expect(f({ name_en: "", name: "Eurasia" })).toBe(false);
        expect(f({ name: "Eurasia" })).toBe(false);
        expect(f({})).toBe(true);

        const g = compileStyleFilter({ any: [{ class: "pedestrian" }, { class: "path", subclass: "pedestrian" }] });
        expect(g({ class: "pedestrian" })).toBe(true);
        expect(g({ class: "path", subclass: "pedestrian" })).toBe(true);
        expect(g({ class: "path" })).toBe(false);
    });

    test("takes variables", () => {
        const f = compileStyleFilter({ rank: { max: "@regionRank", default: 6 } }, { regionRank: 3 });
        expect(f({ rank: 3 })).toBe(true);
        expect(f({ rank: 4 })).toBe(false);
    });

    test("an unknown condition or variable is an error", () => {
        expect(() => compileStyleFilter({ rank: { below: 3 } })).toThrow(/unknown condition "below"/);
        expect(() => compileStyleFilter({ class: "@kind" })).toThrow(/unknown variable "kind"/);
        expect(() => compileStyleFilter({ any: { class: "city" } })).toThrow(/"any" is a list/);
    });
});

describe("labelRulesFromStyle", () => {
    const style = {
        version: 1,
        name: "test",
        variables: { textColor: "#ffffff", big: true, limit: 3 },
        kinds: { cities: true, towns: false },
        styles: {
            base: { color: "@textColor", haloWidth: 2, if: { big: { maxWidth: 9 } } },
            bold: { extends: "base", weight: "bold" }
        },
        labels: [
            {
                id: "city",
                kind: "cities",
                layer: "place",
                minZoom: 2,
                maxZoom: 15,
                filter: { class: "city", rank: { max: "@limit", default: 10 } },
                text: "$name",
                priority: {
                    base: 400,
                    by: [
                        { property: "rank", default: 10, factor: -4 },
                        { property: "capital", values: { 2: 6 }, default: 0 }
                    ]
                },
                label: {
                    variants: [
                        { when: { capital: 2 }, style: { extends: "bold", size: 20 } },
                        {
                            style: {
                                extends: "base",
                                size: {
                                    stops: [
                                        [2, 10],
                                        [10, 16]
                                    ]
                                },
                                if: { big: { italic: true } }
                            }
                        }
                    ]
                }
            },
            { id: "town", kind: "towns", layer: "place", text: "name" },
            {
                id: "street",
                kind: ["cities", "streets"],
                layer: "transportation_name",
                placement: "line",
                spacing: 300,
                maxAngle: 25,
                maxCenterDistance: {
                    pitch: [
                        [0, null],
                        [40, 1],
                        [60, -0.2]
                    ]
                },
                priority: 50,
                label: { size: 12 }
            },
            { id: "number", layer: "housenumber", text: "housenumber", maxCenterDistance: 2, label: { size: 11 } }
        ]
    };

    test("makes the rules of the kinds that are on", () => {
        expect(labelRulesFromStyle(style).map((r) => r.id)).toEqual(["city", "street", "number"]);
        expect(labelRulesFromStyle(style, { kinds: { towns: true, streets: false } }).map((r) => r.id)).toEqual([
            "city",
            "town",
            "number"
        ]);
        // A kind that isn't set is the default of the style
        expect(labelRulesFromStyle(style, { kinds: { towns: undefined } }).map((r) => r.id)).not.toContain("town");
    });

    test("the rule values, filter, text and priority", () => {
        const [city, street, number] = labelRulesFromStyle(style);

        expect(city).toMatchObject({ id: "city", layer: "place", minZoom: 2, maxZoom: 15 });
        expect("placement" in city).toBe(false);
        expect(street).toMatchObject({ placement: "line", spacing: 300, maxAngle: 25, priority: 50 });

        expect(city.filter({ class: "city", rank: 3 })).toBe(true);
        expect(city.filter({ class: "city" })).toBe(false);

        expect(city.text({ name: "Rīga", name_en: "Riga" })).toBe("Riga");
        expect(labelRulesFromStyle(style, { language: "local" })[0].text({ name: "Rīga", name_en: "Riga" })).toBe(
            "Rīga"
        );
        expect(number.text).toBe("housenumber");

        expect(priority(city, { rank: 2 })).toBe(392);
        expect(priority(city, { rank: 2, capital: 2 })).toBe(398);
        expect(priority(city, {})).toBe(360);
        expect(number.priority).toBe(0);
    });

    test("label styles: extends, if, variables and variants, one object for a variant", () => {
        const city = labelRulesFromStyle(style)[0];

        const capital = label(city, { capital: 2 }),
            other = label(city, { rank: 1 });

        expect(capital).toEqual({ color: "#ffffff", haloWidth: 2, weight: "bold", size: 20, maxWidth: 9 });
        expect(other).toEqual({
            color: "#ffffff",
            haloWidth: 2,
            size: {
                stops: [
                    [2, 10],
                    [10, 16]
                ]
            },
            maxWidth: 9,
            italic: true
        });

        expect(label(city, { rank: 2 })).toBe(other);
        expect(label(city, { capital: 2, rank: 9 })).toBe(capital);

        // The variable is off
        const small = label(labelRulesFromStyle(style, { variables: { big: false } })[0], { rank: 1 });
        expect(small.maxWidth).toBeUndefined();
        expect(small.italic).toBeUndefined();
    });

    test("scale multiplies the sizes, face is of all the styles, variables are set", () => {
        const [city, street] = labelRulesFromStyle(style, {
            scale: 1.5,
            face: "MyFace",
            variables: { textColor: "#ff0000", limit: undefined }
        });

        expect(label(city, { capital: 2 })).toMatchObject({ size: 30, face: "MyFace", color: "#ff0000" });
        expect(label(city, { rank: 1 }).size).toEqual({
            stops: [
                [2, 15],
                [10, 24]
            ]
        });
        expect(label(street)).toEqual({ size: 18, face: "MyFace" });
        // An undefined variable is the default one
        expect(city.filter({ class: "city", rank: 3 })).toBe(true);
    });

    test("distance by the camera pitch, from a pitch on", () => {
        const [, street, number] = labelRulesFromStyle(style);
        const d = street.maxCenterDistance;
        expect([0, 39.9, 40, 59.9, 60, 85].map(d)).toEqual([Infinity, Infinity, 1, 1, -0.2, -0.2]);
        expect(number.maxCenterDistance).toBe(2);
        expect(
            labelRulesFromStyle({ ...style, labels: [{ id: "a", layer: "x", maxCenterDistance: null }] })[0]
        ).toMatchObject({ maxCenterDistance: Infinity });
    });

    test("tells what is wrong, and where", () => {
        const broken = (rule) => () => labelRulesFromStyle({ ...style, labels: [{ id: "bad", layer: "x", ...rule }] });

        expect(broken({ label: { extends: "nothing" } })).toThrow(
            /style "test", label rule "bad": unknown style "nothing"/
        );
        expect(broken({ label: { color: "@nothing" } })).toThrow(/unknown variable "nothing"/);
        expect(broken({ label: { if: { nothing: { size: 2 } } } })).toThrow(/unknown variable "nothing" of "if"/);
        expect(broken({ label: { variants: [] } })).toThrow(/"variants" is a list/);
        expect(broken({ maxCenterDistance: "far" })).toThrow(/"maxCenterDistance" is/);
        expect(() =>
            labelRulesFromStyle({
                ...style,
                styles: { a: { extends: "b" }, b: { extends: "a" } },
                labels: [{ id: "c", layer: "x", label: { extends: "a" } }]
            })
        ).toThrow(/extends itself/);
        expect(() => labelRulesFromStyle({ labels: [] })).toThrow(/version 1/);
    });
});

describe("lineRulesFromStyle", () => {
    const style = {
        version: 1,
        variables: { roadColor: "#cccccc", roadOpacity: 1 },
        kinds: { roads: true, minorRoads: true, sea: false },
        lines: [
            {
                id: "road",
                kind: ["roads", "minorRoads"],
                layer: "transportation",
                minZoom: 12,
                filter: { class: "minor", brunnel: { not: "tunnel" } },
                color: "@roadColor",
                opacity: {
                    stops: [
                        [4, 0.5],
                        [12, 0.8]
                    ]
                },
                opacityScale: "@roadOpacity",
                width: {
                    stops: [
                        [12, 1],
                        [18, 8]
                    ],
                    base: 1.4
                }
            },
            { id: "sea", kind: "sea", layer: "boundary", color: "#00ffff", opacity: 0.8, width: 1, dash: [4, 3] }
        ]
    };

    test("makes the rules of the kinds that are on, with the variables, the scale and the opacity scale", () => {
        const [road] = lineRulesFromStyle(style);

        expect(lineRulesFromStyle(style).map((r) => r.id)).toEqual(["road"]);
        expect(road).toMatchObject({ id: "road", layer: "transportation", minZoom: 12, color: "#cccccc" });
        expect(road.opacity).toEqual({
            stops: [
                [4, 0.5],
                [12, 0.8]
            ]
        });
        expect(road.width).toEqual({
            stops: [
                [12, 1],
                [18, 8]
            ],
            base: 1.4
        });
        expect(road.filter({ class: "minor" })).toBe(true);
        expect(road.filter({ class: "minor", brunnel: "tunnel" })).toBe(false);
        // What isn't of the layer rules stays in the document
        expect("kind" in road).toBe(false);
        expect("opacityScale" in road).toBe(false);

        const rules = lineRulesFromStyle(style, {
            kinds: { sea: true, minorRoads: false },
            scale: 2,
            variables: { roadOpacity: 0.5 }
        });
        expect(rules.map((r) => r.id)).toEqual(["sea"]);
        expect(rules[0]).toEqual({
            id: "sea",
            layer: "boundary",
            color: "#00ffff",
            opacity: 0.8,
            width: 2,
            dash: [4, 3]
        });

        const [half] = lineRulesFromStyle(style, { scale: 2, variables: { roadOpacity: 0.5 } });
        expect(half.opacity).toEqual({
            stops: [
                [4, 0.25],
                [12, 0.4]
            ]
        });
        expect(half.width).toEqual({
            stops: [
                [12, 2],
                [18, 16]
            ],
            base: 1.4
        });
    });
});

describe("the satellite style", () => {
    test("is the JSON file of the presets", () => {
        const file = JSON.parse(readFileSync(resolve(__dirname, "../src/presets/satellite.json"), "utf8"));
        expect(SATELLITE_STYLE).toEqual(file);
        expect(file.version).toBe(1);
    });

    test("the presets are made of it, all of its rules", () => {
        const all = {
            continents: true,
            countries: true,
            regions: true,
            cities: true,
            towns: true,
            villages: true,
            water: true,
            streets: true,
            houseNumbers: true
        };
        expect(satelliteLabels({ ...all, style: SATELLITE_STYLE }).map((r) => r.id)).toEqual(
            SATELLITE_STYLE.labels.map((r) => r.id)
        );
        expect(satelliteLines({ maritimeBorders: true, style: SATELLITE_STYLE }).map((r) => r.id)).toEqual(
            SATELLITE_STYLE.lines.map((r) => r.id)
        );
    });

    test("every style it has is used, every variable is known", () => {
        const text = JSON.stringify(SATELLITE_STYLE);
        for (const name of Object.keys(SATELLITE_STYLE.styles)) {
            expect(text).toContain(`"extends":"${name}"`);
        }
        for (const [, name] of text.matchAll(/"@(\w+)"/g)) {
            expect(SATELLITE_STYLE.variables).toHaveProperty(name);
        }
    });

    test("the default names language is English", () => {
        expect(getNameGetter()({ name: "Rīga", name_en: "Riga" })).toBe("Riga");
        expect(getNameGetter("de")({ name: "Rīga", "name:de": "Riga (de)" })).toBe("Riga (de)");
    });
});

describe("the soft satellite style", () => {
    const ALL = {
        continents: true,
        countries: true,
        regions: true,
        cities: true,
        towns: true,
        villages: true,
        water: true,
        streets: true,
        houseNumbers: true
    };

    test("is the JSON file of it", () => {
        const file = JSON.parse(readFileSync(resolve(__dirname, "../src/presets/satelliteSoft.json"), "utf8"));
        expect(SATELLITE_SOFT_STYLE).toEqual(file);
        expect(file.version).toBe(1);
        expect(file.name).toBe("satellite-soft");
    });

    test("the styles of the extension by name", () => {
        expect(MVT_STYLES).toEqual({ "satellite-soft": SATELLITE_SOFT_STYLE, satellite: SATELLITE_STYLE });
        expect(MVT_STYLES.satellite).toBe(SATELLITE_STYLE);
        // The default one first
        expect(Object.keys(MVT_STYLES)).toEqual(["satellite-soft", "satellite"]);
    });

    test("has the kinds and the variables of the satellite style: the options of the presets are its options", () => {
        expect(SATELLITE_SOFT_STYLE.kinds).toEqual(SATELLITE_STYLE.kinds);
        expect(Object.keys(SATELLITE_SOFT_STYLE.variables)).toEqual(Object.keys(SATELLITE_STYLE.variables));
        expect(SATELLITE_SOFT_STYLE.styles).toEqual(SATELLITE_STYLE.styles);
        // Colors of its own
        expect(SATELLITE_SOFT_STYLE.variables).toMatchObject({
            waterColor: "#5cbeff",
            roadColor: "rgba(184,195,210,0.6)",
            borderColor: "rgba(255,196,148,0.5)"
        });

        const text = JSON.stringify(SATELLITE_SOFT_STYLE);
        for (const name of Object.keys(SATELLITE_SOFT_STYLE.styles)) {
            expect(text).toContain(`"extends":"${name}"`);
        }
        for (const [, name] of text.matchAll(/"@(\w+)"/g)) {
            expect(SATELLITE_SOFT_STYLE.variables).toHaveProperty(name);
        }
    });

    test("the presets make the rules of it, with their options", () => {
        expect(satelliteLabels({ ...ALL, style: SATELLITE_SOFT_STYLE }).map((r) => r.id)).toEqual(
            SATELLITE_SOFT_STYLE.labels.map((r) => r.id)
        );
        expect(satelliteLines({ maritimeBorders: true, style: SATELLITE_SOFT_STYLE }).map((r) => r.id)).toEqual(
            SATELLITE_SOFT_STYLE.lines.map((r) => r.id)
        );

        // No region borders, wide light country borders, see-through roads
        const lines = satelliteLines({ style: SATELLITE_SOFT_STYLE });
        expect(lines.map((r) => r.id)).not.toContain("border-region");
        expect(lines.find((r) => r.id === "border-country")).toMatchObject({
            color: "rgba(255,196,148,0.5)",
            minZoom: 2
        });
        expect(lines.find((r) => r.id === "road-major").color).toBe("rgba(184,195,210,0.6)");

        // Blue water names
        const water = satelliteLabels({ style: SATELLITE_SOFT_STYLE }).find((r) => r.id === "water");
        expect(label(water, { class: "ocean" }).color).toBe("#5cbeff");

        // The options set the kinds and the variables
        const labels = satelliteLabels({ style: SATELLITE_SOFT_STYLE, villages: false, textColor: "#ffeeaa" });
        expect(labels.map((r) => r.id)).not.toContain("village");
        expect(
            label(
                labels.find((r) => r.id === "city"),
                { class: "city" }
            ).color
        ).toBe("#ffeeaa");
        expect(satelliteLines({ style: SATELLITE_SOFT_STYLE, roads: false }).map((r) => r.id)).toEqual([
            "border-country"
        ]);
    });

    test("it is the default one: the presets are made of it without the style option", () => {
        expect(satelliteLines().map((r) => r.id)).not.toContain("border-region");
        // The rules have functions: their values
        const values = (rules) => rules.map((r) => [r.id, r.color, r.opacity, r.width, r.dash, r.minZoom]);
        expect(values(satelliteLines({ style: SATELLITE_SOFT_STYLE }))).toEqual(values(satelliteLines()));
        expect(satelliteLabels().map((r) => [r.id, r.minZoom])).toEqual(
            satelliteLabels({ style: SATELLITE_SOFT_STYLE }).map((r) => [r.id, r.minZoom])
        );
    });
});
