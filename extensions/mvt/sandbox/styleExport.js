import { scaleZoomValue, sizeSignature } from "./styleOverrides.js";

/**
 * Export of the sandbox style editor: the style document the rules are made of (src/presets/satellite.json),
 * with what is changed in the editor put into it, so the file can take the place of the one of the presets.
 *
 * const style = styleWithOverrides(SATELLITE_STYLE, editor.getOverrides(), { labelRulesFromStyle });
 * const text = formatStyle(style);
 *
 * A changed rule has the values of the editor instead of the variables and the shared styles of the document,
 * the rules that aren't changed stay as they are. A hidden rule isn't in the document. The changes of the
 * label styles go into the style of the rule, or into all the styles of its variants, never into the shared
 * styles of "styles": the other rules that extend them stay the same.
 */

const round = (v) => Math.round(v * 1e6) / 1e6;

// Numbers and zoom stops made by multiplying, without 0.30000000000000004
function roundValue(value) {
    if (typeof value === "number") {
        return round(value);
    }
    if (value && typeof value === "object" && Array.isArray(value.stops)) {
        return { ...value, stops: value.stops.map(([z, v]) => [z, round(v)]) };
    }
    return value;
}

// A limit that is taken away is null in the overrides
function setLimit(rule, key, value) {
    if (value === null) {
        delete rule[key];
    } else if (value !== undefined) {
        rule[key] = value;
    }
}

// Variables of the "if" blocks of the style, and of the styles it extends, that set the key
function ifVariables(style, key, styles) {
    const res = [];
    const seen = new Set();

    let s = style;
    while (s) {
        if (s.if) {
            for (const variable of Object.keys(s.if)) {
                if (s.if[variable] && key in s.if[variable] && res.indexOf(variable) === -1) {
                    res.push(variable);
                }
            }
        }
        if (s.extends === undefined || seen.has(s.extends)) {
            break;
        }
        seen.add(s.extends);
        s = styles[s.extends];
    }

    return res;
}

// Sets a style value. The "if" blocks are put after the values: where one of them sets the key too, the style
// has it in its own "if" block, which is the last one.
function setStyleValue(style, key, value, styles) {
    style[key] = value;

    for (const variable of ifVariables(style, key, styles)) {
        style.if = { ...style.if, [variable]: { ...(style.if && style.if[variable]), [key]: value } };
    }
}

/**
 * Returns the style document with the overrides of the style editor put into it.
 * @param {Object} style - Style document the rules of the editor are made of, it isn't changed.
 * @param {Object} [overrides] - What is changed: { fills, lines, labels } by the rule id, see styleOverrides.js.
 * @param {Object} options -
 * @param {Function} options.labelRulesFromStyle - labelRulesFromStyle of the extension: the sizes of the label
 * styles are told by what they are in the rules.
 * @param {Object} [options.variables] - Variables the rules of the editor are made with.
 * @param {number} [options.scale=1] - Scale the rules of the editor are made with: the document gets the values
 * the scale makes the ones of the editor of.
 * @returns {Object} - New style document.
 */
export function styleWithOverrides(style, overrides = {}, options) {
    const doc = JSON.parse(JSON.stringify(style));
    const styles = doc.styles || {};
    const scale = options.scale ?? 1;

    const variables = { ...(doc.variables || {}) };
    for (const [key, value] of Object.entries(options.variables || {})) {
        if (value !== undefined) {
            variables[key] = value;
        }
    }

    const variable = (v) => (typeof v === "string" && v.startsWith("@") ? variables[v.slice(1)] : v);

    // A label style as the rules have it: the values of the styles it extends, the variables and the scale
    const build = (labelStyle) =>
        options.labelRulesFromStyle(
            { ...style, kinds: {}, labels: [{ id: "export", layer: "export", label: labelStyle }], lines: [] },
            { variables: options.variables, scale }
        )[0].label;

    const fills = (overrides && overrides.fills) || {};
    const lines = (overrides && overrides.lines) || {};
    const labels = (overrides && overrides.labels) || {};

    // The opacity of a fill or a line rule is multiplied, by a variable mostly: the document has the one it makes
    const setOpacity = (rule, opacity) => {
        const k = rule.opacityScale === undefined ? 1 : variable(rule.opacityScale);
        if (typeof k === "number" && k !== 0) {
            rule.opacity = roundValue(scaleZoomValue(opacity, 1 / k, 1));
        } else {
            delete rule.opacityScale;
            rule.opacity = opacity;
        }
    };

    if (doc.fills) {
        doc.fills = doc.fills.filter((rule) => {
            const o = fills[rule.id];

            if (!o) {
                return true;
            }
            if (o.hidden) {
                return false;
            }

            if (o.color !== undefined) {
                rule.color = o.color;
            }

            if (o.opacity !== undefined) {
                setOpacity(rule, o.opacity);
            }

            setLimit(rule, "minZoom", o.minZoom);
            setLimit(rule, "maxZoom", o.maxZoom);

            return true;
        });
    }

    doc.lines = (doc.lines || []).filter((rule) => {
        const o = lines[rule.id];

        if (!o) {
            return true;
        }
        if (o.hidden) {
            return false;
        }

        if (o.color !== undefined) {
            rule.color = o.color;
        }

        if (o.width !== undefined) {
            rule.width = roundValue(scaleZoomValue(o.width, 1 / scale, 1));
        }

        if (o.opacity !== undefined) {
            setOpacity(rule, o.opacity);
        }

        // No dash is a solid line
        setLimit(rule, "dash", o.dash);
        setLimit(rule, "minZoom", o.minZoom);
        setLimit(rule, "maxZoom", o.maxZoom);

        return true;
    });

    doc.labels = (doc.labels || []).filter((rule) => {
        const o = labels[rule.id];

        if (!o) {
            return true;
        }
        if (o.hidden) {
            return false;
        }

        const sizeScale = o.sizeScale ?? 1,
            opacityScale = o.opacityScale ?? 1;

        const restyle = (labelStyle) => {
            const built = build(labelStyle);

            for (const key of Object.keys(o.style || {})) {
                setStyleValue(labelStyle, key, o.style[key], styles);
            }

            // Sizes of the editor are known by the size the style has in the rules
            const signature = sizeSignature(built.size);
            const sized = o.sizes && o.sizes[signature] !== undefined;

            if (sized || sizeScale !== 1) {
                const size = scaleZoomValue(sized ? o.sizes[signature] : built.size, sizeScale, 14);
                setStyleValue(labelStyle, "size", roundValue(scaleZoomValue(size, 1 / scale, 14)), styles);
            }

            if (opacityScale !== 1) {
                setStyleValue(
                    labelStyle,
                    "opacity",
                    roundValue(scaleZoomValue(built.opacity, opacityScale, 1)),
                    styles
                );
            }
        };

        if (rule.label && Array.isArray(rule.label.variants)) {
            for (const v of rule.label.variants) {
                if (!v.style) {
                    v.style = {};
                }
                restyle(v.style);
            }
        } else {
            if (!rule.label) {
                rule.label = {};
            }
            restyle(rule.label);
        }

        setLimit(rule, "minZoom", o.minZoom);
        setLimit(rule, "maxZoom", o.maxZoom);

        if (o.spacing !== undefined) {
            rule.spacing = o.spacing;
        }

        return true;
    });

    return doc;
}

const INDENT = "    ",
    WIDTH = 120;

const isPlain = (v) => v === null || typeof v !== "object";

// The value on one line: values and lists of them, an object never
function inline(value) {
    if (isPlain(value)) {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        const items = value.map(inline);
        return items.some((item) => item === null) ? null : `[${items.join(", ")}]`;
    }
    return null;
}

// Rows of lists, as zoom stops, are put one under another
const isMatrix = (list) => list.length > 1 && list.every((v) => Array.isArray(v) && v.length > 1);

function print(value, indent, head, tail) {
    if (isPlain(value)) {
        return JSON.stringify(value);
    }

    const inner = indent + INDENT;

    if (Array.isArray(value)) {
        if (!value.length) {
            return "[]";
        }

        const line = inline(value);
        if (line !== null && !isMatrix(value) && head.length + line.length + tail.length <= WIDTH) {
            return line;
        }

        const items = value.map((v, i) => inner + print(v, inner, inner, i < value.length - 1 ? "," : ""));
        return `[\n${items.join(",\n")}\n${indent}]`;
    }

    const keys = Object.keys(value).filter((key) => value[key] !== undefined);
    if (!keys.length) {
        return "{}";
    }

    const items = keys.map((key, i) => {
        const h = `${inner}${JSON.stringify(key)}: `;
        return h + print(value[key], inner, h, i < keys.length - 1 ? "," : "");
    });
    return `{\n${items.join(",\n")}\n${indent}}`;
}

/**
 * Makes the text of a style document, as the formatter of the repository makes the JSON files: an object
 * on lines of its own, a list on one line when it fits, zoom stops one under another.
 * @param {Object} style - Style document.
 * @returns {string} -
 */
export function formatStyle(style) {
    return `${print(style, "", "", "")}\n`;
}
