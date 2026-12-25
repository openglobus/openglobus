import { Dialog } from "../../ui/Dialog";
import { ToggleButton } from "../../ui/ToggleButton";
import { Control, type IControlParams } from "../Control";
import type { PlanetCascadeShadowMap } from "./PlanetCascadeShadowMap";
import { PlanetCascadeShadowMapView } from "./PlanetCascadeShadowMapView";

const ICON_BUTTON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18V4a8 8 0 0 1 0 16z"/></svg>`;

/**
 * Settings dialog of the PlanetCascadeShadowMap control the renderer has.
 * @class
 *
 * @example
 * globus.planet.addControl(new control.PlanetCascadeShadowMap());
 * globus.planet.addControl(new control.PlanetCascadeShadowMapConfig());
 */
export class PlanetCascadeShadowMapConfig extends Control {
    protected _toggleBtn: ToggleButton;
    protected _dialog: Dialog<null>;
    protected _view: PlanetCascadeShadowMapView | null;

    constructor(params: IControlParams = {}) {
        super({
            name: "PlanetCascadeShadowMapConfig",
            ...params
        });

        this._view = null;

        this._toggleBtn = new ToggleButton({
            classList: ["og-map-button", "og-cascade-shadow_button"],
            icon: ICON_BUTTON_SVG,
            title: "Shadows"
        });

        this._dialog = new Dialog({
            title: "Shadows",
            visible: false,
            useHide: true,
            top: 120,
            left: 60,
            width: 420
        });

        this._toggleBtn.events.on("change", (isActive: boolean) => this._dialog.setVisibility(isActive));
        this._dialog.events.on("visibility", this._onVisibility);
    }

    public override oninit() {
        this._toggleBtn.appendTo(this.renderer!.topLeftContainer());
        this._dialog.appendTo(this.renderer!.getUIContainer());
        this.renderer!.events.on("postdraw", this._onPostDraw);
    }

    public override onremove() {
        if (!this._initialized) return;

        this.renderer!.events.off("postdraw", this._onPostDraw);
        this._dialog.hide();
        this._dialog.remove();
        this._toggleBtn.remove();
        this._view?.remove();
        this._view = null;
    }

    protected _onVisibility = (visible: boolean) => {
        this._toggleBtn.setActive(visible);

        if (visible) {
            this._dialog.positionNearElementOnFirstOpen(this._toggleBtn.el, this.renderer!.getUIContainer());
            this._updateView();
        }
    };

    protected _onPostDraw = () => {
        if (this._dialog.getVisibility()) {
            this._updateView();
        }
    };

    protected _updateView() {
        const shadows = this.renderer!.controls.PlanetCascadeShadowMap as PlanetCascadeShadowMap | undefined;

        if (shadows !== this._view?.model) {
            this._view?.remove();
            this._view = shadows ? new PlanetCascadeShadowMapView(shadows) : null;
            this._view?.appendTo(this._dialog.container!);
        }

        this._view?.update();
    }
}
