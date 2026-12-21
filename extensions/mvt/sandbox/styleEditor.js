import {
    applyFillOverrides,
    applyLabelOverrides,
    applyLineOverrides,
    cleanOverrides,
    evaluateZoomValue,
    formatColor,
    isStops,
    OVERRIDE_KINDS,
    parseColor
} from "./styleOverrides.js";

/**
 * Style editor of the sandbox: a panel with the fill, line and label rules of the presets, where the colors,
 * widths, sizes and the like of a rule are changed and seen at once. What is changed is kept apart from
 * the rules, as overrides by the rule id (see styleOverrides.js): they stay when the page is loaded again,
 * and are shown as JSON to take them away. The export saves the style file of the presets with them
 * (see styleExport.js).
 *
 * const editor = createStyleEditor({ container, getZoom, onChange: (kind) => ... });
 * layer.setFillRules(editor.fills(satelliteFills()));
 * layer.setLineRules(editor.lines(satelliteLines()));
 * layer.setLabelRules(editor.labels(satelliteLabels()));
 *
 * With all the rules of a preset given too, the rules of the kinds that are off are listed and changed as well:
 * layer.setLineRules(editor.lines(satelliteLines({ maritimeBorders: false }), satelliteLines({ maritimeBorders: true })));
 */

const CSS = `
.mvt-se { box-sizing: border-box; font: 12px/1.4 sans-serif; color: #eee; background: rgba(20, 24, 30, 0.92);
    border-radius: 6px; display: flex; flex-direction: column; overflow: hidden; }
.mvt-se[hidden] { display: none; }
.mvt-se * { box-sizing: border-box; }
.mvt-se-head { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.15); }
.mvt-se-head b { flex: 1; font-size: 13px; }
.mvt-se-zoom { font-family: monospace; color: #9fd3ff; }
.mvt-se button { font: inherit; color: #ddd; background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 3px; padding: 1px 6px; cursor: pointer; }
.mvt-se button:hover { background: rgba(255, 255, 255, 0.2); }
.mvt-se-body { overflow-y: auto; padding: 2px 0 8px; }
.mvt-se-section { padding: 8px 10px 3px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #9aa4b1; }
.mvt-se-rule-head { display: flex; align-items: center; gap: 6px; padding: 3px 10px; cursor: pointer; user-select: none; }
.mvt-se-rule-head:hover { background: rgba(255, 255, 255, 0.07); }
.mvt-se-arrow { width: 9px; color: #9aa4b1; }
.mvt-se-swatch { width: 12px; height: 12px; border-radius: 2px; border: 1px solid rgba(255, 255, 255, 0.4); }
.mvt-se-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mvt-se-hidden .mvt-se-name { opacity: 0.45; text-decoration: line-through; }
.mvt-se-off .mvt-se-name { opacity: 0.55; }
.mvt-se-off-tag { display: none; font-size: 10px; color: #9aa4b1; border: 1px solid rgba(255, 255, 255, 0.25);
    border-radius: 3px; padding: 0 3px; }
.mvt-se-off .mvt-se-off-tag { display: inline; }
.mvt-se-mod { color: #ffd27f; visibility: hidden; }
.mvt-se-modified .mvt-se-mod { visibility: visible; }
.mvt-se-rule-reset { visibility: hidden; }
.mvt-se-modified .mvt-se-rule-reset { visibility: visible; }
.mvt-se-rule-body { padding: 4px 10px 8px 25px; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
.mvt-se-field { display: flex; align-items: flex-start; gap: 6px; margin: 3px 0; }
.mvt-se-label { width: 74px; flex: none; color: #b9c2cd; padding-top: 2px; }
.mvt-se-control { flex: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; }
.mvt-se input[type="number"] { width: 58px; font: inherit; color: #fff; background: rgba(0, 0, 0, 0.35);
    border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 3px; padding: 1px 3px; }
.mvt-se input[type="color"] { width: 30px; height: 20px; padding: 0; border: 1px solid rgba(255, 255, 255, 0.3); background: none; }
.mvt-se input[type="range"] { width: 80px; }
.mvt-se select { font: inherit; }
.mvt-se-stops { display: grid; grid-template-columns: 58px 58px 22px; gap: 2px 4px; align-items: center; width: 100%; }
.mvt-se-stops button { padding: 0; }
.mvt-se-stops-head { color: #8b95a1; font-size: 11px; }
.mvt-se-now { color: #9fd3ff; font-family: monospace; font-size: 11px; }
.mvt-se-note { color: #8b95a1; font-style: italic; }
.mvt-se-sub { margin: 6px 0 2px; color: #9aa4b1; }
.mvt-se-json { padding: 8px 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.15); }
.mvt-se-json textarea { width: 100%; height: 160px; font: 11px/1.3 monospace; color: #dfe; background: rgba(0, 0, 0, 0.4);
    border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 3px; resize: vertical; }
.mvt-se-json-row { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
.mvt-se-error { color: #ff9a9a; }
`;

// What a label style has when the style doesn't say
const LABEL_DEFAULTS = {
    color: "#ffffff",
    haloColor: "rgba(0,0,0,0.75)",
    haloWidth: 1.25,
    haloBlur: 0.5,
    weight: "regular",
    italic: false,
    textTransform: "none",
    letterSpacing: 0
};

function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
        for (const key of Object.keys(attrs)) {
            const v = attrs[key];
            if (key === "class") {
                el.className = v;
            } else if (key.startsWith("on")) {
                el.addEventListener(key.slice(2), v);
            } else if (v !== undefined && v !== false) {
                el.setAttribute(key, v === true ? "" : v);
            }
        }
    }
    for (const child of children.flat(Infinity)) {
        if (child != null) {
            el.append(child);
        }
    }
    return el;
}

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

const emptyOverrides = () => ({ fills: {}, lines: {}, labels: {} });

const round = (v, digits = 2) => {
    const k = Math.pow(10, digits);
    return Math.round(v * k) / k;
};

const field = (label, ...controls) =>
    h(
        "div",
        { class: "mvt-se-field" },
        h("span", { class: "mvt-se-label" }, label),
        h("div", { class: "mvt-se-control" }, controls)
    );

/**
 * Creates the style editor.
 * @param {Object} options -
 * @param {HTMLElement} [options.container] - Element the panel is put into.
 * @param {Function} [options.getZoom] - Returns the style zoom of the view, for the values that depend on it.
 * @param {Function} [options.onChange] - Called with "fills", "lines" or "labels" when the rules of that kind
 * have to be set again: editor.fills(rules), editor.lines(rules) and editor.labels(rules) give them.
 * @param {boolean} [options.closable=true] - The panel has a close button.
 * @param {Function} [options.onToggle] - Called with true when the panel is opened and false when it is closed.
 * @param {string | null} [options.storageKey="og-mvt-style"] - localStorage key the overrides are kept by, null keeps nothing.
 * @param {Function} [options.exportStyle] - Takes the overrides and returns the text of the style file with them,
 * see styleExport.js: the panel has a button that saves the file.
 * @param {string} [options.exportName="style.json"] - Name of the file that is saved.
 * @returns {Object} - The editor.
 */
export function createStyleEditor(options = {}) {
    const getZoom = options.getZoom || (() => 0);
    const storageKey = options.storageKey === undefined ? "og-mvt-style" : options.storageKey;

    let overrides = emptyOverrides();

    // Rules of the presets, as they were given last
    const base = { fills: [], lines: [], labels: [] };

    // Kinds of rules the page takes of the editor: an editor of lines and names isn't told about fills
    const used = new Set();

    // Ids of the rules the page draws, by the kind of rules; null when the page gave only the rules it draws.
    // The other ones are of the kinds that are off on the page: they are listed dimmed and are changed all the same.
    const drawn = { fills: null, lines: null, labels: null };

    // Styles of the label rules seen so far: by the rule id, a map of the size signature to { style, sample }
    const variants = {};

    const expanded = new Set();

    // Rows of the rules by "kind:id": { root, body, update(), render(), refreshers }
    const rows = new Map();

    let listSignature = "";

    if (!document.getElementById("mvt-se-style")) {
        document.head.append(h("style", { id: "mvt-se-style" }, CSS));
    }

    // Storage

    function load() {
        if (!storageKey) {
            return;
        }
        try {
            const text = window.localStorage.getItem(storageKey);
            if (text) {
                setData(JSON.parse(text));
            }
        } catch (e) {
            // A private window, or what is kept is broken: the presets are shown as they are
        }
    }

    function save() {
        if (!storageKey) {
            return;
        }
        try {
            const clean = cleanOverrides(overrides);
            if (Object.keys(clean).length) {
                window.localStorage.setItem(storageKey, JSON.stringify(clean));
            } else {
                window.localStorage.removeItem(storageKey);
            }
        } catch (e) {
            // Not kept then
        }
    }

    function setData(data) {
        overrides = { ...emptyOverrides(), ...cleanOverrides(data) };
    }

    // Applying

    const pending = { fills: 0, lines: 0, labels: 0 };

    function schedule(kind) {
        if (pending[kind] || !options.onChange) {
            return;
        }
        // Lines are set again in a frame, labels are made again of the tiles and fills are drawn again
        // into the textures of the terrain: not on every move of a slider
        pending[kind] = window.setTimeout(
            () => {
                pending[kind] = 0;
                options.onChange(kind);
            },
            kind === "lines" ? 30 : 150
        );
    }

    function changed(kind, id) {
        overrides = { ...emptyOverrides(), ...cleanOverrides(overrides) };
        save();
        const row = rows.get(`${kind}:${id}`);
        if (row) {
            row.update();
        }
        updateJson();
        schedule(kind);
    }

    const entry = (kind, id) => overrides[kind][id] || {};

    // Sets a value of a rule override, undefined takes it away
    function set(kind, id, key, value) {
        const o = { ...entry(kind, id) };
        if (value === undefined) {
            delete o[key];
        } else {
            o[key] = value;
        }
        overrides[kind] = { ...overrides[kind], [id]: o };
        changed(kind, id);
    }

    // Sets a value inside "style" or "sizes" of a label rule override
    function setInner(id, group, key, value) {
        const inner = { ...(entry("labels", id)[group] || {}) };
        if (value === undefined) {
            delete inner[key];
        } else {
            inner[key] = value;
        }
        set("labels", id, group, inner);
    }

    // Styles of a label rule

    function onVariant(id, signature, style, sample) {
        let map = variants[id];
        if (!map) {
            map = variants[id] = new Map();
        }
        const known = map.get(signature);
        map.set(signature, { style, sample: (known && known.sample) || sample });

        // A style that wasn't seen has its sizes to show
        if (!known) {
            const row = rows.get(`labels:${id}`);
            if (row && expanded.has(`labels:${id}`)) {
                row.renderSoon();
            }
        }
    }

    // The style the fields of a label rule show: the first one seen
    function labelStyle(rule) {
        if (typeof rule.label !== "function") {
            return rule.label || {};
        }
        const map = variants[rule.id];
        return map && map.size ? map.values().next().value.style : {};
    }

    // Fields

    // commit: the number is taken when it is typed in whole, not on every key
    function numberInput(value, { commit, ...attrs }, onInput) {
        const input = h("input", { type: "number", ...attrs });
        input.value = value === undefined || value === null || Number.isNaN(value) ? "" : String(value);
        input.addEventListener(commit ? "change" : "input", () => {
            onInput(input.value === "" ? undefined : parseFloat(input.value));
        });
        return input;
    }

    // A color with an opacity. get returns the css color, set takes one.
    function colorField(label, get, set, withAlpha) {
        const c = parseColor(get());
        const color = h("input", { type: "color" });
        color.value = c.hex;

        const controls = [color];
        let alpha = null,
            alphaText = null;

        const emit = () => {
            const a = alpha ? parseFloat(alpha.value) : 1;
            if (alphaText) {
                alphaText.textContent = a.toFixed(2);
            }
            set(formatColor(color.value, a));
        };

        if (withAlpha) {
            alpha = h("input", { type: "range", min: 0, max: 1, step: 0.05, title: "opacity" });
            alpha.value = String(c.alpha);
            alphaText = h("span", { class: "mvt-se-now" }, c.alpha.toFixed(2));
            alpha.addEventListener("input", emit);
            controls.push(alpha, alphaText);
        }

        color.addEventListener("input", emit);

        return field(label, controls);
    }

    // A number that may depend on the zoom: a constant or zoom stops. A function of the preset is shown only.
    function zoomField(label, get, set, opts, refreshers) {
        const control = h("div", { class: "mvt-se-control" });
        const root = h("div", { class: "mvt-se-field" }, h("span", { class: "mvt-se-label" }, label), control);
        const now = h("span", { class: "mvt-se-now" });

        const def = opts.def ?? 1;
        const attrs = { min: opts.min, max: opts.max, step: opts.step ?? 0.1 };

        const refresh = (zoom) => {
            const value = get();
            now.textContent = typeof value === "number" ? "" : `= ${round(evaluateZoomValue(value, zoom, def))}`;
        };

        function render() {
            const value = get();
            control.textContent = "";

            if (isStops(value)) {
                const stops = value.stops.map((s) => [s[0], s[1]]);
                const emit = (structure) => {
                    const next = { ...value, stops: stops.map((s) => [s[0], s[1]]) };
                    if (structure) {
                        next.stops.sort((a, b) => a[0] - b[0]);
                    }
                    set(next);
                    if (structure) {
                        render();
                    }
                    refresh(getZoom());
                };

                const grid = h(
                    "div",
                    { class: "mvt-se-stops" },
                    h("span", { class: "mvt-se-stops-head" }, "zoom"),
                    h("span", { class: "mvt-se-stops-head" }, opts.unit || "value"),
                    h("span")
                );

                stops.forEach((stop, i) => {
                    grid.append(
                        // The order of the stops changes with a zoom: when the number is typed in whole
                        numberInput(stop[0], { step: 0.5, min: 0, max: 24, commit: true }, (v) => {
                            if (v !== undefined) {
                                stop[0] = v;
                                emit(true);
                            }
                        }),
                        numberInput(stop[1], attrs, (v) => {
                            if (v !== undefined) {
                                stop[1] = v;
                                emit(false);
                            }
                        }),
                        h(
                            "button",
                            {
                                title: "remove the stop",
                                onclick: () => {
                                    if (stops.length > 1) {
                                        stops.splice(i, 1);
                                        emit(true);
                                    }
                                }
                            },
                            "×"
                        )
                    );
                });

                control.append(grid);

                control.append(
                    h(
                        "button",
                        {
                            title: "add a stop at the zoom of the view",
                            onclick: () => {
                                let z = Math.round(getZoom() * 2) / 2;
                                while (stops.some((s) => s[0] === z)) {
                                    z += 0.5;
                                }
                                stops.push([z, round(evaluateZoomValue(value, z, def))]);
                                emit(true);
                            }
                        },
                        "+ stop"
                    ),
                    h(
                        "button",
                        {
                            title: "one value for all zooms, the one of the view",
                            onclick: () => {
                                set(round(evaluateZoomValue(value, getZoom(), def)));
                                render();
                            }
                        },
                        "constant"
                    )
                );

                if (opts.base) {
                    control.append(
                        h(
                            "span",
                            { class: "mvt-se-stops-head", title: "above 1 the value grows faster at higher zooms" },
                            "base"
                        ),
                        numberInput(value.base ?? 1, { step: 0.1, min: 0.5, max: 3 }, (v) => {
                            if (v !== undefined && v > 0) {
                                set({ ...get(), base: v });
                                refresh(getZoom());
                            }
                        })
                    );
                }

                control.append(now);
            } else if (typeof value === "function") {
                control.append(h("span", { class: "mvt-se-note" }, "a function of the preset"), now);
            } else {
                const v = typeof value === "number" ? value : def;
                control.append(
                    numberInput(v, attrs, (n) => {
                        if (n !== undefined) {
                            set(n);
                        }
                    }),
                    h(
                        "button",
                        {
                            title: "a value for every zoom",
                            onclick: () => {
                                const z = Math.floor(getZoom());
                                set({
                                    stops: [
                                        [z, v],
                                        [z + 4, v]
                                    ]
                                });
                                render();
                            }
                        },
                        "by zoom"
                    )
                );
            }

            refresh(getZoom());
        }

        render();
        refreshers.push(refresh);

        return root;
    }

    // Zoom limits of a rule: an empty one is no limit
    function limitsField(kind, rule) {
        const o = entry(kind, rule.id);

        const input = (key) => {
            const value = o[key] === null ? undefined : (o[key] ?? rule[key]);
            return numberInput(value, { step: 0.5, min: 0, max: 24, placeholder: "any" }, (v) => {
                if (v === undefined) {
                    // The limit of the preset is taken away, or there was none
                    set(kind, rule.id, key, rule[key] !== undefined ? null : undefined);
                } else {
                    set(kind, rule.id, key, v === rule[key] ? undefined : v);
                }
            });
        };

        return field("zooms", "from", input("minZoom"), "to", input("maxZoom"));
    }

    // Bodies of the rules

    function renderLineBody(rule, body, refreshers) {
        const id = rule.id;
        const value = (key) => {
            const o = entry("lines", id);
            return o[key] !== undefined ? o[key] : rule[key];
        };
        const setter = (key) => (v) => set("lines", id, key, same(v, rule[key]) ? undefined : v);

        body.append(
            colorField("color", () => value("color") ?? "#ffffff", setter("color"), true),
            zoomField(
                "width",
                () => value("width"),
                setter("width"),
                { min: 0, max: 40, step: 0.25, unit: "px", base: true },
                refreshers
            ),
            zoomField("opacity", () => value("opacity"), setter("opacity"), { min: 0, max: 1, step: 0.05 }, refreshers)
        );

        // Dash: null in the override is a solid line where the preset has a dashed one
        const dash = entry("lines", id).dash === null ? null : value("dash") || null;
        const lengths = dash ? [dash[0], dash[1]] : [4, 3];
        const dashed = h("input", { type: "checkbox" });
        dashed.checked = !!dash;

        const emitDash = () => {
            const next = dashed.checked ? [lengths[0], lengths[1]] : null;
            if (next === null) {
                set("lines", id, "dash", rule.dash ? null : undefined);
            } else {
                set("lines", id, "dash", same(next, rule.dash) ? undefined : next);
            }
        };

        dashed.addEventListener("change", emitDash);

        const dashInput = (i, title) =>
            numberInput(lengths[i], { step: 0.5, min: 0.5, max: 50, title }, (v) => {
                if (v !== undefined && v > 0) {
                    lengths[i] = v;
                    if (dashed.checked) {
                        emitDash();
                    }
                }
            });

        body.append(
            field("dash", dashed, dashInput(0, "dash, pixels"), dashInput(1, "gap, pixels")),
            limitsField("lines", rule)
        );
    }

    function renderFillBody(rule, body, refreshers) {
        const id = rule.id;
        const value = (key) => {
            const o = entry("fills", id);
            return o[key] !== undefined ? o[key] : rule[key];
        };
        const setter = (key) => (v) => set("fills", id, key, same(v, rule[key]) ? undefined : v);

        body.append(
            colorField("color", () => value("color") ?? "#ffffff", setter("color"), true),
            zoomField("opacity", () => value("opacity"), setter("opacity"), { min: 0, max: 1, step: 0.05 }, refreshers),
            limitsField("fills", rule)
        );
    }

    function renderLabelBody(rule, body, refreshers) {
        const id = rule.id;
        const style = labelStyle(rule);

        const value = (key) => {
            const o = entry("labels", id).style || {};
            return o[key] !== undefined ? o[key] : (style[key] ?? LABEL_DEFAULTS[key]);
        };
        const setter = (key) => (v) =>
            setInner(id, "style", key, same(v, style[key] ?? LABEL_DEFAULTS[key]) ? undefined : v);

        const number = (key, attrs) =>
            numberInput(value(key), attrs, (v) => {
                if (v !== undefined) {
                    setter(key)(v);
                }
            });

        const select = (key, values) => {
            const el = h(
                "select",
                null,
                values.map((v) => h("option", { value: v }, v))
            );
            const current = value(key);
            // A weight of the preset may be a number
            if (values.indexOf(current) === -1) {
                el.prepend(h("option", { value: String(current) }, String(current)));
            }
            el.value = String(current);
            el.addEventListener("change", () => setter(key)(values.indexOf(el.value) === -1 ? current : el.value));
            return el;
        };

        const italic = h("input", { type: "checkbox" });
        italic.checked = !!value("italic");
        italic.addEventListener("change", () => setter("italic")(italic.checked));

        const scale = (key, title) =>
            numberInput(entry("labels", id)[key] ?? 1, { step: 0.05, min: 0, max: 4, title }, (v) => {
                if (v !== undefined && v >= 0) {
                    set("labels", id, key, v === 1 ? undefined : v);
                }
            });

        body.append(
            colorField("color", () => value("color"), setter("color"), false),
            colorField("halo", () => value("haloColor"), setter("haloColor"), true),
            field(
                "halo width",
                number("haloWidth", { step: 0.25, min: 0, max: 6 }),
                "blur",
                number("haloBlur", { step: 0.25, min: 0, max: 4 })
            ),
            field("weight", select("weight", ["regular", "medium", "bold"]), h("label", null, italic, " italic")),
            field(
                "letters",
                select("textTransform", ["none", "uppercase", "lowercase"]),
                "spacing",
                number("letterSpacing", { step: 0.01, min: -0.1, max: 1, title: "space between letters, em" })
            ),
            field(
                "size ×",
                scale("sizeScale", "multiplies all the sizes of the rule"),
                "opacity ×",
                scale("opacityScale", "multiplies the opacity")
            )
        );

        if (rule.placement === "line") {
            body.append(
                field(
                    "repeat",
                    numberInput(
                        entry("labels", id).spacing ?? rule.spacing ?? 250,
                        { step: 10, min: 20, max: 2000, title: "distance between the labels of a line, pixels" },
                        (v) => {
                            if (v !== undefined && v > 0) {
                                set("labels", id, "spacing", v === (rule.spacing ?? 250) ? undefined : v);
                            }
                        }
                    ),
                    "px"
                )
            );
        }

        body.append(limitsField("labels", rule));

        // The sizes by the zoom of every style of the rule
        const map = variants[id];

        if (!map || !map.size) {
            body.append(h("div", { class: "mvt-se-note" }, "Its sizes are shown when it has drawn a name."));
            return;
        }

        for (const [signature, variant] of map) {
            const get = () => {
                const sizes = entry("labels", id).sizes || {};
                return sizes[signature] !== undefined ? sizes[signature] : variant.style.size;
            };

            if (map.size > 1 || variant.sample) {
                body.append(
                    h("div", { class: "mvt-se-sub" }, variant.sample ? `size of names as “${variant.sample}”` : "size")
                );
            }

            body.append(
                zoomField(
                    "size",
                    get,
                    (v) => setInner(id, "sizes", signature, same(v, variant.style.size) ? undefined : v),
                    { min: 1, max: 80, step: 0.5, unit: "px", def: 14 },
                    refreshers
                )
            );
        }
    }

    // List

    function createRow(kind, rule) {
        const key = `${kind}:${rule.id}`;

        const arrow = h("span", { class: "mvt-se-arrow" }, "▸");
        const swatch = h("span", { class: "mvt-se-swatch" });
        const visible = h("input", { type: "checkbox", title: "shown" });
        const reset = h("button", { class: "mvt-se-rule-reset", title: "back to the preset" }, "↺");
        const body = h("div", { class: "mvt-se-rule-body", hidden: true });

        const head = h(
            "div",
            { class: "mvt-se-rule-head" },
            arrow,
            swatch,
            h("span", { class: "mvt-se-name" }, rule.id),
            h(
                "span",
                { class: "mvt-se-off-tag", title: "turned off on the page: it is drawn when its kind is turned on" },
                "off"
            ),
            h("span", { class: "mvt-se-mod", title: "changed" }, "●"),
            reset,
            visible
        );

        const root = h("div", { class: "mvt-se-rule" }, head, body);

        const row = { rule, root, body, refreshers: [], timer: 0 };

        row.update = () => {
            const o = entry(kind, rule.id);
            const color =
                kind === "labels"
                    ? ((o.style && o.style.color) ?? labelStyle(row.rule).color)
                    : (o.color ?? row.rule.color);
            swatch.style.background = parseColor(color).hex;
            visible.checked = !o.hidden;
            root.classList.toggle("mvt-se-hidden", !!o.hidden);
            root.classList.toggle("mvt-se-off", drawn[kind] !== null && !drawn[kind].has(rule.id));
            root.classList.toggle("mvt-se-modified", Object.keys(o).length > 0);
        };

        row.render = () => {
            row.refreshers = [];
            body.textContent = "";
            if (kind === "fills") {
                renderFillBody(row.rule, body, row.refreshers);
            } else if (kind === "lines") {
                renderLineBody(row.rule, body, row.refreshers);
            } else {
                renderLabelBody(row.rule, body, row.refreshers);
            }
            row.update();
        };

        // Styles are told while the tiles are made, many at once
        row.renderSoon = () => {
            if (!row.timer) {
                row.timer = window.setTimeout(() => {
                    row.timer = 0;
                    // Not under the hands: a field that is being typed in stays
                    if (expanded.has(key) && !body.contains(document.activeElement)) {
                        row.render();
                    }
                }, 200);
            }
        };

        row.setExpanded = (open) => {
            if (open) {
                expanded.add(key);
                row.render();
            } else {
                expanded.delete(key);
                body.textContent = "";
                row.refreshers = [];
            }
            body.hidden = !open;
            arrow.textContent = open ? "▾" : "▸";
        };

        head.addEventListener("click", (e) => {
            if (e.target !== visible && e.target !== reset) {
                row.setExpanded(!expanded.has(key));
            }
        });

        visible.addEventListener("change", () => set(kind, rule.id, "hidden", visible.checked ? undefined : true));

        reset.addEventListener("click", () => {
            const rest = { ...overrides[kind] };
            delete rest[rule.id];
            overrides[kind] = rest;
            changed(kind, rule.id);
            if (expanded.has(key)) {
                row.render();
            }
        });

        row.update();

        return row;
    }

    function syncList() {
        const signature = OVERRIDE_KINDS.map((kind) => base[kind].map((r) => r.id).join(",")).join("|");

        if (signature === listSignature) {
            // The same rules of a preset made again: the rows show the new ones, and whether they are drawn
            for (const kind of OVERRIDE_KINDS) {
                for (const rule of base[kind]) {
                    const row = rows.get(`${kind}:${rule.id}`);
                    if (row) {
                        row.rule = rule;
                        row.update();
                    }
                }
            }
            return;
        }

        listSignature = signature;
        rows.clear();
        list.textContent = "";

        // In the drawing order
        for (const [kind, title] of [
            ["fills", "Fills"],
            ["lines", "Lines"],
            ["labels", "Labels"]
        ]) {
            if (!base[kind].length) {
                continue;
            }
            list.append(h("div", { class: "mvt-se-section" }, title));
            for (const rule of base[kind]) {
                if (rule.id === undefined) {
                    continue;
                }
                const key = `${kind}:${rule.id}`;
                const row = createRow(kind, rule);
                rows.set(key, row);
                list.append(row.root);
                if (expanded.has(key)) {
                    row.setExpanded(true);
                }
            }
        }
    }

    function refreshAll() {
        rows.forEach((row, key) => {
            row.update();
            if (expanded.has(key)) {
                row.render();
            }
        });
        updateJson();
    }

    // Panel

    const zoomText = h("span", { class: "mvt-se-zoom", title: "style zoom of the view" });
    const list = h("div", { class: "mvt-se-body" });

    const jsonText = h("textarea", { spellcheck: "false" });
    const jsonError = h("span", { class: "mvt-se-error" });

    function updateJson() {
        if (!jsonPanel.hidden && document.activeElement !== jsonText) {
            jsonText.value = JSON.stringify(cleanOverrides(overrides), null, 2);
            jsonError.textContent = "";
        }
    }

    function applyAll() {
        save();
        refreshAll();
        if (options.onChange) {
            OVERRIDE_KINDS.filter((kind) => used.has(kind)).forEach((kind) => options.onChange(kind));
        }
    }

    // The style file with the changes, saved by the browser
    function exportFile() {
        let text;
        try {
            text = options.exportStyle(cleanOverrides(overrides));
        } catch (e) {
            jsonPanel.hidden = false;
            updateJson();
            jsonError.textContent = `Not exported: ${e.message}`;
            return;
        }

        const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        const link = h("a", { href: url, download: options.exportName || "style.json", hidden: true });
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const jsonPanel = h(
        "div",
        { class: "mvt-se-json", hidden: true },
        jsonText,
        h(
            "div",
            { class: "mvt-se-json-row" },
            h(
                "button",
                {
                    title: "take the styles of the text",
                    onclick: () => {
                        try {
                            setData(JSON.parse(jsonText.value || "{}"));
                        } catch (e) {
                            jsonError.textContent = "Not a JSON";
                            return;
                        }
                        jsonError.textContent = "";
                        applyAll();
                    }
                },
                "apply"
            ),
            h(
                "button",
                {
                    onclick: () => {
                        jsonText.select();
                        if (navigator.clipboard) {
                            navigator.clipboard.writeText(jsonText.value).catch(() => {});
                        }
                    }
                },
                "copy"
            ),
            jsonError
        )
    );

    const root = h(
        "div",
        { class: "mvt-se", hidden: true },
        h(
            "div",
            { class: "mvt-se-head" },
            h("b", null, "Style editor"),
            zoomText,
            h(
                "button",
                {
                    title: "what is changed, as JSON",
                    onclick: () => {
                        jsonPanel.hidden = !jsonPanel.hidden;
                        updateJson();
                    }
                },
                "JSON"
            ),
            options.exportStyle
                ? h(
                      "button",
                      {
                          title: "the style file with the changes, to take the place of the one of the presets",
                          onclick: exportFile
                      },
                      "export"
                  )
                : null,
            h(
                "button",
                {
                    title: "all the rules back to the presets",
                    onclick: () => {
                        overrides = emptyOverrides();
                        applyAll();
                    }
                },
                "reset"
            ),
            options.closable === false
                ? null
                : h("button", { title: "close", onclick: () => editor.toggle(false) }, "×")
        ),
        jsonPanel,
        list
    );

    // The keys typed into the fields aren't for the globe
    for (const type of ["keydown", "keyup", "keypress"]) {
        root.addEventListener(type, (e) => e.stopPropagation());
    }

    if (options.container) {
        options.container.append(root);
    }

    // Values at the zoom of the view
    window.setInterval(() => {
        if (root.hidden) {
            return;
        }
        const zoom = getZoom();
        zoomText.textContent = `z ${zoom.toFixed(2)}`;
        expanded.forEach((key) => {
            const row = rows.get(key);
            if (row) {
                row.refreshers.forEach((refresh) => refresh(zoom));
            }
        });
    }, 300);

    // The rules of a kind the list shows: all of them when they are given, the ones the page draws otherwise
    function take(kind, rules, all) {
        used.add(kind);
        drawn[kind] = all ? new Set(rules.map((r) => r.id)) : null;
        base[kind] = all || rules;
        syncList();
    }

    const editor = {
        element: root,

        /**
         * Takes the fill rules of a preset and returns them with the changes of the editor.
         * @param {Object[]} rules - Rules the page draws.
         * @param {Object[]} [all] - All the rules of the preset, of the kinds that are off too: they are listed,
         * dimmed, and are changed as the others.
         * @returns {Object[]} -
         */
        fills(rules, all) {
            take("fills", rules, all);
            return applyFillOverrides(rules, overrides.fills);
        },

        /**
         * Takes the line rules of a preset and returns them with the changes of the editor.
         * @param {Object[]} rules - Rules the page draws.
         * @param {Object[]} [all] - All the rules of the preset, see fills.
         * @returns {Object[]} -
         */
        lines(rules, all) {
            take("lines", rules, all);
            return applyLineOverrides(rules, overrides.lines);
        },

        /**
         * Takes the label rules of a preset and returns them with the changes of the editor.
         * @param {Object[]} rules - Rules the page draws.
         * @param {Object[]} [all] - All the rules of the preset, see fills.
         * @returns {Object[]} -
         */
        labels(rules, all) {
            take("labels", rules, all);
            return applyLabelOverrides(rules, overrides.labels, onVariant);
        },

        /** What is changed: { fills, lines, labels } by the rule id. */
        getOverrides() {
            return cleanOverrides(overrides);
        },

        setOverrides(data) {
            setData(data);
            applyAll();
        },

        get isOpen() {
            return !root.hidden;
        },

        get isModified() {
            return Object.keys(cleanOverrides(overrides)).length > 0;
        },

        toggle(open = root.hidden) {
            root.hidden = !open;
            if (open) {
                zoomText.textContent = `z ${getZoom().toFixed(2)}`;
            }
            if (options.onToggle) {
                options.onToggle(open);
            }
            return open;
        }
    };

    load();

    return editor;
}
