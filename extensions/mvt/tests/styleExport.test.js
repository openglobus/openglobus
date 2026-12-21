import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { format, resolveConfig } from "prettier";
import { applyFillOverrides, applyLabelOverrides, applyLineOverrides, sizeSignature } from "../sandbox/styleOverrides";
import { formatStyle, styleWithOverrides } from "../sandbox/styleExport";
import { SATELLITE_STYLE } from "../src/presets/satelliteStyle";
import { fillRulesFromStyle, labelRulesFromStyle, lineRulesFromStyle } from "../src/presets/styleJson";

const FILE = resolve(__dirname, "../src/presets/satellite.json");

const exportStyle = (overrides, options = {}) =>
    styleWithOverrides(SATELLITE_STYLE, overrides, { labelRulesFromStyle, ...options });

// Properties a feature has to pass a filter of a style document
function satisfy(filter) {
    const p = {};
    for (const [key, condition] of Object.entries(filter || {})) {
        if (key === "any") {
            Object.assign(p, satisfy(condition[0]));
            continue;
        }
        const k = key.split("|")[0];
        if (Array.isArray(condition)) {
            p[k] = condition[0];
        } else if (condition && typeof condition === "object") {
            if ("min" in condition || "max" in condition) {
                p[k] = [condition.min, condition.max].find((v) => typeof v === "number") ?? 1;
            } else if ("truthy" in condition) {
                p[k] = condition.truthy ? 1 : 0;
            }
        } else {
            p[k] = condition;
        }
    }
    return p;
}

// Features of a rule: one for every variant, and every rank
function featuresOf(rule) {
    const base = { name: "Name", name_en: "Name", ...satisfy(rule.filter) };
    const variants = rule.label && rule.label.variants ? rule.label.variants : [{}];
    const res = [];
    for (const v of variants) {
        const p = { ...base, ...satisfy(v.when) };
        res.push(p);
        for (let rank = 0; rank <= 10; rank++) {
            res.push({ ...p, rank });
        }
    }
    return res;
}

// Floats made by multiplying and dividing are the same to 9 digits
function rounded(value) {
    if (typeof value === "number") {
        return Math.round(value * 1e9) / 1e9;
    }
    if (Array.isArray(value)) {
        return value.map(rounded);
    }
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)]));
    }
    return value;
}

const call = (v, ...args) => (typeof v === "function" ? v(...args) : v);

// The rules made of the exported style are the ones the editor makes of the presets
function expectSameLabels(edited, exported) {
    expect(exported.map((r) => r.id)).toEqual(edited.map((r) => r.id));

    for (let i = 0; i < edited.length; i++) {
        const a = edited[i],
            b = exported[i];

        for (const key of ["layer", "minZoom", "maxZoom", "spacing", "placement", "maxAngle"]) {
            expect(b[key], `${a.id} ${key}`).toEqual(a[key]);
        }
        for (const pitch of [0, 30, 40, 50, 55, 60]) {
            expect(call(b.maxCenterDistance, pitch), `${a.id} distance`).toBe(call(a.maxCenterDistance, pitch));
        }

        const rule = SATELLITE_STYLE.labels.find((r) => r.id === a.id);
        for (const p of featuresOf(rule)) {
            const passes = a.filter ? a.filter(p, 10) : true;
            expect(b.filter ? b.filter(p, 10) : true, `${a.id} filter`).toBe(passes);
            expect(call(b.text, p, 10), `${a.id} text`).toBe(call(a.text, p, 10));
            expect(call(b.priority, p, 10), `${a.id} priority`).toBe(call(a.priority, p, 10));
            expect(rounded(call(b.label, p, 10)), `${a.id} style of ${JSON.stringify(p)}`).toEqual(
                rounded(call(a.label, p, 10))
            );
        }
    }
}

function expectSameLines(edited, exported) {
    expect(exported.map((r) => r.id)).toEqual(edited.map((r) => r.id));

    for (let i = 0; i < edited.length; i++) {
        const a = edited[i],
            b = exported[i];
        for (const key of ["layer", "minZoom", "maxZoom", "color", "opacity", "width", "dash"]) {
            expect(rounded(b[key]), `${a.id} ${key}`).toEqual(rounded(a[key]));
        }
        const p = satisfy(SATELLITE_STYLE.lines.find((r) => r.id === a.id).filter);
        expect(b.filter(p), `${a.id} filter`).toBe(a.filter(p));
    }
}

const city = labelRulesFromStyle(SATELLITE_STYLE).find((r) => r.id === "city");
const CAPITAL_SIZE = sizeSignature(city.label({ class: "city", capital: 2, name: "A" }, 10).size);

const OVERRIDES = {
    lines: {
        "road-major": {
            color: "#ffcc00",
            width: {
                stops: [
                    [5, 1],
                    [12, 3]
                ],
                base: 1.4
            },
            dash: [4, 2]
        },
        "road-primary": { opacity: 0.5 },
        "border-maritime": { dash: null, maxZoom: 12 },
        "border-country": { minZoom: null },
        "road-minor": { hidden: true }
    },
    labels: {
        city: { style: { color: "#ffeeaa", haloWidth: 2 }, sizeScale: 1.25, sizes: { [CAPITAL_SIZE]: 20 } },
        country: { opacityScale: 0.5, maxZoom: 7 },
        state: { sizeScale: 0.75, minZoom: 4 },
        town: { style: { anchor: "top" } },
        "street-minor": { spacing: 400, maxZoom: null },
        housenumber: { hidden: true }
    }
};

describe("style export", () => {
    test("without changes it is the file of the presets, as it is written", () => {
        const text = readFileSync(FILE, "utf8");
        expect(formatStyle(exportStyle({}))).toBe(text);
        expect(formatStyle(exportStyle(undefined))).toBe(text);
    });

    test("the rules made of it are the ones of the editor", () => {
        const style = exportStyle(OVERRIDES);

        expectSameLabels(
            applyLabelOverrides(labelRulesFromStyle(SATELLITE_STYLE), OVERRIDES.labels),
            labelRulesFromStyle(style)
        );

        const all = { kinds: { maritimeBorders: true } };
        expectSameLines(
            applyLineOverrides(lineRulesFromStyle(SATELLITE_STYLE, all), OVERRIDES.lines),
            lineRulesFromStyle(style, all)
        );
    });

    test("with the variables and the scale the rules of the editor are made with", () => {
        const options = { scale: 2, variables: { roadOpacity: 0.5, dots: false, regionRank: 4 } };
        const sig = sizeSignature(
            labelRulesFromStyle(SATELLITE_STYLE, options)
                .find((r) => r.id === "city")
                .label({ class: "city", capital: 2 }, 10).size
        );
        const overrides = {
            ...OVERRIDES,
            labels: { ...OVERRIDES.labels, city: { ...OVERRIDES.labels.city, sizes: { [sig]: 30 } } }
        };

        const style = exportStyle(overrides, options);

        // The document stays a document of the presets: the variables and the scale are applied to it
        expect(style.variables).toEqual(SATELLITE_STYLE.variables);

        expectSameLabels(
            applyLabelOverrides(labelRulesFromStyle(SATELLITE_STYLE, options), overrides.labels),
            labelRulesFromStyle(style, options)
        );

        const lineOptions = { ...options, kinds: { maritimeBorders: true } };
        expectSameLines(
            applyLineOverrides(lineRulesFromStyle(SATELLITE_STYLE, lineOptions), overrides.lines),
            lineRulesFromStyle(style, lineOptions)
        );

        // The opacity of the edited road is the one of the editor, divided by the opacity scale of the rule
        expect(style.lines.find((r) => r.id === "road-primary")).toMatchObject({
            opacity: 1,
            opacityScale: "@roadOpacity"
        });
    });

    test("hidden rules aren't in it, the others keep their order and their values", () => {
        const style = exportStyle(OVERRIDES);

        expect(style.lines.map((r) => r.id)).toEqual(
            SATELLITE_STYLE.lines.map((r) => r.id).filter((id) => id !== "road-minor")
        );
        expect(style.labels.map((r) => r.id)).toEqual(
            SATELLITE_STYLE.labels.map((r) => r.id).filter((id) => id !== "housenumber")
        );

        const village = style.labels.find((r) => r.id === "village");
        expect(village).toEqual(SATELLITE_STYLE.labels.find((r) => r.id === "village"));

        expect(style.lines.find((r) => r.id === "road-major")).toMatchObject({
            color: "#ffcc00",
            dash: [4, 2],
            opacity: SATELLITE_STYLE.lines.find((r) => r.id === "road-major").opacity
        });

        const sea = style.lines.find((r) => r.id === "border-maritime");
        expect(sea).not.toHaveProperty("dash");
        expect(sea.maxZoom).toBe(12);
        expect(style.lines.find((r) => r.id === "border-country")).not.toHaveProperty("minZoom");
    });

    test("the shared styles and the document given stay as they are", () => {
        const before = JSON.parse(readFileSync(FILE, "utf8"));
        const style = exportStyle(OVERRIDES);

        expect(style.styles).toEqual(before.styles);
        expect(style.kinds).toEqual(before.kinds);
        expect(SATELLITE_STYLE).toEqual(before);
    });

    test("a value an if block of the styles sets too is set in an if block of the rule style", () => {
        const style = exportStyle(OVERRIDES);
        const town = style.labels.find((r) => r.id === "town");

        // "settlement" sets the anchor when the dots are on
        expect(town.label).toMatchObject({ extends: "settlement", anchor: "top", if: { dots: { anchor: "top" } } });

        for (const dots of [true, false]) {
            const rule = labelRulesFromStyle(style, { variables: { dots } }).find((r) => r.id === "town");
            expect(rule.label.anchor).toBe("top");
            // What isn't changed, stays
            expect(rule.label.radialOffset).toBe(dots ? 0.3 : undefined);
        }
    });

    test("the sizes of the variants: the one of the editor, by the size the variant has", () => {
        const style = exportStyle(OVERRIDES);
        const variants = style.labels.find((r) => r.id === "city").label.variants;

        // The capital size of the editor, times the size scale: the biggest cities have the size of the capitals
        expect(variants[0].style.size).toBe(25);
        expect(variants[1].style.size).toBe(25);
        // The others are scaled
        const before = SATELLITE_STYLE.labels.find((r) => r.id === "city").label.variants;
        expect(variants[2].style.size).toEqual(
            rounded({ ...before[2].style.size, stops: before[2].style.size.stops.map(([z, v]) => [z, v * 1.25]) })
        );
    });

    test("overrides of rules and sizes it hasn't are left out", () => {
        const style = exportStyle({
            lines: { "no-such-line": { color: "#000000" } },
            labels: { "no-such-label": { hidden: true }, town: { sizes: { "1:2 3:4": 9 } } }
        });
        expect(style).toEqual(SATELLITE_STYLE);
    });

    test("the file is formatted as the formatter of the repository does it", async () => {
        const text = formatStyle(exportStyle(OVERRIDES));
        const config = await resolveConfig(FILE);
        expect(await format(text, { ...config, parser: "json" })).toBe(text);
        expect(JSON.parse(text)).toEqual(exportStyle(OVERRIDES));
    });
});

describe("style export of the fills", () => {
    const FILLS = {
        "water-area": {
            color: "rgba(16,32,48,0.9)",
            opacity: {
                stops: [
                    [8, 0.6],
                    [14, 0.3]
                ]
            },
            minZoom: 3,
            maxZoom: null
        }
    };

    // The rules made of the exported style are the ones the editor makes of the preset
    function expectSameFills(overrides, options) {
        const style = exportStyle({ fills: overrides }, options);
        const edited = applyFillOverrides(fillRulesFromStyle(SATELLITE_STYLE, options), overrides),
            exported = fillRulesFromStyle(style, options);

        expect(exported.map((r) => r.id)).toEqual(edited.map((r) => r.id));

        for (let i = 0; i < edited.length; i++) {
            for (const key of ["layer", "minZoom", "maxZoom", "color", "opacity"]) {
                expect(rounded(exported[i][key]), `${edited[i].id} ${key}`).toEqual(rounded(edited[i][key]));
            }
            expect("maxZoom" in exported[i]).toBe("maxZoom" in edited[i]);
            for (const p of [{ class: "ocean" }, { class: "river", brunnel: "tunnel" }]) {
                expect(exported[i].filter(p, 10)).toBe(edited[i].filter(p, 10));
            }
        }

        return style;
    }

    test("the rules made of it are the ones of the editor", () => {
        const style = expectSameFills(FILLS);

        expect(style.fills[0]).toMatchObject({
            id: "water-area",
            kind: "waterAreas",
            color: "rgba(16,32,48,0.9)",
            minZoom: 3,
            opacityScale: "@waterAreaOpacity"
        });
        expect(style.fills[0]).not.toHaveProperty("maxZoom");

        // The other rules, the kinds and the variables stay
        expect(style.lines).toEqual(SATELLITE_STYLE.lines);
        expect(style.labels).toEqual(SATELLITE_STYLE.labels);
        expect(style.kinds).toEqual(SATELLITE_STYLE.kinds);
        expect(style.variables).toEqual(SATELLITE_STYLE.variables);
    });

    test("the opacity of the editor is divided by the opacity scale the rules are made with", () => {
        const style = expectSameFills(FILLS, { variables: { waterAreaOpacity: 0.5 } });

        expect(style.fills[0].opacity).toEqual({
            stops: [
                [8, 1.2],
                [14, 0.6]
            ]
        });

        // An opacity scale of zero can't make the opacity of the editor: the rule has it as it is
        const zero = exportStyle({ fills: { "water-area": { opacity: 0.5 } } }, { variables: { waterAreaOpacity: 0 } });
        expect(zero.fills[0].opacity).toBe(0.5);
        expect(zero.fills[0]).not.toHaveProperty("opacityScale");
    });

    test("a hidden rule isn't in it, an override of a rule it hasn't is left out", () => {
        expect(exportStyle({ fills: { "water-area": { hidden: true } } }).fills).toEqual([]);
        expect(exportStyle({ fills: { park: { color: "#00ff00" } } })).toEqual(SATELLITE_STYLE);
    });

    test("a document without fills stays without them", () => {
        const { fills, ...noFills } = SATELLITE_STYLE;
        expect(fills.length).toBe(1);

        const style = styleWithOverrides(
            noFills,
            { fills: FILLS, lines: { "road-major": { color: "#ffcc00" } } },
            {
                labelRulesFromStyle
            }
        );
        expect(style).not.toHaveProperty("fills");
        expect(style.lines.find((r) => r.id === "road-major").color).toBe("#ffcc00");
    });
});
