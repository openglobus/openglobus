/*
 * Copyright 2026 Michael Gevlich
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { Vector } from "../../layer/Vector";
import { ShadowMap } from "../../renderer/shadows/ShadowMap";
import { Control, type IControlParams } from "../Control";
import { PlanetCascadeShadowMapView } from "./PlanetCascadeShadowMapView";
import { ShadowCascadeDebug } from "./ShadowCascadeDebug";
import { ShadowCascadeFit, type IShadowCascadeFitParams } from "./ShadowCascadeFit";

const DEFAULT_FOOTPRINT_CASCADE_COUNT = 4;
const DEFAULT_SIZE = 2048;

export interface IPlanetCascadeShadowMapParams extends IControlParams, IShadowCascadeFitParams {
    footprintCascadeCount?: number;
    size?: number;
    excludeLayers?: Vector[];
    debug?: boolean;
    showFrustums?: boolean;
    panel?: boolean;
}

/**
 * Sunlight shadows of the planet: shadow maps fitted every frame to what the camera sees, finer ones nearer.
 * @class
 *
 * @example
 * globus.planet.addControl(new control.PlanetCascadeShadowMap());
 *
 * @param {IPlanetCascadeShadowMapParams} [params] - Control parameters:
 * @param {number} [params.footprintCascadeCount=4] - Number of shadow maps.
 * @param {number} [params.size=2048] - Side of a shadow map, in texels. All the shadow maps of the renderer have to be
 * of one size.
 * @param {Array.<Vector>} [params.excludeLayers] - Vector layers that cast no shadow.
 * @param {boolean} [params.debug=false] - Draws the slice borders and the map frames over the globe.
 * @param {boolean} [params.showFrustums=false] - Shows the frustums of the shadow cameras.
 * @param {boolean} [params.panel=false] - Shows the settings panel.
 */
export class PlanetCascadeShadowMap extends Control {
    public readonly footprintCascadeCount: number;
    public readonly fit: ShadowCascadeFit;
    public readonly shadowMaps: ShadowMap[];

    protected _size: number;
    protected _excludeLayers: Vector[];
    protected _maxFootprintCascades: number;
    protected _showFrustums: boolean;
    protected _debug: ShadowCascadeDebug | null;
    protected _panel: PlanetCascadeShadowMapView | null;

    constructor(params: IPlanetCascadeShadowMapParams = {}) {
        super({
            name: "PlanetCascadeShadowMap",
            autoActivate: true,
            ...params
        });

        this.footprintCascadeCount = params.footprintCascadeCount ?? DEFAULT_FOOTPRINT_CASCADE_COUNT;
        this.fit = new ShadowCascadeFit(params);
        this.shadowMaps = [];

        this._size = params.size ?? DEFAULT_SIZE;
        this._excludeLayers = params.excludeLayers || [];
        this._maxFootprintCascades = this.footprintCascadeCount;
        this._showFrustums = params.showFrustums ?? false;
        this._debug = params.debug ? new ShadowCascadeDebug(this.fit) : null;
        this._panel = params.panel ? new PlanetCascadeShadowMapView(this) : null;
    }

    public get size(): number {
        return this._size;
    }

    /**
     * Sets the size of the shadow maps. All the shadow maps of the renderer get it.
     * @param {number} size - Side of a shadow map, in texels.
     */
    public setSize(size: number) {
        this._size = size;

        if (this.shadowMaps.length) {
            this.renderer!.shadows.setSize(size);
        }
    }

    /** How many of the shadow maps may be used. */
    public get maxFootprintCascades(): number {
        return this._maxFootprintCascades;
    }

    public set maxFootprintCascades(count: number) {
        this._maxFootprintCascades = Math.min(Math.max(count, 0), this.footprintCascadeCount);
        this.renderer?.requestRedraw();
    }

    public get debug(): boolean {
        return !!this._debug;
    }

    public set debug(debug: boolean) {
        if (debug === !!this._debug) return;

        this._debug?.remove();
        this._debug = debug ? new ShadowCascadeDebug(this.fit) : null;
        this.renderer?.requestRedraw();
    }

    public get showFrustums(): boolean {
        return this._showFrustums;
    }

    public set showFrustums(show: boolean) {
        this._showFrustums = show;

        for (let i = 0; i < this.shadowMaps.length; i++) {
            this.shadowMaps[i].depthCamera.showFrustum = show;
        }

        this.renderer?.requestRedraw();
    }

    public override onactivate() {
        super.onactivate();

        this._createShadowMaps();
        this._panel?.appendTo(this.renderer!.getUIContainer());
        this.renderer!.events.on("predraw", this._onPreDraw, null, -1);
        this.renderer!.requestRedraw();
    }

    public override ondeactivate() {
        super.ondeactivate();

        this.renderer!.events.off("predraw", this._onPreDraw);
        this._panel?.remove();
        this._debug?.remove();
        this._removeShadowMaps();
        this.renderer!.depthRangeEnabled = false;
        this.renderer!.requestRedraw();
    }

    protected _createShadowMaps() {
        for (let i = 0; i < this.footprintCascadeCount; i++) {
            let shadowMap = new ShadowMap({
                depthCamera: {
                    enableSegmentSkirts: true,
                    enableSegmentFaceCulling: false,
                    width: this._size,
                    height: this._size,
                    near: 1000,
                    far: 500000,
                    focusDistance: 100000,
                    isOrthographic: true,
                    showFrustum: this._showFrustums,
                    showFootprint: false,
                    excludeLayers: this._excludeLayers
                }
            });

            if (this.renderer!.shadows.add(shadowMap) === -1) {
                break;
            }

            this.shadowMaps.push(shadowMap);
        }
    }

    protected _removeShadowMaps() {
        for (let i = 0; i < this.shadowMaps.length; i++) {
            this.renderer!.shadows.remove(this.shadowMaps[i]);
        }

        this.shadowMaps.length = 0;
    }

    protected _onPreDraw = () => {
        this._fitShadowMaps();
        this._debug?.draw(this.shadowMaps, this.planet!.camera);
        this._panel?.update();
    };

    protected _fitShadowMaps() {
        let planet = this.planet!;

        this.fit.fit(this.shadowMaps.slice(0, this._maxFootprintCascades), planet.camera, planet.sunPos);

        for (let i = this._maxFootprintCascades; i < this.shadowMaps.length; i++) {
            this.shadowMaps[i].enabled = false;
            this.shadowMaps[i].depthCamera.enabled = false;
        }
    }
}
