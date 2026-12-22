import { SHADOW_METHODS } from "../../renderer/shadows/ShadowManager";
import { Checkbox } from "../../ui/Checkbox";
import { Input } from "../../ui/Input";
import { View } from "../../ui/View";
import type { PlanetCascadeShadowMap } from "./PlanetCascadeShadowMap";

const TERRAIN_CASCADE_COUNTS = [1, 2, 3, 4, 5, 6];
const NEAR_CASCADE_COUNTS = [0, 1, 2, 3, 4];
const SIZES = [2048, 4096];
const DEPTH_TILE_COUNTS = [8, 16, 24, 32, 48];

const TEMPLATE = `<div class="og-cascade-shadow">
    <div class="og-cascade-shadow__options"></div>
    <div class="og-cascade-shadow__stats"></div>
</div>`;

const SELECT_TEMPLATE = `<div class="og-input">
    <div class="og-input-label">{label}</div>
    <select>{options}</select>
</div>`;

function formatDepth(depth: number): string {
    return depth >= 10000 ? `${(depth / 1000).toFixed(1)}k` : depth.toFixed(depth < 10 ? 1 : 0);
}

function formatTexelSize(size: number): string {
    return size < 0.1 ? `${(size * 1000).toFixed(1)} mm` : `${size.toFixed(2)} m`;
}

/** Settings and readouts of PlanetCascadeShadowMap. */
export class PlanetCascadeShadowMapView extends View<PlanetCascadeShadowMap> {
    protected _activeCheckbox: Checkbox | null;
    protected _statsText: string;

    constructor(control: PlanetCascadeShadowMap) {
        super({ model: control, template: TEMPLATE });
        this._activeCheckbox = null;
        this._statsText = "";
    }

    public override render(params?: any): this {
        super.render(params);

        let control = this.model;
        let fit = control.fit;
        let shadows = control.renderer!.shadows;
        let depthRange = control.renderer!.depthRange;

        this._activeCheckbox = this._addCheckbox("Enabled", control.isActive(), (v) =>
            v ? control.activate() : control.deactivate()
        );
        this._addCheckbox("Frustums", control.showFrustums, (v) => (control.showFrustums = v));
        this._addCheckbox("Debug (slices and map frames)", control.debug, (v) => (control.debug = v));
        this._addCheckbox("Wireframe", false, (v) => this._setWireframe(v));
        this._addSelect(
            "Max terrain cascades",
            TERRAIN_CASCADE_COUNTS,
            control.maxTerrainCascades,
            (v) => (control.maxTerrainCascades = v)
        );
        this._addSelect(
            "Near cascades",
            NEAR_CASCADE_COUNTS,
            control.nearCascadeCount,
            (v) => (control.nearCascadeCount = v)
        );
        this._addNumber("Near distance, m", control.nearDistance, 10, (v) => (control.nearDistance = v));
        this._addNumber("Near normal bias, m", control.nearNormalBias, 0.01, (v) => (control.nearNormalBias = v));
        this._addNumber(
            "Terrain normal bias, m",
            control.terrainNormalBias,
            0.01,
            (v) => (control.terrainNormalBias = v)
        );
        this._addSelect("Shadow method", SHADOW_METHODS, shadows.method, (v) => (shadows.method = v));
        this._addSelect("Map size", SIZES, control.size, (v) => control.setSize(v));
        this._addSelect("Depth tiles", DEPTH_TILE_COUNTS, depthRange.tileCount, (v) => {
            depthRange.tileCount = v;
            control.renderer!.requestRedraw();
        });
        this._addNumber("Min texels per pixel", fit.minTexelsPerPixel, 0.05, (v) => (fit.minTexelsPerPixel = v));
        this._addNumber("Min texel size, m", fit.minTexelSize, 0.01, (v) => (fit.minTexelSize = v));
        this._addNumber("Bias offset, m", fit.depthBiasOffset, 1, (v) => (fit.depthBiasOffset = v));

        return this;
    }

    public update() {
        this._activeCheckbox!.checked = this.model.isActive();

        let text = this.model.isActive() ? this._getStats() : "";

        if (text !== this._statsText) {
            this._statsText = text;
            this.select(".og-cascade-shadow__stats")!.textContent = text;
        }
    }

    protected _getStats(): string {
        let fit = this.model.fit;
        let lines = [
            `cascades: ${this.model.shadowMaps.filter((s) => s.enabled).length}`,
            `texels/px: ${fit.texelsPerPixel.toFixed(2)}  falloff: ${fit.qualityFalloff.toFixed(2)}`
        ];

        for (let i = 0; i < fit.cascadeCount; i++) {
            if (!this.model.shadowMaps[i].enabled) {
                continue;
            }

            let stats = fit.fits[i].stats;
            lines.push(
                `#${i} depth ${formatDepth(fit.depths.get(i))}..${formatDepth(fit.depths.get(i + 1))}  texel ${formatTexelSize(stats.texelWorldSize)}  box ${formatDepth(stats.orthoWidth)} m`
            );
        }

        return lines.join("\n");
    }

    protected get $options(): HTMLElement {
        return this.select(".og-cascade-shadow__options")!;
    }

    protected _addCheckbox(label: string, checked: boolean, onChange: (value: boolean) => void): Checkbox {
        let checkbox = new Checkbox({ label, checked });
        checkbox.appendTo(this.$options);
        checkbox.events.on("change", (value: boolean) => {
            onChange(value);
            this.model.renderer?.requestRedraw();
        });
        return checkbox;
    }

    protected _addNumber(label: string, value: number, step: number, onChange: (value: number) => void) {
        let input = new Input({ label, type: "number", value: String(value), step });
        input.appendTo(this.$options);
        input.events.on("change", (value: string) => {
            onChange(Number(value));
            this.model.renderer?.requestRedraw();
        });
    }

    protected _addSelect<T extends number | string>(
        label: string,
        values: readonly T[],
        value: T,
        onChange: (value: T) => void
    ) {
        let options = values.map((v) => `<option value="${v}">${v}</option>`).join("");
        let el = View.parseHTML(View.getHTML(SELECT_TEMPLATE, { label, options }))[0];
        let select = el.querySelector("select")!;
        select.value = String(value);
        select.addEventListener("change", () => onChange(values[select.selectedIndex]));
        this.$options.appendChild(el);
    }

    protected _setWireframe(enabled: boolean) {
        let gl = this.model.renderer!.handler.gl!;
        this.model.planet!.setDrawMode(enabled ? gl.LINE_STRIP : gl.TRIANGLE_STRIP);
    }
}
