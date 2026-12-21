/**
 * Style overrides of the sandbox style editor: what is changed in the rules of a preset, by the rule id,
 * and how the changes are put into the rules. Plain data, so it can be kept and copied as JSON:
 *
 * {
 *     fills: { "water-area": { color: "#204060", opacity: 0.5, maxZoom: 14 } },
 *     lines: { "road-major": { color: "#ffcc00", width: { stops: [[5, 1], [12, 3]], base: 1.4 }, dash: [4, 2] } },
 *     labels: { city: { style: { color: "#ffeeaa", haloWidth: 2 }, sizeScale: 1.2, sizes: { "2:10.5 4:12": 14 } } }
 * }
 *
 * A fill or a line rule has its values in the rule, they are replaced. A label rule has a style, or a function that gives
 * a style for a feature: countries of different ranks have different sizes. The style values of the override
 * are put into every style of the rule, and the sizes are set by the size the style had, its signature.
 */

/**
 * Returns the value between zoom stops, as the layer takes it.
 * @param {number} zoom - Style zoom.
 * @param {Array.<[number, number]>} stops - [zoom, value] pairs in ascending zoom order.
 * @param {number} [base=1] - 1 is linear, above 1 the value grows faster at higher zooms.
 * @returns {number} -
 */
export function interpolateStops(zoom, stops, base = 1) {
    const n = stops.length;

    if (!n) {
        return NaN;
    }

    if (zoom <= stops[0][0]) {
        return stops[0][1];
    }

    if (zoom >= stops[n - 1][0]) {
        return stops[n - 1][1];
    }

    let i = 1;
    while (zoom >= stops[i][0]) {
        i++;
    }

    const z0 = stops[i - 1][0],
        z1 = stops[i][0],
        v0 = stops[i - 1][1],
        v1 = stops[i][1];

    const d = z1 - z0,
        p = zoom - z0;

    const t = d === 0 ? 0 : base === 1 ? p / d : (Math.pow(base, p) - 1) / (Math.pow(base, d) - 1);

    return v0 + (v1 - v0) * t;
}

export const isStops = (value) => !!value && typeof value === "object" && Array.isArray(value.stops);

/**
 * Returns a number, zoom stops or a function at the zoom.
 * @param {number | Object | Function | undefined} value - Value of a rule or a style.
 * @param {number} zoom - Style zoom.
 * @param {number} def - Result when there is no value.
 * @returns {number} -
 */
export function evaluateZoomValue(value, zoom, def) {
    if (typeof value === "number") {
        return value;
    }
    if (isStops(value)) {
        return interpolateStops(zoom, value.stops, value.base);
    }
    if (typeof value === "function") {
        const res = value({}, zoom);
        return typeof res === "number" ? res : def;
    }
    return def;
}

/**
 * Multiplies a number, zoom stops or a function.
 * @param {number | Object | Function | undefined} value - Value.
 * @param {number} k - Multiplier.
 * @param {number} def - The value when there is none.
 * @returns {number | Object | Function} -
 */
export function scaleZoomValue(value, k, def) {
    if (k === 1 && value !== undefined) {
        return value;
    }
    if (typeof value === "number") {
        return value * k;
    }
    if (isStops(value)) {
        return { ...value, stops: value.stops.map(([z, v]) => [z, v * k]) };
    }
    if (typeof value === "function") {
        return (properties, zoom) => value(properties, zoom) * k;
    }
    return def * k;
}

/**
 * Tells a size from another one: sizes of a rule are known by what they were in the preset.
 * @param {number | Object | Function | undefined} size - Style size.
 * @returns {string} -
 */
export function sizeSignature(size) {
    if (typeof size === "number") {
        return String(size);
    }
    if (isStops(size)) {
        return size.stops.map(([z, v]) => `${z}:${v}`).join(" ");
    }
    return typeof size === "function" ? "function" : "default";
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const toHex = (v) =>
    Math.round(clamp01(v) * 255)
        .toString(16)
        .padStart(2, "0");

/**
 * Takes a color apart for a color input and an opacity slider.
 * @param {string | number[] | undefined} color - Css color (hex, rgb(), rgba()) or [r, g, b, a] in 0..1.
 * @param {string} [def="#ffffff"] - Color taken when the color isn't one of these.
 * @returns {{hex: string, alpha: number}} -
 */
export function parseColor(color, def = "#ffffff") {
    if (Array.isArray(color)) {
        return { hex: `#${toHex(color[0])}${toHex(color[1])}${toHex(color[2])}`, alpha: clamp01(color[3] ?? 1) };
    }

    if (typeof color === "string") {
        const c = color.trim().toLowerCase();

        let m = /^#([0-9a-f]{3,8})$/.exec(c);
        if (m) {
            let h = m[1];
            if (h.length === 3 || h.length === 4) {
                h = h
                    .split("")
                    .map((ch) => ch + ch)
                    .join("");
            }
            if (h.length === 6 || h.length === 8) {
                return { hex: `#${h.slice(0, 6)}`, alpha: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
            }
        }

        m = /^rgba?\(([^)]+)\)$/.exec(c);
        if (m) {
            const p = m[1].split(/[\s,/]+/).filter(Boolean);
            if (p.length >= 3) {
                const ch = (s) => (s.endsWith("%") ? parseFloat(s) / 100 : parseFloat(s) / 255);
                const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
                if (![ch(p[0]), ch(p[1]), ch(p[2]), a].some(Number.isNaN)) {
                    return { hex: `#${toHex(ch(p[0]))}${toHex(ch(p[1]))}${toHex(ch(p[2]))}`, alpha: clamp01(a) };
                }
            }
        }
    }

    return color === def ? { hex: "#ffffff", alpha: 1 } : parseColor(def, def);
}

/**
 * Makes a css color of a color input value and an opacity.
 * @param {string} hex - "#rrggbb".
 * @param {number} [alpha=1] - Opacity.
 * @returns {string} - The hex color, or rgba() when it isn't opaque.
 */
export function formatColor(hex, alpha = 1) {
    if (alpha >= 1) {
        return hex;
    }
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(clamp01(alpha) * 100) / 100})`;
}

// A limit of a rule that is taken away is null in the override
function setLimit(rule, key, value) {
    if (value === null) {
        delete rule[key];
    } else if (value !== undefined) {
        rule[key] = value;
    }
}

const LINE_KEYS = ["color", "opacity", "width"];

/**
 * Puts the overrides into line rules.
 * @param {Object[]} rules - Line rules of a preset.
 * @param {Object} [overrides] - Overrides by the rule id.
 * @returns {Object[]} - New rules, without the hidden ones.
 */
export function applyLineOverrides(rules, overrides = {}) {
    const res = [];

    for (let i = 0; i < rules.length; i++) {
        const o = overrides[rules[i].id];

        if (!o) {
            res.push(rules[i]);
            continue;
        }

        if (o.hidden) {
            continue;
        }

        const rule = { ...rules[i] };

        for (const key of LINE_KEYS) {
            if (o[key] !== undefined) {
                rule[key] = o[key];
            }
        }

        // No dash is a solid line
        setLimit(rule, "dash", o.dash);
        setLimit(rule, "minZoom", o.minZoom);
        setLimit(rule, "maxZoom", o.maxZoom);

        res.push(rule);
    }

    return res;
}

const FILL_KEYS = ["color", "opacity"];

/**
 * Puts the overrides into fill rules.
 * @param {Object[]} rules - Fill rules of a preset.
 * @param {Object} [overrides] - Overrides by the rule id.
 * @returns {Object[]} - New rules, without the hidden ones.
 */
export function applyFillOverrides(rules, overrides = {}) {
    const res = [];

    for (let i = 0; i < rules.length; i++) {
        const o = overrides[rules[i].id];

        if (!o) {
            res.push(rules[i]);
            continue;
        }

        if (o.hidden) {
            continue;
        }

        const rule = { ...rules[i] };

        for (const key of FILL_KEYS) {
            if (o[key] !== undefined) {
                rule[key] = o[key];
            }
        }

        setLimit(rule, "minZoom", o.minZoom);
        setLimit(rule, "maxZoom", o.maxZoom);

        res.push(rule);
    }

    return res;
}

const EMPTY_STYLE = {};

/**
 * Puts the overrides into label rules. A rule that isn't changed is wrapped too, so its sizes are told.
 * @param {Object[]} rules - Label rules of a preset.
 * @param {Object} [overrides] - Overrides by the rule id.
 * @param {Function} [onVariant] - Called with the rule id, the size signature, the style of the preset
 * and a feature text when a style of a rule is first seen: a rule gives its styles for features.
 * @returns {Object[]} - New rules, without the hidden ones.
 */
export function applyLabelOverrides(rules, overrides = {}, onVariant) {
    const res = [];

    for (let i = 0; i < rules.length; i++) {
        const base = rules[i];
        const o = overrides[base.id] || {};

        const getText = (p, z) => {
            const t = typeof base.text === "function" ? base.text(p, z) : p[base.text || "name"];
            return t == null ? "" : String(t);
        };

        // The layer keeps what it makes of a style by the style object: one object for a style of the preset
        const styles = new Map();

        const restyle = (style, properties, zoom) => {
            let s = styles.get(style);

            if (!s) {
                const signature = sizeSignature(style.size);

                if (onVariant) {
                    onVariant(base.id, signature, style, properties ? getText(properties, zoom) : "");
                }

                const size = o.sizes && o.sizes[signature] !== undefined ? o.sizes[signature] : style.size;

                s = { ...style, ...o.style };

                if (size !== undefined || (o.sizeScale ?? 1) !== 1) {
                    s.size = scaleZoomValue(size, o.sizeScale ?? 1, 14);
                }

                if ((o.opacityScale ?? 1) !== 1) {
                    s.opacity = scaleZoomValue(style.opacity, o.opacityScale, 1);
                }

                styles.set(style, s);
            }

            return s;
        };

        // A plain style is known at once
        if (typeof base.label !== "function") {
            restyle(base.label || EMPTY_STYLE, null, 0);
        }

        if (o.hidden) {
            continue;
        }

        const rule = {
            ...base,
            label:
                typeof base.label === "function"
                    ? (properties, zoom) => restyle(base.label(properties, zoom) || EMPTY_STYLE, properties, zoom)
                    : restyle(base.label || EMPTY_STYLE, null, 0)
        };

        setLimit(rule, "minZoom", o.minZoom);
        setLimit(rule, "maxZoom", o.maxZoom);

        if (o.spacing !== undefined) {
            rule.spacing = o.spacing;
        }

        res.push(rule);
    }

    return res;
}

/** Kinds of rules the overrides are kept for, in the drawing order. */
export const OVERRIDE_KINDS = ["fills", "lines", "labels"];

function isEmptyObject(o) {
    return !o || (typeof o === "object" && !Array.isArray(o) && Object.keys(o).length === 0);
}

/**
 * Removes what changes nothing from the overrides: values that aren't set and empty objects.
 * @param {Object} overrides - { fills, lines, labels }.
 * @returns {Object} - New overrides.
 */
export function cleanOverrides(overrides) {
    const res = {};

    for (const kind of OVERRIDE_KINDS) {
        const rules = (overrides && overrides[kind]) || {};
        const out = {};

        for (const id of Object.keys(rules)) {
            const o = {};

            for (const key of Object.keys(rules[id] || {})) {
                const v = rules[id][key];
                if (v === undefined || v === false || ((key === "style" || key === "sizes") && isEmptyObject(v))) {
                    continue;
                }
                if ((key === "sizeScale" || key === "opacityScale") && v === 1) {
                    continue;
                }
                if (key === "style" || key === "sizes") {
                    const inner = {};
                    for (const k of Object.keys(v)) {
                        if (v[k] !== undefined) {
                            inner[k] = v[k];
                        }
                    }
                    if (isEmptyObject(inner)) {
                        continue;
                    }
                    o[key] = inner;
                } else {
                    o[key] = v;
                }
            }

            if (!isEmptyObject(o)) {
                out[id] = o;
            }
        }

        if (!isEmptyObject(out)) {
            res[kind] = out;
        }
    }

    return res;
}
