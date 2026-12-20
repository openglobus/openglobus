import { Theme } from "../../src/control/Theme";
import { setTheme } from "../../src/theme";

function addTheme() {
    const buttons = document.createElement("div");
    document.body.appendChild(buttons);

    const control = new Theme();

    control.renderer = {
        controls: {},
        events: { on() {}, off() {} },
        isInitialized: () => true,
        topRightContainer: () => buttons
    };
    control.oninit();

    return { control, button: buttons.querySelector(".og-theme-button") };
}

function iconOf(button) {
    return button.querySelector("path").getAttribute("d").startsWith("M12 7c-2.76") ? "sun" : "moon";
}

afterEach(() => {
    setTheme("og-theme-dark");
    document.body.innerHTML = "";
});

test("the button switches the theme of the body, and the icon is the theme it switches to", () => {
    const { button } = addTheme();

    expect(iconOf(button)).toBe("sun");

    button.dispatchEvent(new MouseEvent("click"));

    expect(document.body.classList.contains("og-theme-light")).toBe(true);
    expect(iconOf(button)).toBe("moon");

    button.dispatchEvent(new MouseEvent("click"));

    expect(document.body.classList.contains("og-theme-dark")).toBe(true);
    expect(document.body.classList.contains("og-theme-light")).toBe(false);
    expect(iconOf(button)).toBe("sun");
});

test("the control fires themechange when its button switches the theme", () => {
    const { control, button } = addTheme();
    const fired = [];
    control.events.on("themechange", (...args) => fired.push(args));

    button.dispatchEvent(new MouseEvent("click"));
    button.dispatchEvent(new MouseEvent("click"));

    expect(fired).toEqual([
        ["og-theme-light", "og-theme-dark", control],
        ["og-theme-dark", "og-theme-light", control]
    ]);
});

test("the theme the page is already in is the one the control starts from", () => {
    setTheme("og-theme-light");

    const { button } = addTheme();

    expect(iconOf(button)).toBe("moon");

    button.dispatchEvent(new MouseEvent("click"));

    expect(document.body.classList.contains("og-theme-dark")).toBe(true);
    expect(iconOf(button)).toBe("sun");
});
