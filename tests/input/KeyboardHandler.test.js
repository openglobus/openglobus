import { KeyboardHandler } from "../../src/input/KeyboardHandler";
import { input } from "../../src/input/input";

test('Testing KeyboardHadler instantiating', () => {
    let kb = new KeyboardHandler();
    expect(true).toBe(true);
});

test('Testing KeyboardHadler add/remove keypress event', () => {
    let kb = new KeyboardHandler();
    const _onPressKey_W = () => {
    };

    kb.addEvent("keypress", input.KEY_W, _onPressKey_W);
    let callbacks = kb.getPressedKeysCallbacks();

    expect(callbacks[input.KEY_W].length).toBe(1);
    expect(callbacks[input.KEY_W][0].callback).toBe(_onPressKey_W);

    kb.removeEvent("keypress", input.KEY_W, _onPressKey_W);
    callbacks = kb.getPressedKeysCallbacks();

    expect(callbacks[input.KEY_W].length).toBe(0);
});

test('Testing KeyboardHadler multiple add/remove callbacks binding on the same key for keypress event', () => {
    let kb = new KeyboardHandler();

    const _onPressKey_W_test1 = () => {
    };

    const _onPressKey_W_test2 = () => {
    };

    kb.addEvent("keypress", input.KEY_W, _onPressKey_W_test1);
    kb.addEvent("keypress", input.KEY_W, _onPressKey_W_test2);

    let callbacks = kb.getPressedKeysCallbacks();

    expect(callbacks[input.KEY_W].length).toBe(2);

    kb.removeEvent("keypress", input.KEY_W, _onPressKey_W_test1);
    callbacks = kb.getPressedKeysCallbacks();

    expect(callbacks[input.KEY_W].length).toBe(1);
    expect(callbacks[input.KEY_W][0].callback).toBe(_onPressKey_W_test2);

    kb.removeEvent("keypress", input.KEY_W, _onPressKey_W_test2);
    callbacks = kb.getPressedKeysCallbacks();
    expect(callbacks[input.KEY_W].length).toBe(0);
});

test('Testing KeyboardHadler removeEvent after destroy does not throw', () => {
    let kb = new KeyboardHandler();

    const _onFreeKey_F = () => {
    };

    const _onPressKey_W = () => {
    };

    kb.addEvent("keyfree", input.KEY_F, _onFreeKey_F);
    kb.addEvent("keypress", input.KEY_W, _onPressKey_W);

    expect(kb.getUnpressedKeysCallbacks()[input.KEY_F].length).toBe(1);
    expect(kb.getPressedKeysCallbacks()[input.KEY_W].length).toBe(1);

    kb.destroy();

    // Controls may unbind their key events after the handler has been destroyed
    expect(() => kb.removeEvent("keyfree", input.KEY_F, _onFreeKey_F)).not.toThrow();
    expect(() => kb.removeEvent("keypress", input.KEY_W, _onPressKey_W)).not.toThrow();

    expect(kb.getUnpressedKeysCallbacks()).toEqual({});
    expect(kb.getPressedKeysCallbacks()).toEqual({});
});

test('Testing KeyboardHadler removeEvent with a missing callbacks map does not throw', () => {
    let kb = new KeyboardHandler();

    const _onFreeKey_F = () => {
    };

    kb.addEvent("keyfree", input.KEY_F, _onFreeKey_F);

    // The stamp is still cached, but the callbacks map for the key code is gone
    delete kb.getUnpressedKeysCallbacks()[input.KEY_F];

    expect(() => kb.removeEvent("keyfree", input.KEY_F, _onFreeKey_F)).not.toThrow();
});

describe("KeyboardHandler and text fields", () => {
    let kb, onFree;

    const send = (type, target) =>
        target.dispatchEvent(new KeyboardEvent(type, { keyCode: input.KEY_F, bubbles: true, composed: true }));

    const append = (tag, options = {}) => document.body.appendChild(Object.assign(document.createElement(tag), options));

    beforeEach(() => {
        kb = new KeyboardHandler();
        onFree = vi.fn();
        kb.addEvent("keyfree", input.KEY_F, onFree);
    });

    afterEach(() => {
        kb.destroy();
        document.body.replaceChildren();
    });

    test.each([
        ["text input", () => append("input")],
        ["search input", () => append("input", { type: "search" })],
        ["textarea", () => append("textarea")],
        // jsdom has no isContentEditable
        ["contenteditable element", () => append("div", { isContentEditable: true })],
        [
            "text input inside a shadow root",
            () => append("div").attachShadow({ mode: "open" }).appendChild(document.createElement("input"))
        ]
    ])("ignores a key typed into a %s", (_name, create) => {
        const el = create();

        send("keydown", el);
        expect(kb.isKeyPressed(input.KEY_F)).toBeFalsy();

        send("keyup", el);
        expect(onFree).not.toHaveBeenCalled();
    });

    test.each([
        ["the page", () => document.body],
        ["a button", () => append("button")],
        ["a checkbox", () => append("input", { type: "checkbox" })],
        ["a range input", () => append("input", { type: "range" })]
    ])("handles a key pressed on %s", (_name, create) => {
        const el = create();

        send("keydown", el);
        expect(kb.isKeyPressed(input.KEY_F)).toBe(true);

        send("keyup", el);
        expect(onFree).toHaveBeenCalledTimes(1);
    });

    test("releases a key when the focus moves to a text field before keyup", () => {
        send("keydown", document.body);
        send("keyup", append("input"));

        expect(onFree).toHaveBeenCalledTimes(1);
        expect(kb.isKeyPressed(input.KEY_F)).toBe(false);
    });
});
