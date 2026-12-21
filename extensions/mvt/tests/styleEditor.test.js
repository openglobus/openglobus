import { createStyleEditor } from "../sandbox/styleEditor";
import { satelliteFills } from "../src/presets/satelliteFills";
import { satelliteLabels } from "../src/presets/satelliteLabels";
import { satelliteLines } from "../src/presets/satelliteLines";

const KEY = "og-mvt-style-test";

// The roads are see-through: a color put on them keeps the opacity of the preset one
const RED = "rgba(255,51,0,0.6)";
const GREEN = "rgba(0,255,0,0.6)";

function createEditor(options = {}) {
    const container = document.createElement("div");
    document.body.append(container);

    const onChange = vi.fn();
    const editor = createStyleEditor({ container, getZoom: () => 9, onChange, storageKey: KEY, ...options });

    const lines = () => editor.lines(satelliteLines());
    const labels = () => editor.labels(satelliteLabels());

    lines();
    labels();

    const names = () => [...container.querySelectorAll(".mvt-se-rule .mvt-se-name")].map((e) => e.textContent);
    const row = (id) => container.querySelectorAll(".mvt-se-rule")[names().indexOf(id)];
    const open = (id) => row(id).querySelector(".mvt-se-rule-head").click();
    const field = (id, label) =>
        [...row(id).querySelectorAll(".mvt-se-field")].find(
            (f) => f.querySelector(".mvt-se-label").textContent === label
        );
    const input = (el, value) => {
        el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const button = (root, text) => [...root.querySelectorAll("button")].find((b) => b.textContent === text);

    return { container, editor, onChange, lines, labels, names, row, open, field, input, button };
}

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
});

afterEach(() => {
    vi.useRealTimers();
    document.body.textContent = "";
});

describe("style editor", () => {
    test("lists the rules of the presets, lines first", () => {
        const { names, container, editor } = createEditor();

        const count = satelliteLines().length;
        expect(names().slice(0, count)).toEqual(satelliteLines().map((r) => r.id));
        expect(names().slice(count)).toEqual(satelliteLabels().map((r) => r.id));
        expect([...container.querySelectorAll(".mvt-se-section")].map((e) => e.textContent)).toEqual([
            "Lines",
            "Labels"
        ]);

        // Closed until it is asked for
        expect(editor.isOpen).toBe(false);
        expect(editor.toggle()).toBe(true);
        expect(editor.isOpen).toBe(true);
    });

    test("a rule that isn't changed is the one of the preset", () => {
        const { lines, editor } = createEditor();
        const rules = satelliteLines();

        expect(editor.lines(rules)).toEqual(rules);
        expect(lines().map((r) => r.id)).toEqual(rules.map((r) => r.id));
        expect(editor.getOverrides()).toEqual({});
        expect(editor.isModified).toBe(false);
    });

    test("a color of a line is changed, the rules are asked to be set again", () => {
        const { open, row, input, lines, editor, onChange } = createEditor();

        open("road-major");
        input(row("road-major").querySelector("input[type=color]"), "#ff3300");

        expect(editor.getOverrides()).toEqual({ lines: { "road-major": { color: RED } } });
        expect(row("road-major").classList.contains("mvt-se-modified")).toBe(true);

        // Not on every move of a slider
        expect(onChange).not.toHaveBeenCalled();
        vi.advanceTimersByTime(200);
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith("lines");

        expect(lines().find((r) => r.id === "road-major").color).toBe(RED);
    });

    test("the width of a line is edited by its zoom stops", () => {
        const { open, field, input, button, lines, editor } = createEditor();
        const width = () => lines().find((r) => r.id === "road-minor").width;
        const before = width().stops.map((s) => s.slice());

        open("road-minor");

        // A value
        input(field("road-minor", "width").querySelectorAll(".mvt-se-stops input")[1], 3);
        expect(width().stops[0]).toEqual([before[0][0], 3]);
        expect(width().base).toBe(1.4);

        // A zoom that puts the stop after the next one
        input(field("road-minor", "width").querySelectorAll(".mvt-se-stops input")[0], before[1][0] + 0.5);
        expect(width().stops.map((s) => s[0])).toEqual([before[1][0], before[1][0] + 0.5, before[2][0], before[3][0]]);

        // A stop at the zoom of the view, with the value the line has there
        button(field("road-minor", "width"), "+ stop").click();
        expect(width().stops[0]).toEqual([9, before[1][1]]);
        expect(width().stops.length).toBe(before.length + 1);

        field("road-minor", "width").querySelectorAll(".mvt-se-stops button")[0].click();
        expect(width().stops.length).toBe(before.length);

        // One value for all zooms, and back to stops
        button(field("road-minor", "width"), "constant").click();
        expect(typeof width()).toBe("number");
        button(field("road-minor", "width"), "by zoom").click();
        expect(width().stops.length).toBe(2);

        expect(Object.keys(editor.getOverrides().lines["road-minor"])).toEqual(["width"]);
    });

    test("a value set back to the one of the preset is no change", () => {
        const { open, row, input, editor } = createEditor();
        // The field has the color without its opacity
        const color = "#b8c3d2";
        expect(satelliteLines().find((r) => r.id === "road-major").color).toBe("rgba(184,195,210,0.6)");

        open("road-major");
        input(row("road-major").querySelector("input[type=color]"), "#ff3300");
        input(row("road-major").querySelector("input[type=color]"), color);

        expect(editor.getOverrides()).toEqual({});
        expect(row("road-major").classList.contains("mvt-se-modified")).toBe(false);
    });

    test("a dash is put on a solid line and taken off a dashed one", () => {
        const { open, field, input, lines, editor } = createEditor();
        const rule = (id) => lines().find((r) => r.id === id);

        open("border-country");
        field("border-country", "dash").querySelector("input[type=checkbox]").click();
        input(field("border-country", "dash").querySelectorAll("input[type=number]")[0], 8);
        expect(rule("border-country").dash).toEqual([8, 3]);

        // The borders in the sea are dashed
        const sea = () =>
            editor.lines(satelliteLines({ maritimeBorders: true })).find((r) => r.id === "border-maritime");
        expect(sea().dash).toBeDefined();
        open("border-maritime");
        field("border-maritime", "dash").querySelector("input[type=checkbox]").click();
        expect("dash" in sea()).toBe(false);
    });

    test("zoom limits are set, and taken away with an empty field", () => {
        const { open, field, input, labels, editor } = createEditor();
        const rule = (id) => labels().find((r) => r.id === id);

        open("continent");
        const [from, to] = field("continent", "zooms").querySelectorAll("input");

        expect(to.value).toBe("3");
        input(from, 1);
        input(to, "");

        expect(rule("continent").minZoom).toBe(1);
        expect("maxZoom" in rule("continent")).toBe(false);
        expect(editor.getOverrides().labels.continent).toEqual({ minZoom: 1, maxZoom: null });
    });

    test("a rule is hidden and shown by its checkbox", () => {
        const { row, lines } = createEditor();
        const box = row("road-middle").querySelector(".mvt-se-rule-head input[type=checkbox]");

        box.click();
        expect(lines().some((r) => r.id === "road-middle")).toBe(false);
        expect(row("road-middle").classList.contains("mvt-se-hidden")).toBe(true);

        box.click();
        expect(lines().some((r) => r.id === "road-middle")).toBe(true);
    });

    test("the style of a label rule is changed for all its names", () => {
        const { open, field, input, labels, editor, onChange } = createEditor();
        const style = (rank) =>
            labels()
                .find((r) => r.id === "city")
                .label({ rank }, 9);

        open("city");

        input(field("city", "color").querySelector("input[type=color]"), "#ffe680");
        input(field("city", "halo").querySelector("input[type=range]"), 0.5);
        input(field("city", "halo width").querySelectorAll("input")[0], 3);
        input(field("city", "weight").querySelector("select"), "bold");
        field("city", "weight").querySelector("input[type=checkbox]").click();
        input(field("city", "letters").querySelector("select"), "uppercase");
        input(field("city", "size ×").querySelectorAll("input")[0], 2);

        for (const rank of [1, 4, 9]) {
            expect(style(rank)).toMatchObject({
                color: "#ffe680",
                haloColor: "rgba(0,0,0,0.5)",
                haloWidth: 3,
                weight: "bold",
                italic: true,
                textTransform: "uppercase"
            });
        }

        const preset = satelliteLabels()
            .find((r) => r.id === "city")
            .label({ rank: 1 }, 9);
        expect(style(1).size.stops[0][1]).toBe(preset.size.stops[0][1] * 2);

        expect(Object.keys(editor.getOverrides().labels.city).sort()).toEqual(["sizeScale", "style"]);

        vi.advanceTimersByTime(300);
        expect(onChange).toHaveBeenCalledWith("labels");
    });

    test("the sizes of a rule with one style are there at once, of the others when they have drawn a name", () => {
        const { open, row, field, input, labels } = createEditor();

        open("street-major");
        const stops = field("street-major", "size").querySelectorAll(".mvt-se-stops input");
        expect(stops.length).toBe(4);
        input(stops[1], 14);
        expect(labels().find((r) => r.id === "street-major").label.size.stops[0][1]).toBe(14);

        open("country");
        expect(row("country").querySelector(".mvt-se-note")).not.toBe(null);
        expect(field("country", "size")).toBeUndefined();

        // The layer makes labels of two countries
        const country = labels().find((r) => r.id === "country");
        country.label({ rank: 1, name_en: "France" }, 5);
        country.label({ rank: 3, name_en: "Latvia" }, 5);
        vi.advanceTimersByTime(300);

        expect([...row("country").querySelectorAll(".mvt-se-sub")].map((e) => e.textContent)).toEqual([
            "size of names as “France”",
            "size of names as “Latvia”"
        ]);
        expect(row("country").querySelectorAll(".mvt-se-stops").length).toBe(2);
    });

    test("a rule goes back to the preset, and all of them", () => {
        const { open, row, input, button, container, lines, editor } = createEditor();

        open("road-major");
        input(row("road-major").querySelector("input[type=color]"), "#ff3300");
        open("road-minor");
        input(row("road-minor").querySelector("input[type=color]"), "#00ff00");

        row("road-major").querySelector(".mvt-se-rule-reset").click();
        expect(editor.getOverrides()).toEqual({ lines: { "road-minor": { color: GREEN } } });
        // The fields show the preset again
        expect(row("road-major").querySelector("input[type=color]").value).toBe("#b8c3d2");

        button(container.querySelector(".mvt-se-head"), "reset").click();
        expect(editor.getOverrides()).toEqual({});
        expect(lines().map((r) => [r.id, r.color])).toEqual(satelliteLines().map((r) => [r.id, r.color]));
    });

    test("what is changed is kept, and is there when the editor is made again", () => {
        const first = createEditor();

        first.open("road-major");
        first.input(first.row("road-major").querySelector("input[type=color]"), "#ff3300");

        expect(JSON.parse(window.localStorage.getItem(KEY))).toEqual({ lines: { "road-major": { color: RED } } });

        const second = createEditor();
        expect(second.editor.isModified).toBe(true);
        expect(second.lines().find((r) => r.id === "road-major").color).toBe(RED);
        expect(second.row("road-major").classList.contains("mvt-se-modified")).toBe(true);

        // Nothing is kept of the presets as they are
        second.button(second.container.querySelector(".mvt-se-head"), "reset").click();
        expect(window.localStorage.getItem(KEY)).toBe(null);
    });

    test("the changes are shown as JSON, and taken of it", () => {
        const { open, row, input, button, container, lines, editor, onChange } = createEditor();

        open("road-major");
        input(row("road-major").querySelector("input[type=color]"), "#ff3300");

        button(container.querySelector(".mvt-se-head"), "JSON").click();
        const text = container.querySelector(".mvt-se-json textarea");
        expect(JSON.parse(text.value)).toEqual({ lines: { "road-major": { color: RED } } });

        text.value = "{ not a json";
        button(container.querySelector(".mvt-se-json"), "apply").click();
        expect(container.querySelector(".mvt-se-error").textContent).not.toBe("");
        expect(editor.getOverrides()).toEqual({ lines: { "road-major": { color: RED } } });

        onChange.mockClear();
        text.value = JSON.stringify({
            lines: { "road-minor": { hidden: true } },
            labels: { town: { sizeScale: 1.5 } }
        });
        button(container.querySelector(".mvt-se-json"), "apply").click();

        expect(container.querySelector(".mvt-se-error").textContent).toBe("");
        expect(lines().some((r) => r.id === "road-minor")).toBe(false);
        expect(lines().find((r) => r.id === "road-major").color).not.toBe(RED);
        expect(editor.getOverrides().labels).toEqual({ town: { sizeScale: 1.5 } });
        expect(onChange.mock.calls.map((c) => c[0]).sort()).toEqual(["labels", "lines"]);
    });

    test("the list follows the rules the presets give", () => {
        const { names, editor } = createEditor();

        editor.lines(satelliteLines({ roads: false, maritimeBorders: true }));
        expect(names().slice(0, 6)).toEqual([
            "stream",
            "river",
            "border-maritime",
            "border-region",
            "border-country",
            "continent"
        ]);

        editor.labels(satelliteLabels({ streets: false, houseNumbers: false }));
        expect(names()).not.toContain("street-major");
        expect(names()).toContain("city");
    });

    test("tells when it is opened and closed", () => {
        const onToggle = vi.fn();
        const { editor, button, container } = createEditor({ onToggle });

        editor.toggle(true);
        expect(onToggle).toHaveBeenLastCalledWith(true);

        button(container.querySelector(".mvt-se-head"), "×").click();
        expect(onToggle).toHaveBeenLastCalledWith(false);
        expect(editor.isOpen).toBe(false);
    });

    test("a page of its own has it without a close button", () => {
        const { button, container } = createEditor({ closable: false });

        expect(button(container.querySelector(".mvt-se-head"), "×")).toBeUndefined();
        expect(button(container.querySelector(".mvt-se-head"), "reset")).toBeDefined();
    });
});

describe("style editor export", () => {
    function stubDownload() {
        const saved = [];
        const createObjectURL = vi.fn(() => "blob:style");
        const revokeObjectURL = vi.fn();
        vi.stubGlobal("URL", Object.assign(Object.create(URL), { createObjectURL, revokeObjectURL }));
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
            saved.push({ name: this.download, href: this.getAttribute("href"), inPage: document.body.contains(this) });
        });
        return { saved, createObjectURL, revokeObjectURL, restore: () => (vi.unstubAllGlobals(), click.mockRestore()) };
    }

    test("saves the style file the page makes of the overrides", () => {
        const download = stubDownload();
        const exportStyle = vi.fn(() => '{ "version": 1 }\n');
        const { button, container, open, field, editor } = createEditor({
            exportStyle,
            exportName: "satellite.json"
        });

        open("road-major");
        const dashed = field("road-major", "dash").querySelector("input[type=checkbox]");
        dashed.checked = true;
        dashed.dispatchEvent(new Event("change"));

        button(container.querySelector(".mvt-se-head"), "export").click();

        expect(exportStyle).toHaveBeenCalledWith(editor.getOverrides());
        expect(editor.getOverrides().lines["road-major"].dash).toBeDefined();

        expect(download.saved).toEqual([{ name: "satellite.json", href: "blob:style", inPage: true }]);
        const blob = download.createObjectURL.mock.calls[0][0];
        expect(blob.type).toBe("application/json");
        expect(blob.size).toBe('{ "version": 1 }\n'.length);
        // The link is taken away, the file is let go of later
        expect(container.ownerDocument.querySelector("a[download]")).toBeNull();
        vi.advanceTimersByTime(1000);
        expect(download.revokeObjectURL).toHaveBeenCalledWith("blob:style");

        download.restore();
    });

    test("an error of the export is shown, nothing is saved", () => {
        const download = stubDownload();
        const { button, container } = createEditor({
            exportStyle: () => {
                throw new Error("unknown style");
            }
        });

        button(container.querySelector(".mvt-se-head"), "export").click();

        expect(download.saved).toEqual([]);
        expect(container.querySelector(".mvt-se-json").hidden).toBe(false);
        expect(container.querySelector(".mvt-se-error").textContent).toBe("Not exported: unknown style");

        download.restore();
    });

    test("no export without a style file", () => {
        const { button, container } = createEditor();
        expect(button(container.querySelector(".mvt-se-head"), "export")).toBeUndefined();
    });
});

describe("style editor of the fills", () => {
    // An editor the page takes the fill rules of too
    function createWithFills(options) {
        const e = createEditor(options);
        const fills = () => e.editor.fills(satelliteFills());
        fills();
        return { ...e, fills };
    }

    const sections = (container) => [...container.querySelectorAll(".mvt-se-section")].map((s) => s.textContent);

    // The rules have a filter, a function: their values
    const values = (rules) => rules.map((r) => [r.id, r.color, r.opacity, r.minZoom, r.maxZoom]);

    test("the fills are listed first: the rules are in the drawing order", () => {
        const { names, container } = createWithFills();

        expect(sections(container)).toEqual(["Fills", "Lines", "Labels"]);
        expect(names()).toEqual([
            "water-area",
            ...satelliteLines().map((r) => r.id),
            ...satelliteLabels().map((r) => r.id)
        ]);

        // No section without the rules
        const plain = createEditor();
        expect(sections(plain.container)).toEqual(["Lines", "Labels"]);
    });

    test("the color and the opacity of a fill are changed, the rules are asked to be set again", () => {
        const { open, row, field, input, fills, editor, onChange } = createWithFills();

        open("water-area");
        expect(row("water-area").querySelector("input[type=color]").value).toBe("#2e5060");
        input(row("water-area").querySelector("input[type=color]"), "#102030");

        expect(editor.getOverrides()).toEqual({ fills: { "water-area": { color: "#102030" } } });
        expect(row("water-area").classList.contains("mvt-se-modified")).toBe(true);

        vi.advanceTimersByTime(200);
        expect(onChange.mock.calls).toEqual([["fills"]]);
        expect(fills()[0].color).toBe("#102030");

        // The opacity by the zoom: the value of its first stop
        input(field("water-area", "opacity").querySelectorAll(".mvt-se-stops input")[1], 0.5);
        expect(fills()[0].opacity).toEqual({
            stops: [
                [10, 0.5],
                [16, 0]
            ]
        });
        // A fill has no width and no dash
        expect(field("water-area", "width")).toBeUndefined();
        expect(field("water-area", "dash")).toBeUndefined();
    });

    test("a fill is hidden, its zoom limit is taken away, and it goes back to the preset", () => {
        const { open, row, field, input, fills, editor } = createWithFills();

        open("water-area");
        const [, to] = field("water-area", "zooms").querySelectorAll("input");
        expect(to.value).toBe("16");
        input(to, "");
        expect("maxZoom" in fills()[0]).toBe(false);
        expect(editor.getOverrides()).toEqual({ fills: { "water-area": { maxZoom: null } } });

        row("water-area").querySelector(".mvt-se-rule-head input[type=checkbox]").click();
        expect(fills()).toEqual([]);
        expect(row("water-area").classList.contains("mvt-se-hidden")).toBe(true);

        row("water-area").querySelector(".mvt-se-rule-reset").click();
        expect(editor.getOverrides()).toEqual({});
        expect(values(fills())).toEqual(values(satelliteFills()));
    });

    test("the changes of the fills are kept and taken as JSON with the other ones", () => {
        const first = createWithFills();
        first.editor.setOverrides({
            fills: { "water-area": { opacity: 0.4 } },
            lines: { "road-major": { hidden: true } }
        });

        expect(JSON.parse(window.localStorage.getItem(KEY))).toEqual({
            fills: { "water-area": { opacity: 0.4 } },
            lines: { "road-major": { hidden: true } }
        });
        // All the kinds the page takes of the editor are set again
        expect(first.onChange.mock.calls.map((c) => c[0])).toEqual(["fills", "lines", "labels"]);

        const second = createWithFills();
        expect(second.fills()[0].opacity).toBe(0.4);
        expect(second.lines().some((r) => r.id === "road-major")).toBe(false);

        second.button(second.container.querySelector(".mvt-se-head"), "reset").click();
        expect(values(second.fills())).toEqual(values(satelliteFills()));
        expect(window.localStorage.getItem(KEY)).toBe(null);
    });

    test("an editor of lines and names isn't told about the fills", () => {
        const { editor, onChange } = createEditor();

        editor.setOverrides({ fills: { "water-area": { opacity: 0.4 } }, lines: { "road-major": { hidden: true } } });
        expect(onChange.mock.calls.map((c) => c[0])).toEqual(["lines", "labels"]);
        // What it was given is kept all the same
        expect(editor.getOverrides().fills).toEqual({ "water-area": { opacity: 0.4 } });
    });
});

describe("style editor of the rules that are turned off", () => {
    const allLines = () => satelliteLines({ maritimeBorders: true });

    test("they are listed in their place, dimmed, when all the rules are given", () => {
        const { editor, names, row } = createEditor();

        const drawn = editor.lines(satelliteLines(), allLines());

        expect(drawn.map((r) => r.id)).not.toContain("border-maritime");
        expect(names().slice(0, allLines().length)).toEqual(allLines().map((r) => r.id));
        expect(row("border-maritime").classList.contains("mvt-se-off")).toBe(true);
        expect(row("border-country").classList.contains("mvt-se-off")).toBe(false);

        // Only the rules given are listed without all of them
        editor.lines(satelliteLines());
        expect(names()).not.toContain("border-maritime");
    });

    test("a rule that is off is changed, and drawn with the change when it is turned on", () => {
        const { editor, open, row, input, onChange } = createEditor();
        editor.lines(satelliteLines(), allLines());

        open("border-maritime");
        input(row("border-maritime").querySelector("input[type=color]"), "#ff3366");

        expect(editor.getOverrides()).toEqual({ lines: { "border-maritime": { color: "#ff3366" } } });
        expect(row("border-maritime").classList.contains("mvt-se-modified")).toBe(true);
        vi.advanceTimersByTime(100);
        expect(onChange).toHaveBeenCalledWith("lines");

        // Turned on: the row is the same, still open, and the rule has the change
        const before = row("border-maritime");
        const sea = editor.lines(allLines(), allLines()).find((r) => r.id === "border-maritime");
        expect(sea.color).toBe("#ff3366");
        expect(row("border-maritime")).toBe(before);
        expect(before.classList.contains("mvt-se-off")).toBe(false);
        expect(before.querySelector(".mvt-se-rule-body").hidden).toBe(false);

        // Off again: dimmed, the change is kept
        editor.lines(satelliteLines(), allLines());
        expect(before.classList.contains("mvt-se-off")).toBe(true);
        expect(editor.getOverrides().lines["border-maritime"]).toEqual({ color: "#ff3366" });
    });

    test("label rules of the kinds that are off too", () => {
        const { editor, names, row } = createEditor();

        const drawn = editor.labels(satelliteLabels({ villages: false }), satelliteLabels());

        expect(drawn.map((r) => r.id)).not.toContain("village");
        expect(names()).toContain("village");
        expect(row("village").classList.contains("mvt-se-off")).toBe(true);
        expect(row("town").classList.contains("mvt-se-off")).toBe(false);
    });
});
