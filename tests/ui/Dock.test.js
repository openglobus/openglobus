import { Dialog } from "../../src/ui/Dialog";
import { DockManager } from "../../src/ui/Dock";

class FakeResizeObserver {
    observe() {}
    disconnect() {}
}

/** Lets the manager's DOM observer run: its callbacks are queued, not immediate. */
function tick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function mount() {
    const host = document.createElement("div");

    document.body.appendChild(host);

    Object.defineProperty(host, "clientWidth", { value: 1000, configurable: true });
    Object.defineProperty(host, "clientHeight", { value: 800, configurable: true });

    // jsdom lays nothing out, and the drop target is read off the host rectangle
    host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });

    const dock = new DockManager({ host });

    // The resize observer is a stub here, so the first layout has to be asked for
    dock.layout();

    return { host, dock };
}

function makeDialog(host, title, options = {}) {
    const dialog = new Dialog({ title, visible: true, useHide: true, width: 200, height: 100, ...options });

    dialog.appendTo(host);

    return dialog;
}

function floatingStyle(dialog) {
    const style = dialog.el.style;

    return { left: style.left, top: style.top, width: style.width, height: style.height };
}

function mouseEvent(type, clientX, clientY) {
    return new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
}

function press(dialog, clientX, clientY) {
    dialog.$header.dispatchEvent(mouseEvent("mousedown", clientX, clientY));
}

function moveTo(clientX, clientY) {
    document.dispatchEvent(mouseEvent("mousemove", clientX, clientY));
}

function release(clientX, clientY) {
    document.dispatchEvent(mouseEvent("mouseup", clientX, clientY));
}

describe("DockManager", () => {
    beforeAll(() => {
        global.ResizeObserver = FakeResizeObserver;
    });

    // Hiding a docked dialog used to take its element out of the zone, which the manager
    // read as a dialog closed for good: it was dropped from the side and never put back, so
    // pressing the button again showed nothing.
    test("a docked dialog hidden by its owner comes back when shown", async () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.attach(dialog);
        dock.dock(dialog, "left");

        expect(dock.getSide(dialog)).toBe("left");

        dialog.hide();

        expect(dialog.el.isConnected, "the element stays in the document").toBe(true);

        await tick();

        expect(dock.getSide(dialog), "and stays a member of the side").toBe("left");

        dialog.show();

        expect(dialog.el.isConnected).toBe(true);
        expect(dialog.el.style.display).toBe("flex");
        expect(dock.getSide(dialog)).toBe("left");
    });

    // A side whose only panel was hidden kept its zone, and the zone kept a rectangle of
    // nothing: the side counted as in use, so the edge stopped offering it, and its band was
    // too thin to point at. Nothing could be docked to that side again for the rest of the
    // session.
    test("a side whose panels are all hidden can be docked to again", async () => {
        const { host, dock } = mount();
        const panel = makeDialog(host, "Panel");
        const other = makeDialog(host, "Other");

        dock.attach(panel);
        dock.attach(other);
        dock.dock(panel, "left");

        expect(dock._dropAt(10, 400)?.side, "the left band answers while it is shown").toBe("left");

        panel.hide();
        await tick();

        expect(dock.freeRect.width, "and gives its room back when hidden").toBe(1000);
        expect(dock._dropAt(10, 400)?.side, "the free left edge offers itself again").toBe("left");

        const hint = dock._sideRect("left");

        expect(hint.width, "and the hint keeps the thickness the side was left at").toBe(200);
        expect(hint.height).toBe(800);

        dock.dock(other, "left");

        expect(dock.getSide(other)).toBe("left");
        expect(dock.getSide(panel), "the hidden one keeps its place in the side").toBe("left");
    });

    test("a dialog removed for good leaves the side", async () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.attach(dialog);
        dock.dock(dialog, "right");

        expect(dock.getSide(dialog)).toBe("right");

        dialog.el.remove();
        await tick();

        expect(dock.getSide(dialog)).toBeNull();
    });

    // The seam between two stacked panels used to be found by reading the first panel's
    // offsetTop, which forces the page to lay itself out on every move of the drag.
    test("the seam between stacked panels sits on their share boundary", async () => {
        const { host, dock } = mount();
        const top = makeDialog(host, "Top");
        const bottom = makeDialog(host, "Bottom");

        dock.attach(top);
        dock.attach(bottom);
        dock.dock(top, "left");
        dock.dock(bottom, "left");

        const splitters = [...host.querySelector(".og-dock-splitters").children];
        const seam = splitters.find((el) => el.className.includes("__h"));

        expect(seam, "the stack has an inner seam").toBeDefined();

        const center = parseFloat(seam.style.top) + parseFloat(seam.style.height) / 2;

        expect(center, "halfway down an 800px side shared evenly").toBeCloseTo(400, 1);
    });

    // Flex grow factors adding up to less than one leave the rest of the side empty, so a
    // panel left alone in a stack kept the half it had while its neighbour was shown.
    test("a panel left alone in a stack takes the whole side", async () => {
        const { host, dock } = mount();
        const top = makeDialog(host, "Top");
        const bottom = makeDialog(host, "Bottom");

        dock.attach(top);
        dock.attach(bottom);
        dock.dock(top, "left");
        dock.dock(bottom, "left");

        expect(parseFloat(top.el.style.flex), "half each while both are shown").toBeCloseTo(0.5, 2);

        bottom.hide();
        await tick();

        expect(parseFloat(top.el.style.flex), "all of it once alone").toBeCloseTo(1, 2);

        bottom.show();
        await tick();

        expect(parseFloat(top.el.style.flex), "half again when the other is back").toBeCloseTo(0.5, 2);
    });

    // Registration used to ride along with attach() alone, and the DOM observer that calls
    // it runs a tick late. A dialog docked in the meantime was in a side the manager had no
    // record of holding, so tearing the manager down walked straight past it and left it
    // sitting inside a zone element that was never taken apart.
    test("a dialog docked without attach() is put back by destroy()", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");
        const floating = floatingStyle(dialog);

        dock.dock(dialog, "left");

        expect(dock.isDocked(dialog)).toBe(true);
        expect(dialog.el.parentElement.className, "it moved into the side").toContain("og-dock");

        dock.destroy();

        expect(dock.isDocked(dialog)).toBe(false);
        expect(dock.getSide(dialog)).toBeNull();
        expect(host.querySelector(".og-dock"), "the side went with it").toBeNull();
        expect(dialog.el.parentElement, "and the dialog is a child of the host again").toBe(host);
        expect(floatingStyle(dialog), "at the rectangle it floated at").toEqual(floating);
    });

    // Same root cause seen from the other end: no registration meant no drag subscription,
    // so the dialog could be docked but never dragged back out.
    test("a dialog docked without attach() can still be dragged out", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.dock(dialog, "left");

        expect(dock.getSide(dialog)).toBe("left");

        dialog.events.dispatch(dialog.events.dragstart, dialog);

        expect(dock.getSide(dialog), "the drag took it out of the side").toBeNull();

        dialog.events.dispatch(dialog.events.dragend, dialog);
    });

    test("attach() twice subscribes each dialog event once", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        const seen = [];
        const onVisibility = dock._onDialogVisibility;

        dock._onDialogVisibility = (visible, sender) => {
            seen.push(visible);
            onVisibility(visible, sender);
        };

        dock.attach(dialog);
        dock.attach(dialog);

        dialog.hide();

        expect(seen, "one subscription, so one call per dispatch").toEqual([false]);
    });

    // The dialog's `dock` option is what it asks for, not what it gets: docking it somewhere
    // else before the observer has seen it used to be undone the moment attach() caught up.
    test("an explicit dock() outranks the dialog's own dock option", async () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel", { dock: "left" });
        const docked = [];

        dock.events.on("dock", (sender, side) => docked.push(side));

        dock.dock(dialog, "right");

        await tick();

        expect(dock.getSide(dialog)).toBe("right");
        expect(docked, "docked once, to the side it was told").toEqual(["right"]);
    });

    test("destroy() puts every dialog back and leaves nothing of the dock behind", () => {
        const addSpy = vi.spyOn(document, "addEventListener");
        const removeSpy = vi.spyOn(document, "removeEventListener");

        const { host, dock } = mount();

        const listened = addSpy.mock.calls.filter(([name]) => name === "pointerdown");

        expect(listened.length, "the manager watches the pointer while it lives").toBe(1);

        const left = makeDialog(host, "Left");
        const right = makeDialog(host, "Right");
        const free = makeDialog(host, "Free");

        dock.attach(left);
        dock.attach(right);
        dock.attach(free);
        dock.dock(left, "left");
        dock.dock(right, "right");

        expect(dock.getSide(left)).toBe("left");
        expect(dock.getSide(right)).toBe("right");
        expect(dock.getSide(free), "the third one was never docked").toBeNull();

        dock.destroy();

        for (const dialog of [left, right, free]) {
            expect(dock.isDocked(dialog)).toBe(false);
            expect(dock.getSide(dialog)).toBeNull();
            expect(dialog.el.parentElement).toBe(host);
            expect(dialog.el.classList.contains("og-ddialog__docked")).toBe(false);
        }

        expect(host.querySelector(".og-dock")).toBeNull();
        expect(host.querySelector(".og-dock-splitters")).toBeNull();
        expect(host.querySelector(".og-dock-hint")).toBeNull();

        expect(
            removeSpy.mock.calls.some(([name, fn]) => name === "pointerdown" && fn === listened[0][1]),
            "and stops watching once it is gone"
        ).toBe(true);

        addSpy.mockRestore();
        removeSpy.mockRestore();
    });

    test("undock() gives the side's room back and reports the free rectangle", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.attach(dialog);
        dock.dock(dialog, "left");

        expect(dock.freeRect.width, "the side took its band").toBe(800);

        const rects = [];

        dock.events.on("layout", (rect) => rects.push({ ...rect }));

        dock.undock(dialog);

        expect(dock.freeRect.width, "and gave it back").toBe(1000);
        expect(rects.length, "the layout was reported").toBeGreaterThan(0);
        expect(rects.at(-1), "with the whole host free again").toMatchObject({ width: 1000, height: 800 });
    });

    // A press on the header used to pop a docked dialog loose immediately, before the pointer
    // had moved at all - so a plain click to bring it to front undocked it as a side effect.
    test("a click on a docked dialog's header does not undock it", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.attach(dialog);
        dock.dock(dialog, "left");

        press(dialog, 100, 100);
        release(100, 100);

        expect(dock.getSide(dialog), "still on its side").toBe("left");
        expect(dialog.el.classList.contains("dragging")).toBe(false);
    });

    test("moving past the drag threshold undocks it and follows the pointer", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");

        dock.attach(dialog);
        dock.dock(dialog, "left");

        press(dialog, 100, 100);
        moveTo(103, 100);

        expect(dock.getSide(dialog), "short of the threshold, still docked").toBe("left");

        moveTo(140, 100);

        expect(dock.getSide(dialog), "past it, undocked").toBeNull();
        expect(dialog.el.classList.contains("dragging")).toBe(true);

        release(140, 100);

        expect(dialog.el.classList.contains("dragging")).toBe(false);
    });

    function dockStack(dock, host, side, count, options) {
        return Array.from({ length: count }, (_, i) => {
            const dialog = makeDialog(host, `Panel ${i}`, options);

            dock.dock(dialog, side);

            return dialog;
        });
    }

    function expectRatios(dock, dialogs, ratios) {
        dialogs.forEach((dialog, i) => expect(dock.getRatio(dialog)).toBeCloseTo(ratios[i], 10));
    }

    test("getRatio() is null for a dialog that is not docked, and setRatio() leaves it alone", () => {
        const { host, dock } = mount();
        const dialog = makeDialog(host, "Panel");
        const floating = floatingStyle(dialog);

        dock.setRatio(dialog, 0.5);

        expect(dock.getRatio(dialog)).toBeNull();
        expect(floatingStyle(dialog)).toEqual(floating);
    });

    test("a dialog alone in its side holds all of it", () => {
        const { host, dock } = mount();
        const [dialog] = dockStack(dock, host, "left", 1);

        dock.setRatio(dialog, 0.3);

        expect(dock.getRatio(dialog)).toBe(1);
    });

    test("setRatio() gives the rest to the others in proportion and moves the seam", () => {
        const { host, dock } = mount();
        const [a, b] = dockStack(dock, host, "left", 2);

        dock.setRatio(a, 0.7);

        expectRatios(dock, [a, b], [0.7, 0.3]);
        expect(parseFloat(a.el.style.flex)).toBeCloseTo(0.7, 10);
        expect(parseFloat(b.el.style.flex)).toBeCloseTo(0.3, 10);

        const seam = host.querySelector(".og-dock-splitter__h");

        expect(parseFloat(seam.style.top) + parseFloat(seam.style.height) / 2).toBeCloseTo(560, 5);
    });

    test("setRatio() keeps the proportion between the other dialogs", () => {
        const { host, dock } = mount();
        const dialogs = dockStack(dock, host, "left", 3);

        dock.setRatio(dialogs[0], 0.4);
        expectRatios(dock, dialogs, [0.4, 0.3, 0.3]);

        dock.setRatio(dialogs[2], 0.65);
        expectRatios(dock, dialogs, [0.2, 0.15, 0.65]);
    });

    test("setRatio() squeezes no dialog out of sight", () => {
        const { host, dock } = mount();
        const [a, b] = dockStack(dock, host, "left", 2);

        dock.setRatio(a, 5);
        expectRatios(dock, [a, b], [0.92, 0.08]);

        dock.setRatio(a, -1);
        expectRatios(dock, [a, b], [0.08, 0.92]);
    });

    test("a hidden dialog keeps its ratio", () => {
        const { host, dock } = mount();
        const [a, b] = dockStack(dock, host, "left", 2);

        dock.setRatio(a, 0.7);
        b.hide();

        expectRatios(dock, [a, b], [0.7, 0.3]);
        expect(parseFloat(a.el.style.flex), "while the shown one fills the side").toBe(1);
    });

    test.each([
        ["left", "width", 1000],
        ["right", "width", 1000],
        ["top", "height", 800],
        ["bottom", "height", 800]
    ])("setSideSize() sets the thickness of the %s side", (side, dimension, length) => {
        const { host, dock } = mount();

        dockStack(dock, host, side, 1);
        dock.setSideSize(side, 320);

        expect(dock.getSideSize(side)).toBe(320);
        expect(dock.freeRect[dimension]).toBe(length - 320);

        dock.setSideSize(side, 1);
        expect(dock.getSideSize(side)).toBe(60);

        dock.setSideSize(side, 5000);
        expect(dock.getSideSize(side)).toBe(length - 120);
    });

    test("a side with nothing docked and the center have no size", () => {
        const { host, dock } = mount();

        dockStack(dock, host, "center", 1);
        dock.setSideSize("center", 300);
        dock.setSideSize("top", 300);

        expect(dock.getSideSize("center")).toBe(0);
        expect(dock.getSideSize("top")).toBe(0);
        expect(dock.freeRect).toMatchObject({ width: 1000, height: 800 });
    });

    test("saved side sizes are restored in dock order", () => {
        const { host, dock } = mount();

        dockStack(dock, host, "left", 1, { width: 700 });
        dockStack(dock, host, "right", 1);

        dock.setSideSize("left", 300);
        dock.setSideSize("right", 500);

        expect(dock.getSideSize("left")).toBe(300);
        expect(dock.getSideSize("right")).toBe(500);
    });

    test("a side keeps its size while its dialogs are hidden", () => {
        const { host, dock } = mount();
        const [dialog] = dockStack(dock, host, "left", 1);

        dock.setSideSize("left", 320);
        dialog.hide();

        expect(dock.getSideSize("left")).toBe(320);

        dialog.show();

        expect(dock.freeRect.width).toBe(680);
    });
});
