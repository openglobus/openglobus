import { getTheme, setTheme } from "../src/theme";

afterEach(() => {
    setTheme("og-theme-dark");
});

test("the default theme is the dark one", () => {
    expect(getTheme()).toBe("og-theme-dark");
});

test("setTheme puts the class on the body and takes off the previous one", () => {
    setTheme("og-theme-light");

    expect(document.body.className).toBe("og-theme-light");
    expect(getTheme()).toBe("og-theme-light");

    setTheme("my-theme");

    expect(document.body.className).toBe("my-theme");
    expect(getTheme()).toBe("my-theme");
});

test("setTheme leaves the other classes of the body alone", () => {
    document.body.classList.add("my-app");

    setTheme("og-theme-light");

    expect(document.body.classList.contains("my-app")).toBe(true);
    expect(document.body.classList.contains("og-theme-light")).toBe(true);

    document.body.classList.remove("my-app");
});
