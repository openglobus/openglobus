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

import type { PlanetCamera } from "../../camera/PlanetCamera";
import type { ShadowMap } from "../../renderer/shadows/ShadowMap";
import { QueueArray } from "../../QueueArray";
import { RADIANS_HALF } from "../../math";
import type { Vec3 } from "../../math/Vec3";
import { ShadowCameraFit, type IShadowCameraFitParams } from "./ShadowCameraFit";
import { ViewDepthTiles } from "./ViewDepthTiles";

const SPLIT_SEARCH_STEPS = 8;
const QUALITY_SEARCH_STEPS = 6;

/** Steepest quality falloff. Past it all the slices get coarser together, so that the far ones are not starved. */
const MIN_QUALITY_FALLOFF = 0.85;
const MIN_QUALITY_SCALE = 0.02;

/** Far to near depth ratio of the thinnest slice. */
const MIN_SLICE_RATIO = 1.02;

/** Nearest view depth a slice starts at, in world units. */
const MIN_SLICE_DEPTH = 0.1;

/** Share of the texels per pixel of its thinnest slice a slice keeps, when even that falls below minTexelsPerPixel. */
const NEAR_QUALITY_SHARE = 0.8;

interface ISliceMeasure {
    texelSize: number;
    texelsPerPixel: number;
}

export interface IShadowCascadeFitParams extends IShadowCameraFitParams {
    minTexelsPerPixel?: number;
    minTexelSize?: number;
    nearDistance?: number;
}

/**
 * Splits the view into depth slices, one shadow map each, finer ones nearer.
 * Keeps minTexelsPerPixel near the camera and lowers the quality with distance when the maps do not reach the end.
 * The first nearCount maps are for what is nearer than nearDistance.
 * @class
 * @param {IShadowCascadeFitParams} [params] - Fit parameters, the ShadowCameraFit ones are taken too:
 * @param {number} [params.minTexelsPerPixel=0.75] - Shadow texels per screen pixel, along one side, the nearest slice
 * keeps at its nearest terrain.
 * @param {number} [params.minTexelSize=0.1] - Shadow texel size, in meters, fine enough at any distance.
 * @param {number} [params.nearDistance=50] - View depth, in meters, the near maps reach to.
 * @param {boolean} [params.viewAlignedLightUp=true] - Turns the maps along the view, on by default here.
 */
export class ShadowCascadeFit {
    public minTexelsPerPixel: number;
    public minTexelSize: number;
    public nearDistance: number;
    public qualityFalloff: number;
    public depthBiasOffset: number;
    public viewAlignedLightUp: boolean;

    public readonly fits: ShadowCameraFit[];

    public readonly depths: QueueArray<number>;
    public cascadeCount: number;
    public texelsPerPixel: number;

    protected _fitParams: IShadowCameraFitParams;
    protected _splitDepths: QueueArray<number>;
    protected _tiles: ViewDepthTiles;

    protected _camera: PlanetCamera | null;
    protected _resolution: number;
    protected _near: number;
    protected _far: number;
    protected _texelSize: number;

    /**
     * Slices measured in this frame, by near and far depth:
     * the quality search comes back to the same ones.
     */
    protected _measures: Map<number, Map<number, ISliceMeasure>>;

    constructor(params: IShadowCascadeFitParams = {}) {
        this.minTexelsPerPixel = params.minTexelsPerPixel ?? 0.75;
        this.minTexelSize = params.minTexelSize ?? 0.1;
        this.nearDistance = params.nearDistance ?? 50;
        this.qualityFalloff = 1.0;
        this.depthBiasOffset = params.depthBiasOffset ?? 0.0;
        this.viewAlignedLightUp = params.viewAlignedLightUp ?? true;

        this.fits = [];
        this.depths = new QueueArray(10);
        this.cascadeCount = 0;
        this.texelsPerPixel = 0;

        this._fitParams = params;
        this._splitDepths = new QueueArray(10);
        this._tiles = new ViewDepthTiles();

        this._camera = null;
        this._resolution = 1;
        this._near = 0.0;
        this._far = 0.0;
        this._texelSize = 0.0;
        this._measures = new Map();
    }

    public get isOutdated(): boolean {
        return this._tiles.isOutdated;
    }

    /**
     * Fits the shadow maps, finest first, and enables as many of them as the view needs.
     *
     * @param {ShadowMap[]} shadowMaps - Maps in the order the shadow manager holds them.
     * @param {PlanetCamera} camera - Main camera.
     * @param {Vec3} sunPos - Sun position.
     * @param {number} [nearCount=0] - How many of the maps are near ones.
     * @returns {number} - Number of slices, 0 when nothing is seen.
     */
    public fit(shadowMaps: ShadowMap[], camera: PlanetCamera, sunPos: Vec3, nearCount: number = 0): number {
        let maxCount = shadowMaps.length;

        this._ensureCascades(maxCount);

        this.depths.reset();
        this.cascadeCount = 0;
        this._tiles.isOutdated = false;

        if (maxCount > 0 && this.fits[0].updateTiles(this._tiles, camera, sunPos)) {
            this._camera = camera;
            this._resolution = shadowMaps[0].depthCamera.width;

            let near = Math.max(this._tiles.near, MIN_SLICE_DEPTH);

            this._near = nearCount > 0 ? Math.max(near, this.nearDistance) : near;
            this._far = Math.max(this._tiles.far, this._near * MIN_SLICE_RATIO);

            this._measures.clear();

            this.texelsPerPixel = this._split(Math.max(maxCount - nearCount, 1));
            this._splitNear(near, nearCount);
            this.cascadeCount = Math.min(this.depths.length - 1, maxCount);
        }

        for (let i = 0; i < maxCount; i++) {
            let shadowMap = shadowMaps[i];
            let enabled =
                i < this.cascadeCount &&
                this.depths.get(i) < this.depths.get(i + 1) &&
                this.fits[i].fit(
                    shadowMap.depthCamera,
                    camera,
                    this.depths.get(i),
                    this.depths.get(i + 1),
                    this._tiles
                );

            shadowMap.enabled = enabled;
            shadowMap.depthCamera.enabled = enabled;
        }

        return this.cascadeCount;
    }

    protected _ensureCascades(count: number): void {
        while (this.fits.length < count) {
            this.fits.push(new ShadowCameraFit(this._fitParams));
        }

        for (let i = 0; i < this.fits.length; i++) {
            this.fits[i].depthBiasOffset = this.depthBiasOffset;
            this.fits[i].viewAlignedLightUp = this.viewAlignedLightUp;
        }
    }

    /** Adds the near slices, each as many times deeper than the one before. */
    protected _splitNear(near: number, count: number): void {
        let far = Math.max(Math.min(this._near, this._tiles.far), near);

        for (let i = count - 1; i >= 0; i--) {
            this.depths.unshift(near * Math.pow(far / near, i / count));
        }
    }

    /** Picks the quality, slices the view with it and returns the lowest texels per pixel of the slices. */
    protected _split(maxCount: number): number {
        let depths = this._splitDepths;
        let scale = 1.0;
        let falloff = 1.0;

        if (this._splitWithQuality(scale, falloff, maxCount, depths) < 0.0) {
            if (this._splitWithQuality(scale, MIN_QUALITY_FALLOFF, maxCount, depths) < 0.0) {
                falloff = MIN_QUALITY_FALLOFF;
                scale = searchHighest(
                    MIN_QUALITY_SCALE,
                    (value) => this._splitWithQuality(value, falloff, maxCount, depths) >= 0.0
                );
            } else {
                falloff = searchHighest(
                    MIN_QUALITY_FALLOFF,
                    (value) => this._splitWithQuality(scale, value, maxCount, depths) >= 0.0
                );
            }
        }

        this.qualityFalloff = falloff;

        let quality = this._splitWithQuality(scale, falloff, maxCount, this.depths);

        return quality < 0.0 ? this._takeRest(maxCount) : quality;
    }

    /**
     * Slices the view from the nearest terrain on into at most maxCount slices, slice i as deep as keeps
     * minTexelsPerPixel times scale times falloff to the power of i, or most of the texels per pixel of its thinnest
     * part when even that falls below, or minTexelSize.
     *
     * Returns the lowest texels per pixel of the slices, or -1 when
     * they do not reach the farthest terrain.
     */
    protected _splitWithQuality(
        scale: number,
        falloff: number,
        maxCount: number,
        outDepths: QueueArray<number>
    ): number {
        let far = this._far;
        let z = this._near;
        let quality = Infinity;

        outDepths.reset();
        outDepths.push(z);

        for (let i = 0; i < maxCount && z < far; i++) {
            let holds = Math.min(z * MIN_SLICE_RATIO, far);
            let heldQuality = this._getTexelsPerPixel(z, holds);
            let target = Math.min(
                this.minTexelsPerPixel * scale * Math.pow(falloff, i),
                NEAR_QUALITY_SHARE * heldQuality
            );
            let rest = this._getTexelsPerPixel(z, far);

            if (this._isFineEnough(rest, target)) {
                outDepths.push(far);
                return Math.min(quality, rest);
            }

            let fails = far;

            for (let j = 0; j < SPLIT_SEARCH_STEPS; j++) {
                let mid = Math.sqrt(holds * fails);
                let midQuality = this._getTexelsPerPixel(z, mid);

                if (this._isFineEnough(midQuality, target)) {
                    holds = mid;
                    heldQuality = midQuality;
                } else {
                    fails = mid;
                }
            }

            z = holds;
            outDepths.push(z);
            quality = Math.min(quality, heldQuality);
        }

        return z >= far ? quality : -1.0;
    }

    protected _isFineEnough(quality: number, target: number): boolean {
        return quality >= target || this._texelSize <= this.minTexelSize;
    }

    /** Stretches the last slice to the farthest terrain and returns its texels per pixel. */
    protected _takeRest(maxCount: number): number {
        let depths = this.depths;

        while (depths.length > maxCount) {
            depths.pop();
        }

        let near = depths.get(depths.length - 1);
        depths.push(this._far);

        return this._getTexelsPerPixel(near, this._far);
    }

    protected _getTexelsPerPixel(nearDepth: number, farDepth: number): number {
        let measures = this._measures.get(nearDepth);

        if (!measures) {
            measures = new Map();
            this._measures.set(nearDepth, measures);
        }

        let measure = measures.get(farDepth);

        if (!measure) {
            measure = this._measureSlice(nearDepth, farDepth);
            measures.set(farDepth, measure);
        }

        this._texelSize = measure.texelSize;

        return measure.texelsPerPixel;
    }

    protected _measureSlice(nearDepth: number, farDepth: number): ISliceMeasure {
        let texelSize = this.fits[0].getTexelSize(this._tiles, this._resolution, nearDepth, farDepth);

        return {
            texelSize,
            texelsPerPixel: texelSize > 0.0 ? this._getPixelSize(this._tiles.nearestDepth) / texelSize : Infinity
        };
    }

    protected _getPixelSize(depth: number): number {
        let camera = this._camera!;

        if (camera.isOrthographic) {
            let frustum = camera.frustums[0];
            return (frustum.top - frustum.bottom) / camera.height;
        }

        return (depth * 2.0 * Math.tan(camera.viewAngle * RADIANS_HALF)) / camera.height;
    }
}

function searchHighest(low: number, passes: (value: number) => boolean): number {
    let high = 1.0;

    for (let i = 0; i < QUALITY_SEARCH_STEPS; i++) {
        let mid = Math.sqrt(low * high);

        if (passes(mid)) {
            low = mid;
        } else {
            high = mid;
        }
    }

    return low;
}
