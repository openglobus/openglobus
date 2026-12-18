import { View } from "../../ui/View";
import type { PlanetCascadeShadowMap } from "./PlanetCascadeShadowMap";

const SIZES = [512, 1024, 2048, 4096];

const TEMPLATE = `<div class="og-cascade-shadow-panel">
    <label><input type="checkbox" name="frustums"/> frustums</label>
    <label><input type="checkbox" name="debug"/> debug (slices &amp; map frames)</label>
    <label><input type="checkbox" name="wireframe"/> wireframe</label>
    <label><input type="checkbox" name="viewAligned"/> view-aligned maps</label>
    <label>max footprint cascades <select name="maxFootprintCascades"></select></label>
    <label>map size <select name="size"></select></label>
    <label>min texels/px <input type="number" name="minTexels" step="0.05"/></label>
    <label>min texel, m <input type="number" name="minTexelSize" step="0.01"/></label>
    <label>bias offset, m <input type="number" name="biasOffset" step="1"/></label>
    <div class="og-cascade-shadow-panel__stats"></div>
</div>`;

function formatDepth(depth: number): string {
    return depth >= 10000 ? `${(depth / 1000).toFixed(1)}k` : `${Math.round(depth)}`;
}

/** Settings and readouts of PlanetCascadeShadowMap. */
export class PlanetCascadeShadowMapView extends View<PlanetCascadeShadowMap> {
    protected _statsText: string;

    constructor(control: PlanetCascadeShadowMap) {
        super({ model: control, template: TEMPLATE });
        this._statsText = "";
    }

    public override render(params?: any): this {
        super.render(params);

        let control = this.model;
        let fit = control.fit;

        this._bindCheckbox("frustums", control.showFrustums, (v) => (control.showFrustums = v));
        this._bindCheckbox("debug", control.debug, (v) => (control.debug = v));
        this._bindCheckbox("wireframe", false, (v) => this._setWireframe(v));
        this._bindCheckbox("viewAligned", fit.viewAlignedLightUp, (v) => (fit.viewAlignedLightUp = v));
        this._bindSelect(
            "maxFootprintCascades",
            Array.from({ length: control.footprintCascadeCount }, (_, i) => i + 1),
            control.maxFootprintCascades,
            (v) => (control.maxFootprintCascades = v)
        );
        this._bindSelect("size", SIZES, control.size, (v) => control.setSize(v));
        this._bindNumber("minTexels", fit.minTexelsPerPixel, (v) => (fit.minTexelsPerPixel = v));
        this._bindNumber("minTexelSize", fit.minTexelSize, (v) => (fit.minTexelSize = v));
        this._bindNumber("biasOffset", fit.depthBiasOffset, (v) => (fit.depthBiasOffset = v));

        return this;
    }

    public update() {
        let fit = this.model.fit;
        let lines = [
            `cascades: ${fit.cascadeCount}`,
            `texels/px: ${fit.texelsPerPixel.toFixed(2)}  falloff: ${fit.qualityFalloff.toFixed(2)}`
        ];

        for (let i = 0; i < fit.cascadeCount; i++) {
            let stats = fit.fits[i].stats;
            lines.push(
                `#${i} depth ${formatDepth(fit.depths[i])}..${formatDepth(fit.depths[i + 1])}  texel ${stats.texelWorldSize.toFixed(2)} m  box ${Math.round(stats.orthoWidth)} m`
            );
        }

        let text = lines.join("\n");

        if (text !== this._statsText) {
            this._statsText = text;
            this.select(".og-cascade-shadow-panel__stats")!.textContent = text;
        }
    }

    protected _bindCheckbox(name: string, value: boolean, onChange: (value: boolean) => void) {
        let input = this.select<HTMLInputElement>(`[name="${name}"]`)!;
        input.checked = value;
        input.addEventListener("change", () => {
            onChange(input.checked);
            this.model.renderer?.requestRedraw();
        });
    }

    protected _bindSelect(name: string, options: number[], value: number, onChange: (value: number) => void) {
        let select = this.select<HTMLSelectElement>(`[name="${name}"]`)!;
        select.innerHTML = options.map((option) => `<option value="${option}">${option}</option>`).join("");
        select.value = String(value);
        select.addEventListener("change", () => onChange(Number(select.value)));
    }

    protected _bindNumber(name: string, value: number, onChange: (value: number) => void) {
        let input = this.select<HTMLInputElement>(`[name="${name}"]`)!;
        input.value = String(value);
        input.addEventListener("change", () => {
            onChange(Number(input.value) || 0.0);
            this.model.renderer?.requestRedraw();
        });
    }

    protected _setWireframe(enabled: boolean) {
        let gl = this.model.renderer!.handler.gl!;
        this.model.planet!.setDrawMode(enabled ? gl.LINE_STRIP : gl.TRIANGLE_STRIP);
    }
}
