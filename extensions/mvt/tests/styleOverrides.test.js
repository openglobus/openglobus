import {
    applyFillOverrides,
    applyLabelOverrides,
    applyLineOverrides,
    cleanOverrides,
    evaluateZoomValue,
    formatColor,
    interpolateStops,
    parseColor,
    scaleZoomValue,
    sizeSignature
} from "../sandbox/styleOverrides";
import { interpolateStops as layerInterpolateStops } from "../src/labels/styleValue";
import { satelliteFills } from "../src/presets/satelliteFills";
import { satelliteLabels } from "../src/presets/satelliteLabels";
import { satelliteLines } from "../src/presets/satelliteLines";

const rule = (rules, id) => rules.find((r) => r.id === id);

describe("zoom values", () => {
    test("stops are taken as the layer takes them", () => {
        const stops = [
            [5, 1],
            [9, 3],
            [14, 10]
        ];

        for (const base of [1, 1.4]) {
            for (const zoom of [0, 5, 6.5, 9, 11.3, 14, 20]) {
                expect(interpolateStops(zoom, stops, base)).toBeCloseTo(layerInterpolateStops(zoom, stops, base), 12);
            }
        }
    });

    test("a number, stops or a function is evaluated at a zoom", () => {
        expect(evaluateZoomValue(3, 10, 1)).toBe(3);
        expect(
            evaluateZoomValue(
                {
                    stops: [
                        [0, 0],
                        [10, 5]
                    ]
                },
                4,
                1
            )
        ).toBe(2);
        expect(evaluateZoomValue((p, z) => z * 2, 4, 1)).toBe(8);
        expect(evaluateZoomValue(undefined, 4, 7)).toBe(7);
    });

    test("is multiplied whatever it is", () => {
        expect(scaleZoomValue(4, 1.5, 14)).toBe(6);
        expect(
            scaleZoomValue(
                {
                    stops: [
                        [2, 10],
                        [8, 20]
                    ],
                    base: 1.2
                },
                2,
                14
            )
        ).toEqual({
            stops: [
                [2, 20],
                [8, 40]
            ],
            base: 1.2
        });
        expect(scaleZoomValue((p, z) => z, 3, 14)({}, 5)).toBe(15);
        // No value is the default one
        expect(scaleZoomValue(undefined, 2, 14)).toBe(28);

        // Not changed by one
        const stops = { stops: [[0, 1]] };
        expect(scaleZoomValue(stops, 1, 14)).toBe(stops);
    });

    test("a size is known by what it is", () => {
        expect(
            sizeSignature({
                stops: [
                    [2, 10.5],
                    [4, 12]
                ]
            })
        ).toBe("2:10.5 4:12");
        expect(sizeSignature(13)).toBe("13");
        expect(sizeSignature(undefined)).toBe("default");
        expect(sizeSignature(() => 1)).toBe("function");
    });
});

describe("colors", () => {
    test("are taken apart for a color input and an opacity", () => {
        expect(parseColor("#f08298")).toEqual({ hex: "#f08298", alpha: 1 });
        expect(parseColor("#FA0")).toEqual({ hex: "#ffaa00", alpha: 1 });
        expect(parseColor("#00000080").hex).toBe("#000000");
        expect(parseColor("#00000080").alpha).toBeCloseTo(0.5, 2);
        expect(parseColor("rgba(0,20,45,0.6)")).toEqual({ hex: "#00142d", alpha: 0.6 });
        expect(parseColor("rgb(255, 255, 255)")).toEqual({ hex: "#ffffff", alpha: 1 });
        expect(parseColor([1, 0, 0, 0.25])).toEqual({ hex: "#ff0000", alpha: 0.25 });
    });

    test("a color that isn't known is the default one", () => {
        expect(parseColor("tomato", "#102030")).toEqual({ hex: "#102030", alpha: 1 });
        expect(parseColor(undefined)).toEqual({ hex: "#ffffff", alpha: 1 });
        expect(parseColor("nothing", "nothing")).toEqual({ hex: "#ffffff", alpha: 1 });
    });

    test("are put together again", () => {
        expect(formatColor("#ff8800")).toBe("#ff8800");
        expect(formatColor("#ff8800", 1)).toBe("#ff8800");
        expect(formatColor("#00142d", 0.6)).toBe("rgba(0,20,45,0.6)");
        expect(parseColor(formatColor("#123456", 0.35))).toEqual({ hex: "#123456", alpha: 0.35 });
    });
});

describe("applyLineOverrides", () => {
    test("without overrides the rules are the ones of the preset", () => {
        const rules = satelliteLines();
        expect(applyLineOverrides(rules, {})).toEqual(rules);
        expect(applyLineOverrides(rules)[0]).toBe(rules[0]);
    });

    test("replaces the values of a rule, the others stay", () => {
        const rules = satelliteLines();
        const width = {
            stops: [
                [5, 2],
                [12, 8]
            ]
        };

        const res = applyLineOverrides(rules, { "road-major": { color: "#ffcc00", opacity: 0.5, width } });
        const major = rule(res, "road-major");

        expect(major.color).toBe("#ffcc00");
        expect(major.opacity).toBe(0.5);
        expect(major.width).toBe(width);
        // What isn't changed
        expect(major.filter).toBe(rule(rules, "road-major").filter);
        expect(major.minZoom).toBe(rule(rules, "road-major").minZoom);
        expect(rule(res, "road-primary")).toBe(rule(rules, "road-primary"));

        // The preset isn't touched
        expect(rule(rules, "road-major").color).not.toBe("#ffcc00");
    });

    test("a hidden rule is left out, the order stays", () => {
        const rules = satelliteLines();
        const res = applyLineOverrides(rules, { "road-middle": { hidden: true } });

        expect(res.map((r) => r.id)).toEqual(rules.map((r) => r.id).filter((id) => id !== "road-middle"));
    });

    test("sets and removes a dash and the zoom limits", () => {
        const rules = satelliteLines({ maritimeBorders: true });

        let res = applyLineOverrides(rules, {
            "border-country": { dash: [6, 2], minZoom: 3, maxZoom: 9 },
            "border-maritime": { dash: null },
            "road-major": { minZoom: null }
        });

        expect(rule(res, "border-country").dash).toEqual([6, 2]);
        expect(rule(res, "border-country").minZoom).toBe(3);
        expect(rule(res, "border-country").maxZoom).toBe(9);

        expect(rule(rules, "border-maritime").dash).toBeDefined();
        expect("dash" in rule(res, "border-maritime")).toBe(false);
        expect(rule(rules, "road-major").minZoom).toBeDefined();
        expect("minZoom" in rule(res, "road-major")).toBe(false);

        // An override of a rule the preset doesn't have now
        res = applyLineOverrides(satelliteLines({ roads: false }), { "road-major": { color: "#fff" } });
        expect(res.map((r) => r.id)).toEqual(["stream", "river", "border-region", "border-country"]);
    });
});

describe("applyFillOverrides", () => {
    test("without overrides the rules are the ones of the preset", () => {
        const rules = satelliteFills();
        expect(applyFillOverrides(rules)).toEqual(rules);
        expect(applyFillOverrides(rules, { "road-major": { color: "#fff" } })[0]).toBe(rules[0]);
    });

    test("replaces the color and the opacity, sets and removes the zoom limits", () => {
        const rules = satelliteFills();

        let [water] = applyFillOverrides(rules, { "water-area": { color: "#102030", opacity: 0.5, minZoom: 4 } });
        expect(water).toMatchObject({ id: "water-area", layer: "water", color: "#102030", opacity: 0.5, minZoom: 4 });
        expect(water.maxZoom).toBe(16);
        expect(water.filter).toBe(rules[0].filter);
        // The rule of the preset isn't changed
        expect(rules[0].color).toBe("#2e5060");
        expect("minZoom" in rules[0]).toBe(false);

        [water] = applyFillOverrides(rules, { "water-area": { maxZoom: null } });
        expect("maxZoom" in water).toBe(false);
        expect(water.opacity).toEqual(rules[0].opacity);
    });

    test("a hidden rule is left out", () => {
        expect(applyFillOverrides(satelliteFills(), { "water-area": { hidden: true } })).toEqual([]);
    });
});

describe("applyLabelOverrides", () => {
    const style = (rules, id, properties = {}) => {
        const r = rule(rules, id);
        return typeof r.label === "function" ? r.label(properties, 10) : r.label;
    };

    test("without overrides the styles are as in the preset", () => {
        const rules = satelliteLabels();
        const res = applyLabelOverrides(rules, {});

        expect(res.map((r) => r.id)).toEqual(rules.map((r) => r.id));
        expect(style(res, "city", { rank: 1 })).toEqual(style(rules, "city", { rank: 1 }));
        expect(style(res, "street-major")).toEqual(style(rules, "street-major"));
        expect(rule(res, "city").filter).toBe(rule(rules, "city").filter);
    });

    test("style values go into every style of a rule", () => {
        const rules = satelliteLabels();
        const res = applyLabelOverrides(rules, {
            city: { style: { color: "#ffeeaa", haloWidth: 3, italic: true } }
        });

        for (const rank of [1, 4, 7, 12]) {
            const s = style(res, "city", { rank });
            expect(s.color).toBe("#ffeeaa");
            expect(s.haloWidth).toBe(3);
            expect(s.italic).toBe(true);
            // The rest is of the preset
            expect(s.size).toEqual(style(rules, "city", { rank }).size);
            expect(s.dot).toEqual(style(rules, "city", { rank }).dot);
        }

        expect(style(res, "town").color).toBe(style(rules, "town").color);
    });

    test("a style of the preset is one object for all its features, the layer keeps styles by the object", () => {
        const res = applyLabelOverrides(satelliteLabels(), { city: { style: { color: "#ff0000" } } });

        expect(style(res, "city", { rank: 1 })).toBe(style(res, "city", { rank: 2 }));
        expect(style(res, "city", { rank: 1 })).not.toBe(style(res, "city", { rank: 4 }));
        expect(style(res, "street-major")).toBe(style(res, "street-major"));
    });

    test("sizes are multiplied, and set by the size of the preset", () => {
        const rules = satelliteLabels();
        const big = style(rules, "country", { rank: 1 }).size,
            small = style(rules, "country", { rank: 3 }).size;

        const res = applyLabelOverrides(rules, {
            country: { sizeScale: 2, sizes: { [sizeSignature(big)]: { stops: [[1, 10]] } } },
            housenumber: { sizes: { [sizeSignature(style(rules, "housenumber").size)]: 20 } }
        });

        // Set and multiplied
        expect(style(res, "country", { rank: 1 }).size).toEqual({ stops: [[1, 20]] });
        // Multiplied only
        expect(style(res, "country", { rank: 3 }).size.stops).toEqual(small.stops.map(([z, v]) => [z, v * 2]));

        expect(style(res, "housenumber").size).toBe(20);
    });

    test("opacity is multiplied", () => {
        const rules = satelliteLabels();
        const res = applyLabelOverrides(rules, { continent: { opacityScale: 0.5 }, city: { opacityScale: 0.5 } });

        expect(style(res, "continent").opacity.stops).toEqual(
            style(rules, "continent").opacity.stops.map(([z, v]) => [z, v * 0.5])
        );
        // A style without an opacity is opaque
        expect(style(res, "city", { rank: 1 }).opacity).toBe(0.5);
    });

    test("a hidden rule is left out; zoom limits and the spacing of line labels are set", () => {
        const rules = satelliteLabels();
        const res = applyLabelOverrides(rules, {
            village: { hidden: true },
            continent: { maxZoom: null },
            town: { minZoom: 4, maxZoom: 12 },
            "street-major": { spacing: 400 }
        });

        expect(rule(res, "village")).toBeUndefined();
        expect("maxZoom" in rule(res, "continent")).toBe(false);
        expect(rule(res, "town").minZoom).toBe(4);
        expect(rule(res, "town").maxZoom).toBe(12);
        expect(rule(res, "street-major").spacing).toBe(400);
        expect(rule(res, "street-major").placement).toBe("line");
    });

    test("tells the styles of the rules as they are seen, a plain style at once", () => {
        const rules = satelliteLabels();
        const seen = [];
        const res = applyLabelOverrides(rules, {}, (id, signature, base, sample) => seen.push([id, signature, sample]));

        // Streets, house numbers and continents have one style
        const street = sizeSignature(style(rules, "street-major").size);
        expect(seen).toContainEqual(["street-major", street, ""]);
        expect(seen.some((s) => s[0] === "housenumber")).toBe(true);
        expect(seen.some((s) => s[0] === "city")).toBe(false);

        seen.length = 0;
        style(res, "city", { rank: 1, name_en: "Paris" });
        style(res, "city", { rank: 2, name_en: "Lyon" });
        style(res, "city", { rank: 6, name_en: "Reims" });

        // Once for a style, with the name of its first feature
        expect(seen.map((s) => [s[0], s[2]])).toEqual([
            ["city", "Paris"],
            ["city", "Reims"]
        ]);
        expect(seen[0][1]).toBe(sizeSignature(style(rules, "city", { rank: 1 }).size));
    });

    test("a hidden rule tells its plain style too", () => {
        const seen = [];
        applyLabelOverrides(satelliteLabels(), { housenumber: { hidden: true } }, (id) => seen.push(id));
        expect(seen).toContain("housenumber");
    });
});

describe("cleanOverrides", () => {
    test("removes what changes nothing", () => {
        expect(
            cleanOverrides({
                lines: {
                    "road-major": { color: "#fff", width: undefined, hidden: false },
                    "road-minor": { hidden: false },
                    "border-maritime": { dash: null }
                },
                labels: {
                    city: { style: { color: undefined }, sizes: {}, sizeScale: 1, opacityScale: 1 },
                    town: { style: { italic: false, color: undefined }, sizeScale: 1.2, minZoom: null }
                }
            })
        ).toEqual({
            lines: { "road-major": { color: "#fff" }, "border-maritime": { dash: null } },
            labels: { town: { style: { italic: false }, sizeScale: 1.2, minZoom: null } }
        });

        expect(cleanOverrides({ lines: {}, labels: { city: {} } })).toEqual({});
        expect(cleanOverrides(undefined)).toEqual({});
    });

    test("keeps the fills, the lines and the labels, nothing else", () => {
        expect(
            cleanOverrides({
                fills: {
                    "water-area": { color: "#102030", opacity: undefined, maxZoom: null },
                    park: { hidden: false }
                },
                lines: { "road-major": { color: "#fff" } },
                icons: { city: { hidden: true } }
            })
        ).toEqual({
            fills: { "water-area": { color: "#102030", maxZoom: null } },
            lines: { "road-major": { color: "#fff" } }
        });
        expect(cleanOverrides({ fills: { "water-area": {} } })).toEqual({});
    });
});
