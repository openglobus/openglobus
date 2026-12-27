import { LonLat } from "../LonLat";
import { Button } from "../ui/Button";
import { Control, type IControlParams } from "./Control";

const ICON_BUTTON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A8.99 8.99 0 0 0 13 3.06V1h-2v2.06A8.99 8.99 0 0 0 3.06 11H1v2h2.06A8.99 8.99 0 0 0 11 20.94V23h2v-2.06A8.99 8.99 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"/></svg>`;

const TITLE = "My location";

const PENDING_CLASS = "og-mylocation-button__pending";

const DEFAULT_MAX_ALTITUDE = 5000;

const DEFAULT_POSITION_OPTIONS: PositionOptions = {
    enableHighAccuracy: true,
    timeout: 10000
};

export interface IMyLocationParams extends IControlParams {
    maxAltitude?: number;
    positionOptions?: PositionOptions;
}

/**
 * Map button that requests the current position of the device and centers the map on it.
 *
 * The position is requested only by a click. Browsers provide it only to secure pages (https or localhost).
 * @class
 * @extends {Control}
 * @param {IMyLocationParams} [options] - Control options:
 * @param {number} [options.maxAltitude=5000] - Maximal camera altitude over the terrain at the position, in meters.
 * A camera that is already lower keeps its altitude.
 * @param {PositionOptions} [options.positionOptions] - Browser geolocation request options.
 */
export class MyLocation extends Control {
    public maxAltitude: number;

    protected _positionOptions: PositionOptions;
    protected _btn: Button | null;
    protected _isPending: boolean;

    /**
     * Identifies the last request, answers to the previous ones are ignored.
     */
    protected _requestId: number;

    constructor(options: IMyLocationParams = {}) {
        super({ name: "MyLocation", ...options });

        this.maxAltitude = options.maxAltitude ?? DEFAULT_MAX_ALTITUDE;
        this._positionOptions = { ...DEFAULT_POSITION_OPTIONS, ...options.positionOptions };
        this._btn = null;
        this._isPending = false;
        this._requestId = 0;
    }

    public override oninit() {
        this._btn = new Button({
            classList: ["og-map-button", "og-mylocation-button"],
            icon: ICON_BUTTON_SVG,
            title: TITLE
        });

        this._btn.appendTo(this.renderer!.topRightContainer());
        this._btn.events.on("click", this.locate);
    }

    public override onremove() {
        this._requestId++;
        this._isPending = false;

        this._btn && this._btn.remove();
        this._btn = null;
    }

    /**
     * Requests the current position and flies to it. Does nothing while the previous request is not answered.
     * @public
     */
    public locate = () => {
        if (this._isPending || !this.planet) return;

        if (!navigator.geolocation) {
            this._showError("geolocation is not supported");
            return;
        }

        const requestId = ++this._requestId;
        this._setPending(true);

        navigator.geolocation.getCurrentPosition(
            (position: GeolocationPosition) => {
                if (requestId !== this._requestId) return;
                this._setPending(false);
                this._setTitle(TITLE);
                void this._flyTo(position.coords.longitude, position.coords.latitude, requestId);
            },
            (error: GeolocationPositionError) => {
                if (requestId !== this._requestId) return;
                this._setPending(false);
                this._showError(error.message || "position is unavailable");
            },
            this._positionOptions
        );
    };

    protected async _flyTo(lon: number, lat: number, requestId: number) {
        const ground = await this.planet!.getHeightAboveELL(new LonLat(lon, lat));

        if (requestId !== this._requestId || !this.planet) return;

        const altitude = Math.min(this.planet.camera.getAltitude(), this.maxAltitude);
        this.planet.flyLonLat(new LonLat(lon, lat, ground + altitude));
    }

    protected _setPending(isPending: boolean) {
        this._isPending = isPending;
        this._btn?.el?.classList.toggle(PENDING_CLASS, isPending);
    }

    protected _setTitle(title: string) {
        if (this._btn?.el) {
            this._btn.el.title = title;
        }
    }

    protected _showError(message: string) {
        this._setTitle(`${TITLE}: ${message}`);
        console.warn(`MyLocation: ${message}`);
    }
}
