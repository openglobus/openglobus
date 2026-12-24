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
import { MAX_SHADOW_MAPS } from "../../renderer/shadows/ShadowManager";
import { ShadowMap } from "../../renderer/shadows/ShadowMap";
import { clamp } from "../../math";
import { Control, type IControlParams } from "../Control";
import { ShadowCascadeDebug } from "./ShadowCascadeDebug";
import { ShadowCascadeFit, type IShadowCascadeFitParams } from "./ShadowCascadeFit";

const DEFAULT_TERRAIN_CASCADE_COUNT = 4;
const DEFAULT_NEAR_CASCADE_COUNT = 3;
const DEFAULT_SIZE = 2048;

const DEFAULT_TERRAIN_NORMAL_BIAS = 0.03;
const DEFAULT_NEAR_NORMAL_BIAS = 0.03;

export interface IPlanetCascadeShadowMapParams extends IControlParams, IShadowCascadeFitParams {
    terrainCascadeCount?: number;
    nearCascadeCount?: number;
    nearNormalBias?: number;
    terrainNormalBias?: number;
    size?: number;
    excludeLayers?: Vector[];
    debug?: boolean;
    showFrustums?: boolean;
}

/**
 * Sunlight shadows of the planet: shadow maps fitted every frame to what the camera sees, finer ones nearer.
 * @class
 *
 * @example
 * globus.planet.addControl(new control.PlanetCascadeShadowMap());
 *
 * @param {IPlanetCascadeShadowMapParams} [params] - Control parameters:
 * @param {number} [params.terrainCascadeCount=4] - How many terrain shadow maps may be used, maxTerrainCascades
 * changes it later.
 * @param {number} [params.nearCascadeCount=3] - How many shadow maps are added for near distance objects (see.nearDistance).
 * @param {number} [params.nearDistance=100] - Distance from the camera, in meters, covered by the near shadow maps.
 * @param {number} [params.nearNormalBias=0.03] - Offset of the shaded point along its normal, in meters, in the near shadow maps.
 * @param {number} [params.terrainNormalBias=0.03] - The same for the terrain shadow maps.
 * @param {number} [params.size=2048] - Side of a shadow map, in texels. All the shadow maps of the renderer have to be
 * of one size.
 * @param {Array.<Vector>} [params.excludeLayers] - Vector layers that cast no shadow.
 * @param {boolean} [params.debug=false] - Draws the slice borders and the map frames over the globe.
 * @param {boolean} [params.showFrustums=false] - Shows the frustums of the shadow cameras.
 */
export class PlanetCascadeShadowMap extends Control {
    public readonly fit: ShadowCascadeFit;
    public readonly shadowMaps: ShadowMap[];
    public nearNormalBias: number;
    public terrainNormalBias: number;

    protected _size: number;
    protected _excludeLayers: Vector[];
    protected _maxTerrainCascades: number;
    protected _nearCascadeCount: number;
    protected _showFrustums: boolean;
    protected _debug: ShadowCascadeDebug | null;

    constructor(params: IPlanetCascadeShadowMapParams = {}) {
        super({
            name: "PlanetCascadeShadowMap",
            autoActivate: true,
            ...params
        });

        this.fit = new ShadowCascadeFit(params);
        this.shadowMaps = [];

        this._size = params.size ?? DEFAULT_SIZE;
        this._excludeLayers = params.excludeLayers || [];
        this._maxTerrainCascades = params.terrainCascadeCount ?? DEFAULT_TERRAIN_CASCADE_COUNT;
        this._nearCascadeCount = params.nearCascadeCount ?? DEFAULT_NEAR_CASCADE_COUNT;
        this.nearNormalBias = params.nearNormalBias ?? DEFAULT_NEAR_NORMAL_BIAS;
        this.terrainNormalBias = params.terrainNormalBias ?? DEFAULT_TERRAIN_NORMAL_BIAS;
        this._showFrustums = params.showFrustums ?? false;
        this._debug = params.debug ? new ShadowCascadeDebug(this.fit) : null;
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

    /**
     * How many terrain shadow maps may be used.
     * @public
     */
    public get maxTerrainCascades(): number {
        return this._maxTerrainCascades;
    }

    public set maxTerrainCascades(count: number) {
        this._maxTerrainCascades = clamp(count, 0, MAX_SHADOW_MAPS);
        this._updateShadowMaps();
    }

    /**
     * How many shadow maps are for what is nearer than nearDistance.
     * @public
     */
    public get nearCascadeCount(): number {
        return this._nearCascadeCount;
    }

    public set nearCascadeCount(count: number) {
        this._nearCascadeCount = clamp(count, 0, MAX_SHADOW_MAPS);
        this._updateShadowMaps();
    }

    /**
     * Distance from the camera, in meters, covered by the near shadow maps.
     * @public
     */
    public get nearDistance(): number {
        return this.fit.nearDistance;
    }

    public set nearDistance(distance: number) {
        this.fit.nearDistance = distance;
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
        this.renderer!.events.on("predraw", this._onPreDraw, null, 1);
        this.renderer!.events.on("depthrange", this._onDepthRange);
        this.renderer!.requestRedraw();
    }

    public override ondeactivate() {
        super.ondeactivate();

        this.renderer!.events.off("predraw", this._onPreDraw);
        this.renderer!.events.off("depthrange", this._onDepthRange);
        this._debug?.remove();
        this._removeShadowMaps();
        this.renderer!.requestRedraw();
    }

    protected _getShadowMapCount(): number {
        return Math.min(this._nearCascadeCount + this._maxTerrainCascades, MAX_SHADOW_MAPS);
    }

    protected _updateShadowMaps() {
        if (this.isActive()) {
            this._createShadowMaps();
            this.renderer!.requestRedraw();
        }
    }

    protected _createShadowMaps() {
        for (let i = this.shadowMaps.length; i < this._getShadowMapCount(); i++) {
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
        let camera = this.planet!.camera;

        // The renderer and the planet move the camera later in the frame
        camera.checkFly();
        camera.checkTerrainCollision();
        camera.update();

        this._fitShadowMaps();
        this._debug?.draw(this.shadowMaps, camera);
    };

    protected _onDepthRange = () => {
        if (this.fit.isOutdated) {
            this.renderer!.requestRedraw();
        }
    };

    protected _fitShadowMaps() {
        let planet = this.planet!;
        let count = Math.min(this._getShadowMapCount(), this.shadowMaps.length);

        this.fit.fit(this.shadowMaps.slice(0, count), planet.camera, planet.sunPos, this._nearCascadeCount);

        for (let i = 0; i < count; i++) {
            const isNear = i < this._nearCascadeCount;
            this.shadowMaps[i].depthCamera.normalBias = isNear ? this.nearNormalBias : this.terrainNormalBias;
        }

        for (let i = count; i < this.shadowMaps.length; i++) {
            this.shadowMaps[i].enabled = false;
            this.shadowMaps[i].depthCamera.enabled = false;
        }
    }
}
