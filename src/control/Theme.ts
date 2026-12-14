import { Button } from "../ui/Button";
import { Control, type IControlParams } from "./Control";

const ICON_SUN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37c-.39-.39-1.03-.39-1.41 0-.39.39-.39 1.03 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0 .39-.39.39-1.03 0-1.41l-1.06-1.06zm1.06-10.96c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36c.39-.39.39-1.03 0-1.41-.39-.39-1.03-.39-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z"/></svg>`;

const ICON_MOON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-2.98 0-5.4-2.42-5.4-5.4 0-1.81.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z"/></svg>`;

const THEME_PREFIX = "og-theme-";

const DARK = "dark";
const LIGHT = "light";

export interface IThemeParams extends IControlParams {
    /** Element the theme class goes on, the ui container of the map by default */
    target?: HTMLElement;
}

/**
 * Switches the ui between the dark and the light theme. The icon is the theme it switches to:
 * the sun in the dark one, the moon in the light one.
 *
 * A theme is a class that sets the og css variables, so a theme of your own needs no control:
 * put its class on the body, or give the control the element to keep it on. The icon follows
 * the control, a theme put on from somewhere else leaves it where it was.
 *
 * @example
 * planet.addControl(new control.Theme());
 * theme.theme = "solarized";
 */
export class Theme extends Control {
    protected _btn: Button;
    protected _target: HTMLElement | null;

    constructor(options: IThemeParams = {}) {
        super({
            name: "theme",
            ...options
        });

        this._target = options.target || null;

        this._btn = new Button({
            classList: ["og-map-button", "og-theme-button"],
            icon: ICON_SUN_SVG
        });
    }

    public override oninit() {
        if (!this._target) {
            this._target = this.renderer!.getUIContainer();
        }

        this._btn.appendTo(this.renderer!.topRightContainer());
        this._btn.events.on("click", this._onClick);

        this._syncButton();
    }

    public override onremove() {
        this._btn.events.off("click", this._onClick);
        this._btn.remove();
    }

    /**
     * Theme the ui renders with: the nearest og-theme-* class above the target, or the default dark.
     */
    public get theme(): string {
        for (let el: Element | null = this._target; el; el = el.parentElement) {
            for (let i = 0; i < el.classList.length; i++) {
                const cls = el.classList[i];
                if (cls.startsWith(THEME_PREFIX) && cls.length > THEME_PREFIX.length) {
                    return cls.slice(THEME_PREFIX.length);
                }
            }
        }
        return DARK;
    }

    public set theme(name: string) {
        const target = this._target;
        if (!target) {
            return;
        }

        for (let i = target.classList.length - 1; i >= 0; i--) {
            const cls = target.classList[i];
            if (cls.startsWith(THEME_PREFIX)) {
                target.classList.remove(cls);
            }
        }

        target.classList.add(THEME_PREFIX + name);

        this._syncButton();
    }

    protected _syncButton() {
        const isLight = this.theme === LIGHT;

        if (this._btn.$icon) {
            this._btn.$icon.innerHTML = isLight ? ICON_MOON_SVG : ICON_SUN_SVG;
        }
        if (this._btn.el) {
            this._btn.el.title = isLight ? "Dark theme" : "Light theme";
        }
    }

    protected _onClick = () => {
        this.theme = this.theme === LIGHT ? DARK : LIGHT;
    };
}
