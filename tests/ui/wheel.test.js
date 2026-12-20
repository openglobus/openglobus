import { Input } from "../../src/ui/Input";
import { Slider } from "../../src/ui/Slider";

// jsdom has no ResizeObserver, and Slider creates one in its constructor.
beforeAll(() => {
    if (typeof globalThis.ResizeObserver === "undefined") {
        globalThis.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    }
});

afterEach(() => {
    document.body.innerHTML = "";
});

function add(view) {
    view.appendTo(document.body);

    const fired = [];
    view.events.on("change", (value) => fired.push(value));

    return { view, fired };
}

function wheelOver(el, wheelDelta = 120) {
    const bubbled = [];
    const onWheel = (e) => bubbled.push(e);
    document.body.addEventListener("wheel", onWheel);

    const e = new WheelEvent("wheel", { bubbles: true, cancelable: true });
    // jsdom has no wheelDelta
    Object.defineProperty(e, "wheelDelta", { value: wheelDelta });
    el.dispatchEvent(e);

    document.body.removeEventListener("wheel", onWheel);

    return { e, bubbled };
}

describe("Input", () => {
    test.each([
        { type: "text", focused: false },
        { type: "text", focused: true },
        { type: "number", focused: false }
    ])("the wheel scrolls the page and does not reach a parent listener, %o", ({ type, focused }) => {
        const { view, fired } = add(new Input({ type, value: "5" }));
        if (focused) view.$input.focus();

        const { e, bubbled } = wheelOver(view.$input);

        expect(e.defaultPrevented).toBe(false);
        expect(bubbled.length).toBe(0);
        expect(view.value).toBe("5");
        expect(fired).toEqual([]);
    });

    test("the browser does not step a focused number input on the wheel", () => {
        const { view } = add(new Input({ type: "number", value: "5" }));
        view.$input.focus();

        const { e, bubbled } = wheelOver(view.$input);

        expect(e.defaultPrevented).toBe(true);
        expect(bubbled.length).toBe(0);
    });

    test("the wheel over the label scrolls the page while the number input is focused", () => {
        const { view } = add(new Input({ type: "number", label: "Size", value: "5" }));
        view.$input.focus();

        const { e, bubbled } = wheelOver(view.$label);

        expect(e.defaultPrevented).toBe(false);
        expect(bubbled.length).toBe(0);
    });
});

describe("Slider", () => {
    test("the wheel over a slider that is not focused scrolls the page and keeps the value", () => {
        const { view, fired } = add(new Slider({ value: 50, max: 100 }));

        const { e, bubbled } = wheelOver(view.$panel);

        expect(e.defaultPrevented).toBe(false);
        expect(bubbled.length).toBe(0);
        expect(view.value).toBe(50);
        expect(fired).toEqual([]);
    });

    test.each([
        { wheelDelta: 120, value: 51 },
        { wheelDelta: -120, value: 49 }
    ])("the wheel over a focused slider changes the value, %o", ({ wheelDelta, value }) => {
        const { view, fired } = add(new Slider({ value: 50, max: 100 }));
        view.$input.focus();

        const { e, bubbled } = wheelOver(view.$panel, wheelDelta);

        expect(e.defaultPrevented).toBe(true);
        expect(bubbled.length).toBe(0);
        expect(view.value).toBe(value);
        expect(fired).toEqual([value]);
    });

    test("a press on the track focuses the slider, and the wheel scrolls again after blur", () => {
        const { view } = add(new Slider({ value: 50, max: 100 }));

        view.$panel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        document.dispatchEvent(new MouseEvent("mouseup"));
        expect(document.activeElement).toBe(view.$panel);
        expect(wheelOver(view.$panel).e.defaultPrevented).toBe(true);

        view.$panel.blur();
        expect(wheelOver(view.$panel).e.defaultPrevented).toBe(false);
    });
});
