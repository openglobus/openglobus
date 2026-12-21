import type { IMVTFillRule, IMVTLineRule } from "../drape/types";
import type { IMVTLabelRule, IMVTLabelStyle, MVTZoomValue } from "../labels/types";
import type { MVTProperties, MVTValue } from "../tile/VectorTile";

/**
 * Styles in JSON: the fill, line and label rules of a style as data, so they can be kept in a file, changed
 * without code and sent around. The rules of the layer take functions (filters, a style for a feature),
 * a style document has them as conditions on the feature properties, and this module makes the rules of it.
 *
 * {
 *     "version": 1,
 *     "variables": { "textColor": "#ffffff", "regionRank": 2, "dots": true },
 *     "kinds": { "cities": true, "roads": true },
 *     "styles": { "base": { "color": "@textColor", "haloWidth": 1.75 } },
 *     "labels": [{
 *         "id": "city", "kind": "cities", "layer": "place", "minZoom": 2,
 *         "filter": { "class": "city" },
 *         "text": "$name",
 *         "priority": { "base": 400, "by": [{ "property": "rank", "default": 10, "factor": -4 }] },
 *         "label": { "variants": [
 *             { "when": { "capital": 2 }, "style": { "extends": "base", "size": 14 } },
 *             { "style": { "extends": "base", "size": { "stops": [[4, 10], [12, 18]] } } }
 *         ] }
 *     }],
 *     "lines": [{
 *         "id": "road-major", "kind": "roads", "layer": "transportation",
 *         "filter": { "class": ["motorway", "trunk"], "brunnel": { "not": "tunnel" } },
 *         "color": "#b8c3d2", "width": { "stops": [[4, 0.75], [18, 22]], "base": 1.4 }
 *     }],
 *     "fills": [{ "id": "water-area", "kind": "waterAreas", "layer": "water", "color": "#2f74c8", "opacity": 0.5 }]
 * }
 *
 * - A string "@name" is the value of the variable: the options of the presets set the variables.
 * - "kind" puts a rule into the kinds that are turned on and off by the options, a rule of several kinds
 *   is made when all of them are on.
 * - A filter is a condition on every property it names, all of them have to hold: a value is the value
 *   of the property, a list is the values it may have, and an object is a condition: "not" (a value or a list),
 *   "min" and "max" of a number with "default" for a feature without it, "truthy". "a|b" is the first of the
 *   properties a feature has, "any" is a list of filters one of which has to hold.
 * - A text is "$name", the name in the language of the options, or the property with the text.
 * - A priority is a number, or a base and the terms added to it: a number property times a factor,
 *   or a value by the property value.
 * - A label is a style, or variants: the style of the first one whose "when" filter the feature passes.
 *   A style extends a style of "styles" by its name, and "if" adds style values while a variable is on.
 * - maxCenterDistance of a label rule is a number, null for none, or by the camera pitch: [pitch, distance]
 *   pairs, a distance from its pitch on.
 */

/** Value of a style document: "@name" is a variable. */
export type MVTStyleValue = unknown;

/**
 * Condition on a property of a feature, see the module description.
 */
export interface IMVTStyleCondition {
    not?: MVTValue | MVTValue[];
    min?: number | string;
    max?: number | string;
    default?: number;
    truthy?: boolean;
}

/**
 * Filter of a style document: conditions by the property name, "any" for a list of filters one of which has to hold.
 */
export type MVTStyleFilter = { [property: string]: MVTValue | MVTValue[] | IMVTStyleCondition | MVTStyleFilter[] };

/**
 * A term of a priority: the number property times the factor, or the value of the property in values.
 */
export interface IMVTStylePriorityTerm {
    property: string;
    factor?: number;
    values?: Record<string, number>;
    /** The number of a feature without the property, or without its value in values. */
    default?: number;
}

export type MVTStylePriority = number | { base?: number; by?: IMVTStylePriorityTerm[] };

/**
 * Label style of a style document: the style of the layer, "extends" and "if".
 */
export type IMVTStyleLabelStyle = { [key: string]: MVTStyleValue } & {
    extends?: string;
    if?: Record<string, { [key: string]: MVTStyleValue }>;
};

export interface IMVTStyleLabelVariants {
    variants: { when?: MVTStyleFilter; style: IMVTStyleLabelStyle }[];
}

export type MVTStylePitchDistance = number | null | { pitch: [number, number | null][] };

/**
 * Label rule of a style document, see IMVTLabelRule.
 */
export interface IMVTStyleLabelRule {
    id: string;
    kind?: string | string[];
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTStyleFilter;
    text?: string;
    priority?: MVTStylePriority;
    label?: IMVTStyleLabelStyle | IMVTStyleLabelVariants;
    placement?: "point" | "line";
    spacing?: number;
    maxAngle?: number;
    maxCenterDistance?: MVTStylePitchDistance;
}

/**
 * Line rule of a style document, see IMVTLineRule. opacityScale multiplies the opacity, a variable mostly.
 */
export interface IMVTStyleLineRule {
    id: string;
    kind?: string | string[];
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTStyleFilter;
    color?: MVTStyleValue;
    opacity?: MVTStyleValue;
    opacityScale?: MVTStyleValue;
    width?: MVTStyleValue;
    dash?: MVTStyleValue;
}

/**
 * Fill rule of a style document, see IMVTFillRule. opacityScale multiplies the opacity, a variable mostly.
 */
export interface IMVTStyleFillRule {
    id: string;
    kind?: string | string[];
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTStyleFilter;
    color?: MVTStyleValue;
    opacity?: MVTStyleValue;
    opacityScale?: MVTStyleValue;
}

/**
 * Style document.
 */
export interface IMVTStyle {
    version: number;
    name?: string;
    description?: string;
    variables?: Record<string, MVTStyleValue>;
    /** Kinds of rules and whether they are on by default. */
    kinds?: Record<string, boolean>;
    /** Label styles the styles of the rules extend, by name. */
    styles?: Record<string, IMVTStyleLabelStyle>;
    labels?: IMVTStyleLabelRule[];
    lines?: IMVTStyleLineRule[];
    /** Polygons, drawn under the lines. */
    fills?: IMVTStyleFillRule[];
}

export type MVTNameLanguage =
    "latin" | "en" | "local" | string | ((properties: MVTProperties) => string | null | undefined);

/**
 * What the rules are made with.
 * @property {Object} [kinds] - Kinds that are on or off, the style has the defaults.
 * @property {Object} [variables] - Values of the variables, the style has the defaults. An undefined value
 * is the default.
 * @property {number} [scale=1] - Multiplies the sizes of the labels, or the widths of the lines.
 * @property {string | Function} [language="en"] - Language of the "$name" texts, see satelliteLabels.
 * @property {string} [face] - Font face of all the label styles.
 */
export interface IMVTStyleOptions {
    kinds?: Record<string, boolean | undefined>;
    variables?: Record<string, MVTStyleValue>;
    scale?: number;
    language?: MVTNameLanguage;
    face?: string;
}

type NameGetter = (properties: MVTProperties) => string | null | undefined;

/**
 * Returns the function that takes the name of a feature in the language, of the OpenMapTiles name properties.
 * @param {string | Function} [language="en"] - "en" takes the English name, "latin" the name in Latin letters,
 * "local" the name as it is written in the place, any other value is a language code of the name:xx properties.
 * A function returns the name for the feature properties.
 * @returns {Function} -
 */
export function getNameGetter(language?: MVTNameLanguage): NameGetter {
    if (typeof language === "function") {
        return language;
    }

    if (language === "local") {
        return (p) => p.name as string;
    }

    if (language === "latin") {
        return (p) => (p["name:latin"] || p.name_en || p.name) as string;
    }

    if (language && language !== "en") {
        const key = `name:${language}`,
            key2 = `name_${language}`;
        return (p) => (p[key] || p[key2] || p["name:latin"] || p.name) as string;
    }

    return (p) => (p.name_en || p["name:en"] || p["name:latin"] || p.name) as string;
}

interface IContext {
    style: IMVTStyle;
    variables: Record<string, MVTStyleValue>;
    where: string;
}

function fail(ctx: IContext, message: string): never {
    throw new Error(`MVT style${ctx.style.name ? ` "${ctx.style.name}"` : ""}, ${ctx.where}: ${message}`);
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Puts the values of the variables into a value: "@name" strings, in objects and lists too.
 */
function resolve(value: unknown, ctx: IContext): unknown {
    if (typeof value === "string" && value.startsWith("@")) {
        const name = value.slice(1);
        if (!(name in ctx.variables)) {
            fail(ctx, `unknown variable "${name}"`);
        }
        return ctx.variables[name];
    }
    if (Array.isArray(value)) {
        return value.map((v) => resolve(v, ctx));
    }
    if (isObject(value)) {
        const res: Record<string, unknown> = {};
        for (const key of Object.keys(value)) {
            res[key] = resolve(value[key], ctx);
        }
        return res;
    }
    return value;
}

// A property, or the first of "a|b|c" a feature has
function getter(key: string): (p: MVTProperties) => MVTValue | undefined {
    const keys = key.split("|");
    if (keys.length === 1) {
        return (p) => p[key];
    }
    return (p) => {
        for (let i = 0; i < keys.length; i++) {
            const v = p[keys[i]];
            if (v !== undefined && v !== null && v !== "") {
                return v;
            }
        }
        return undefined;
    };
}

const CONDITION_KEYS = ["not", "min", "max", "default", "truthy"];

function compileCondition(key: string, condition: unknown, ctx: IContext): (p: MVTProperties) => boolean {
    const get = getter(key);

    if (Array.isArray(condition)) {
        const set = new Set(condition);
        return (p) => set.has(get(p));
    }

    if (isObject(condition)) {
        const tests: ((p: MVTProperties) => boolean)[] = [];

        for (const k of Object.keys(condition)) {
            if (CONDITION_KEYS.indexOf(k) === -1) {
                fail(ctx, `unknown condition "${k}" of "${key}"`);
            }
        }

        if ("not" in condition) {
            const set = new Set(Array.isArray(condition.not) ? condition.not : [condition.not]);
            tests.push((p) => !set.has(get(p)));
        }

        if ("min" in condition || "max" in condition) {
            const min = (condition.min ?? -Infinity) as number,
                max = (condition.max ?? Infinity) as number,
                def = condition.default;
            if (typeof min !== "number" || typeof max !== "number") {
                fail(ctx, `"min" and "max" of "${key}" are numbers`);
            }
            tests.push((p) => {
                const v = get(p);
                const n = typeof v === "number" ? v : def;
                return typeof n === "number" && n >= min && n <= max;
            });
        }

        if ("truthy" in condition) {
            const truthy = !!condition.truthy;
            tests.push((p) => !!get(p) === truthy);
        }

        return (p) => {
            for (let i = 0; i < tests.length; i++) {
                if (!tests[i](p)) {
                    return false;
                }
            }
            return true;
        };
    }

    return (p) => get(p) === condition;
}

/**
 * Makes the function of a filter of a style document.
 * @param {MVTStyleFilter} filter - Filter, variables are put into it.
 * @param {Object} [variables] - Variables.
 * @returns {Function} - (properties) => boolean
 */
export function compileStyleFilter(
    filter: MVTStyleFilter,
    variables: Record<string, MVTStyleValue> = {}
): (p: MVTProperties) => boolean {
    return compileFilter(filter, { style: { version: 1 }, variables, where: "filter" });
}

function compileFilter(filter: unknown, ctx: IContext): (p: MVTProperties) => boolean {
    if (!isObject(filter)) {
        fail(ctx, "a filter is an object");
    }

    const tests: ((p: MVTProperties) => boolean)[] = [];

    for (const key of Object.keys(filter)) {
        if (key === "any") {
            if (!Array.isArray(filter.any)) {
                fail(ctx, `"any" is a list of filters`);
            }
            const any = filter.any.map((f) => compileFilter(f, ctx));
            tests.push((p) => any.some((t) => t(p)));
        } else {
            tests.push(compileCondition(key, resolve(filter[key], ctx), ctx));
        }
    }

    return (p) => {
        for (let i = 0; i < tests.length; i++) {
            if (!tests[i](p)) {
                return false;
            }
        }
        return true;
    };
}

function compilePriority(priority: unknown, ctx: IContext): number | ((p: MVTProperties) => number) {
    priority = resolve(priority, ctx);

    if (priority === undefined || typeof priority === "number") {
        return (priority as number | undefined) ?? 0;
    }

    if (!isObject(priority)) {
        fail(ctx, "a priority is a number or an object");
    }

    const base = (priority.base as number | undefined) ?? 0;
    const by = (priority.by || []) as IMVTStylePriorityTerm[];

    if (!by.length) {
        return base;
    }

    const terms = by.map((t) => {
        const get = getter(t.property);
        const def = t.default ?? 0;
        if (t.values) {
            const values = t.values;
            return (p: MVTProperties) => {
                const v = get(p);
                const n = v === undefined || v === null ? undefined : values[String(v)];
                return typeof n === "number" ? n : def;
            };
        }
        const factor = t.factor ?? 1;
        return (p: MVTProperties) => {
            const v = get(p);
            return (typeof v === "number" ? v : def) * factor;
        };
    });

    return (p) => {
        let res = base;
        for (let i = 0; i < terms.length; i++) {
            res += terms[i](p);
        }
        return res;
    };
}

/**
 * Multiplies a number or zoom stops.
 */
function scaleValue(value: unknown, k: number): unknown {
    if (k === 1) {
        return value;
    }
    if (typeof value === "number") {
        return value * k;
    }
    if (isObject(value) && Array.isArray(value.stops)) {
        return { ...value, stops: (value.stops as [number, number][]).map(([z, v]) => [z, v * k]) };
    }
    return value;
}

// Style values of a style and the ones it extends, the "if" blocks of all of them after the values
function collectStyle(
    name: string | null,
    style: IMVTStyleLabelStyle,
    ctx: IContext,
    seen: string[]
): { values: Record<string, unknown>; ifs: Record<string, Record<string, unknown>>[] } {
    let values: Record<string, unknown> = {};
    let ifs: Record<string, Record<string, unknown>>[] = [];

    if (style.extends !== undefined) {
        const parentName = style.extends;
        const parent = ctx.style.styles && ctx.style.styles[parentName];
        if (!parent) {
            fail(ctx, `unknown style "${parentName}"`);
        }
        if (seen.indexOf(parentName) !== -1) {
            fail(ctx, `style "${parentName}" extends itself`);
        }
        const res = collectStyle(parentName, parent, ctx, [...seen, parentName]);
        values = res.values;
        ifs = res.ifs;
    }

    for (const key of Object.keys(style)) {
        if (key !== "extends" && key !== "if") {
            values[key] = style[key];
        }
    }

    if (style.if !== undefined) {
        if (!isObject(style.if)) {
            fail(ctx, `"if" of ${name ? `style "${name}"` : "a style"} is an object`);
        }
        ifs.push(style.if as Record<string, Record<string, unknown>>);
    }

    return { values, ifs };
}

function buildStyle(style: unknown, ctx: IContext, options: IMVTStyleOptions): IMVTLabelStyle {
    if (!isObject(style)) {
        fail(ctx, "a label style is an object");
    }

    const { values, ifs } = collectStyle(null, style as IMVTStyleLabelStyle, ctx, []);

    for (const block of ifs) {
        for (const variable of Object.keys(block)) {
            if (!(variable in ctx.variables)) {
                fail(ctx, `unknown variable "${variable}" of "if"`);
            }
            if (ctx.variables[variable]) {
                Object.assign(values, block[variable]);
            }
        }
    }

    const res = resolve(values, ctx) as Record<string, unknown>;

    if (res.size !== undefined) {
        res.size = scaleValue(res.size, options.scale ?? 1);
    }

    if (options.face) {
        res.face = options.face;
    }

    return res as IMVTLabelStyle;
}

function compileLabel(label: unknown, ctx: IContext, options: IMVTStyleOptions): IMVTLabelRule["label"] {
    if (label === undefined) {
        return buildStyle({}, ctx, options);
    }

    if (isObject(label) && "variants" in label) {
        if (!Array.isArray(label.variants) || !label.variants.length) {
            fail(ctx, `"variants" is a list of { when, style }`);
        }

        // One style object for a variant: the layer keeps what it makes of a style by the object
        const variants = (label.variants as { when?: MVTStyleFilter; style: unknown }[]).map((v) => ({
            when: v.when ? compileFilter(v.when, ctx) : null,
            style: buildStyle(v.style, ctx, options)
        }));

        const last = variants[variants.length - 1].style;

        return (p: MVTProperties) => {
            for (let i = 0; i < variants.length; i++) {
                const v = variants[i];
                if (!v.when || v.when(p)) {
                    return v.style;
                }
            }
            return last;
        };
    }

    return buildStyle(label, ctx, options);
}

function compileDistance(distance: unknown, ctx: IContext): IMVTLabelRule["maxCenterDistance"] {
    distance = resolve(distance, ctx);

    if (distance === null) {
        return Infinity;
    }

    if (typeof distance === "number") {
        return distance;
    }

    if (isObject(distance) && Array.isArray(distance.pitch) && distance.pitch.length) {
        const steps = (distance.pitch as [number, number | null][]).map(([pitch, d]) => [
            pitch,
            d === null ? Infinity : d
        ]);
        return (pitch: number) => {
            let res = steps[0][1];
            for (let i = 1; i < steps.length; i++) {
                if (pitch >= steps[i][0]) {
                    res = steps[i][1];
                }
            }
            return res;
        };
    }

    fail(ctx, `"maxCenterDistance" is a number, null or { pitch: [[pitch, distance], ...] }`);
}

function createContext(style: IMVTStyle, options: IMVTStyleOptions): IContext {
    if (!style || typeof style !== "object" || style.version !== 1) {
        throw new Error("MVT style: a style document of version 1 is expected");
    }

    const variables: Record<string, MVTStyleValue> = { ...(style.variables || {}) };
    const given = options.variables || {};

    for (const key of Object.keys(given)) {
        if (given[key] !== undefined) {
            variables[key] = given[key];
        }
    }

    return { style, variables, where: "" };
}

function isOn(kind: string | string[] | undefined, style: IMVTStyle, options: IMVTStyleOptions): boolean {
    if (kind === undefined) {
        return true;
    }
    const kinds = Array.isArray(kind) ? kind : [kind];
    for (const k of kinds) {
        const on = (options.kinds && options.kinds[k]) ?? (style.kinds && style.kinds[k]) ?? true;
        if (!on) {
            return false;
        }
    }
    return true;
}

/**
 * Makes the label rules of a style document.
 * @param {IMVTStyle} style - Style document.
 * @param {IMVTStyleOptions} [options] - Kinds, variables, the size scale, the names language and the face.
 * @returns {Array.<IMVTLabelRule>} - Rules of the kinds that are on, in the order of the style.
 */
export function labelRulesFromStyle(style: IMVTStyle, options: IMVTStyleOptions = {}): IMVTLabelRule[] {
    const ctx = createContext(style, options);
    const name = getNameGetter(options.language);
    const rules: IMVTLabelRule[] = [];

    for (const r of style.labels || []) {
        if (!isOn(r.kind, style, options)) {
            continue;
        }

        ctx.where = `label rule "${r.id}"`;

        const rule: IMVTLabelRule = {
            id: r.id,
            layer: r.layer
        };

        if (r.minZoom !== undefined) {
            rule.minZoom = r.minZoom;
        }
        if (r.maxZoom !== undefined) {
            rule.maxZoom = r.maxZoom;
        }
        if (r.placement !== undefined) {
            rule.placement = r.placement;
        }
        if (r.spacing !== undefined) {
            rule.spacing = r.spacing;
        }
        if (r.maxAngle !== undefined) {
            rule.maxAngle = r.maxAngle;
        }
        if (r.maxCenterDistance !== undefined) {
            rule.maxCenterDistance = compileDistance(r.maxCenterDistance, ctx);
        }
        if (r.filter !== undefined) {
            rule.filter = compileFilter(r.filter, ctx);
        }

        rule.text = r.text === undefined || r.text === "$name" ? name : r.text;
        rule.priority = compilePriority(r.priority, ctx);
        rule.label = compileLabel(r.label, ctx, options);

        rules.push(rule);
    }

    return rules;
}

// The opacity of a line or a fill rule, multiplied by its opacityScale
function compileOpacity(r: IMVTStyleLineRule | IMVTStyleFillRule, ctx: IContext): MVTZoomValue {
    const k = r.opacityScale === undefined ? 1 : (resolve(r.opacityScale, ctx) as number);
    if (typeof k !== "number") {
        fail(ctx, `"opacityScale" is a number`);
    }
    return scaleValue(resolve(r.opacity, ctx), k) as MVTZoomValue;
}

/**
 * Makes the line rules of a style document.
 * @param {IMVTStyle} style - Style document.
 * @param {IMVTStyleOptions} [options] - Kinds, variables and the width scale.
 * @returns {Array.<IMVTLineRule>} - Rules of the kinds that are on, in the drawing order.
 */
export function lineRulesFromStyle(style: IMVTStyle, options: IMVTStyleOptions = {}): IMVTLineRule[] {
    const ctx = createContext(style, options);
    const rules: IMVTLineRule[] = [];

    for (const r of style.lines || []) {
        if (!isOn(r.kind, style, options)) {
            continue;
        }

        ctx.where = `line rule "${r.id}"`;

        const rule: IMVTLineRule = {
            id: r.id,
            layer: r.layer
        };

        if (r.minZoom !== undefined) {
            rule.minZoom = r.minZoom;
        }
        if (r.maxZoom !== undefined) {
            rule.maxZoom = r.maxZoom;
        }
        if (r.filter !== undefined) {
            rule.filter = compileFilter(r.filter, ctx);
        }
        if (r.color !== undefined) {
            rule.color = resolve(r.color, ctx) as IMVTLineRule["color"];
        }
        if (r.opacity !== undefined) {
            rule.opacity = compileOpacity(r, ctx);
        }
        if (r.width !== undefined) {
            rule.width = scaleValue(resolve(r.width, ctx), options.scale ?? 1) as MVTZoomValue;
        }
        if (r.dash !== undefined) {
            rule.dash = resolve(r.dash, ctx) as [number, number];
        }

        rules.push(rule);
    }

    return rules;
}

/**
 * Makes the fill rules of a style document.
 * @param {IMVTStyle} style - Style document.
 * @param {IMVTStyleOptions} [options] - Kinds and variables.
 * @returns {Array.<IMVTFillRule>} - Rules of the kinds that are on, in the drawing order.
 */
export function fillRulesFromStyle(style: IMVTStyle, options: IMVTStyleOptions = {}): IMVTFillRule[] {
    const ctx = createContext(style, options);
    const rules: IMVTFillRule[] = [];

    for (const r of style.fills || []) {
        if (!isOn(r.kind, style, options)) {
            continue;
        }

        ctx.where = `fill rule "${r.id}"`;

        const rule: IMVTFillRule = {
            id: r.id,
            layer: r.layer
        };

        if (r.minZoom !== undefined) {
            rule.minZoom = r.minZoom;
        }
        if (r.maxZoom !== undefined) {
            rule.maxZoom = r.maxZoom;
        }
        if (r.filter !== undefined) {
            rule.filter = compileFilter(r.filter, ctx);
        }
        if (r.color !== undefined) {
            rule.color = resolve(r.color, ctx) as IMVTFillRule["color"];
        }
        if (r.opacity !== undefined) {
            rule.opacity = compileOpacity(r, ctx);
        }

        rules.push(rule);
    }

    return rules;
}
