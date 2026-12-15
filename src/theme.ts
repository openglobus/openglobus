let current = "og-theme-dark";

/**
 * Switches the ui theme: puts the theme class on the body.
 *
 * A theme of your own is a class of its own, ".my-theme" with the og css variables it overrides.
 *
 * @param {string} themeName - Theme class name.
 *
 * @example
 * og.setTheme("og-theme-light");
 * og.setTheme("my-theme");
 */
export function setTheme(themeName: string) {
    document.body.classList.remove(current);
    document.body.classList.add(themeName);
    current = themeName;
}

/**
 * Theme class the ui renders with.
 *
 * @returns {string}
 */
export function getTheme(): string {
    return current;
}
