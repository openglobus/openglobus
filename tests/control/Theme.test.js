import { Theme } from "../../src/control/Theme";

function addTheme(options) {
    const ui = document.createElement("div");
    const buttons = document.createElement("div");

    document.body.appendChild(ui);
    ui.appendChild(buttons);

    const control = new Theme(options);

    control.renderer = {
        controls: {},
        events: { on() {}, off() {} },
        isInitialized: () => true,
        getUIContainer: () => ui,
        topRightContainer: () => buttons
    };
    control.oninit();

    return { control, ui, button: buttons.querySelector(".og-theme-button") };
}

function iconOf(button) {
    return button.querySelector("path").getAttribute("d").startsWith("M12 7c-2.76") ? "sun" : "moon";
}

afterEach(() => {
    document.body.innerHTML = "";
});

test("the button switches the theme of the ui container, and the icon is the theme it switches to", () => {
    const { ui, button } = addTheme();

    expect(ui.className).toBe("");
    expect(iconOf(button)).toBe("sun");

    button.dispatchEvent(new MouseEvent("click"));

    expect(ui.classList.contains("og-theme-light")).toBe(true);
    expect(iconOf(button)).toBe("moon");

    button.dispatchEvent(new MouseEvent("click"));

    expect(ui.classList.contains("og-theme-dark")).toBe(true);
    expect(ui.classList.contains("og-theme-light")).toBe(false);
    expect(iconOf(button)).toBe("sun");
});

test("the theme a page is already in is the one the control starts from", () => {
    document.body.classList.add("og-theme-light");

    const { control, button } = addTheme();

    expect(control.theme).toBe("light");
    expect(iconOf(button)).toBe("moon");

    button.dispatchEvent(new MouseEvent("click"));

    expect(control.theme).toBe("dark");

    document.body.classList.remove("og-theme-light");
});

test("the theme goes on the given element instead of the ui container", () => {
    const target = document.createElement("div");
    document.body.appendChild(target);

    const { control, ui } = addTheme({ target });

    control.theme = "light";

    expect(target.className).toBe("og-theme-light");
    expect(ui.className).toBe("");
});

test("a theme of any name works, the class is its name", () => {
    const { control, ui } = addTheme();

    control.theme = "solarized";

    expect(ui.className).toBe("og-theme-solarized");
    expect(control.theme).toBe("solarized");
});
