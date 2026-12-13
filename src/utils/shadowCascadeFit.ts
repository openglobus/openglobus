import type { PlanetCamera } from "../camera/PlanetCamera";
import type { ShadowMap } from "../renderer/shadows/ShadowMap";
import { RADIANS_HALF } from "../math";
import { Vec3 } from "../math/Vec3";
import { CameraFootprint } from "./cameraFootprint";
import { ShadowCameraFit, type IShadowCameraFitParams } from "./shadowCameraFit";
import { ShadowCascadeDebug } from "./shadowCascadeDebug";

const SPLIT_SEARCH_STEPS = 8;
const FALLOFF_SEARCH_STEPS = 6;
const MIN_QUALITY_FALLOFF = 0.05;

/** Far to near depth ratio of the thinnest slice. */
const MIN_SLICE_RATIO = 1.02;

/** Nearest view depth a slice starts at, in world units. */
const MIN_SLICE_DEPTH = 1.0;

/** Share of the texels per pixel of its thinnest slice a slice keeps, when even that falls below minTexelsPerPixel. */
const NEAR_QUALITY_SHARE = 0.8;

export interface IShadowCascadeFitParams extends IShadowCameraFitParams {
    /** Shadow texels per screen pixel, along one side, the nearest slice keeps at its nearest terrain. */
    minTexelsPerPixel?: number;

    /** Border of the screen, in screen pixels, the slices are taken inside of. */
    screenMargin?: number;

    /** Draws the slice borders and the map frames over the globe canvas. */
    debug?: boolean;
}

/**
 * Covers the terrain the camera sees with slices of the view between view depths, one shadow map each, from the
 * nearest terrain on. Each slice grows as deep as keeps its texels per pixel, minTexelsPerPixel for the nearest and
 * qualityFalloff times less for each next one, and the next slice starts where it stops. The falloff is the mildest
 * one with which the maps reach the farthest terrain; when none does, the last map takes the rest. Each slice is
 * then fitted by its own ShadowCameraFit, its rectangle turned along the view.
 */
export class ShadowCascadeFit {
    public minTexelsPerPixel: number;
    public qualityFalloff: number;
    public screenMargin: number;

    public readonly fits: ShadowCameraFit[];
    public readonly footprint: CameraFootprint;

    /** Slice border view depths, near first: cascade i covers depths[i] to depths[i + 1]. */
    public readonly depths: number[];
    public cascadeCount: number;
    public texelsPerPixel: number;

    protected _fitParams: IShadowCameraFitParams;
    protected _splitDepths: number[];
    protected _depthRange: number[];

    protected _camera: PlanetCamera | null;
    protected _sunPos: Vec3;
    protected _resolution: number;
    protected _near: number;
    protected _far: number;
    protected _debug: ShadowCascadeDebug | null;

    constructor(params: IShadowCascadeFitParams = {}) {
        this.minTexelsPerPixel = params.minTexelsPerPixel ?? 0.75;
        this.qualityFalloff = 1.0;
        this.screenMargin = params.screenMargin ?? 0;

        this.fits = [];
        this.footprint = new CameraFootprint({ screenMargin: this.screenMargin });
        this.depths = [];
        this.cascadeCount = 0;
        this.texelsPerPixel = 0;

        this._fitParams = { viewAlignedLightUp: true, ...params };
        this._splitDepths = [];
        this._depthRange = [0.0, 0.0];

        this._camera = null;
        this._sunPos = new Vec3();
        this._resolution = 1;
        this._near = 0.0;
        this._far = 0.0;
        this._debug = params.debug ? new ShadowCascadeDebug(this) : null;
    }

    public get debug(): boolean {
        return !!this._debug;
    }

    public set debug(debug: boolean) {
        if (debug === !!this._debug) return;

        if (debug) {
            this._debug = new ShadowCascadeDebug(this);
        } else {
            this._debug!.remove();
            this._debug = null;
        }
    }

    /**
     * Fits the shadow maps, finest first, and enables as many of them as the view needs.
     *
     * @param {ShadowMap[]} shadowMaps - Maps in the order the shadow manager holds them.
     * @param {PlanetCamera} camera - Main camera.
     * @param {Vec3} sunPos - Sun position.
     * @returns {number} - Number of maps in use, 0 when the screen misses the planet.
     */
    public fit(shadowMaps: ShadowMap[], camera: PlanetCamera, sunPos: Vec3): number {
        let maxCount = shadowMaps.length;

        this._ensureCascades(maxCount);

        let footprint = this.footprint;
        footprint.screenMargin = this.screenMargin;

        this.depths.length = 0;
        this.cascadeCount = 0;

        if (maxCount > 0 && footprint.update(camera)) {
            this._camera = camera;
            this._sunPos.copy(sunPos);
            this._resolution = shadowMaps[0].depthCamera.width;

            if (this.fits[0].getViewDepthRange(camera, this._depthRange)) {
                this._near = Math.max(this._depthRange[0], MIN_SLICE_DEPTH);
                this._far = Math.max(this._depthRange[1], this._near * MIN_SLICE_RATIO);
                this.texelsPerPixel = this._split(maxCount);
            } else {
                this.depths.push(0.0, Infinity);
                this.texelsPerPixel = 0.0;
            }

            this.cascadeCount = this.depths.length - 1;
        }

        for (let i = 0; i < maxCount; i++) {
            let shadowMap = shadowMaps[i];
            let enabled =
                i < this.cascadeCount &&
                this.fits[i].fit(shadowMap.depthCamera, footprint, sunPos, this.depths[i], this.depths[i + 1]);

            shadowMap.enabled = enabled;
            shadowMap.depthCamera.enabled = enabled;
        }

        this._debug?.draw(shadowMaps, camera);

        return this.cascadeCount;
    }

    protected _ensureCascades(count: number): void {
        while (this.fits.length < count) {
            this.fits.push(new ShadowCameraFit(this._fitParams));
        }
    }

    /** Picks the falloff, slices the view with it and returns the lowest texels per pixel of the slices. */
    protected _split(maxCount: number): number {
        let depths = this._splitDepths;
        let high = 1.0;

        if (this._splitWithFalloff(high, maxCount, depths) < 0.0) {
            let low = MIN_QUALITY_FALLOFF;

            for (let i = 0; i < FALLOFF_SEARCH_STEPS; i++) {
                let mid = Math.sqrt(low * high);

                if (this._splitWithFalloff(mid, maxCount, depths) < 0.0) {
                    high = mid;
                } else {
                    low = mid;
                }
            }

            high = low;
        }

        this.qualityFalloff = high;

        let quality = this._splitWithFalloff(high, maxCount, this.depths);

        return quality < 0.0 ? this._takeRest(maxCount) : quality;
    }

    /**
     * Slices the view from the nearest terrain on into at most maxCount slices, slice i as deep as keeps
     * minTexelsPerPixel times falloff to the power of i, or most of the texels per pixel of its thinnest part when
     * even that falls below. Returns the lowest texels per pixel of the slices, or -1 when they do not reach the
     * farthest terrain.
     */
    protected _splitWithFalloff(falloff: number, maxCount: number, outDepths: number[]): number {
        let far = this._far;
        let z = this._near;
        let quality = Infinity;

        outDepths.length = 0;
        outDepths.push(z);

        for (let i = 0; i < maxCount && z < far; i++) {
            let holds = Math.min(z * MIN_SLICE_RATIO, far);
            let thinQuality = this._getTexelsPerPixel(z, holds);
            let target = Math.min(this.minTexelsPerPixel * Math.pow(falloff, i), NEAR_QUALITY_SHARE * thinQuality);
            let rest = this._getTexelsPerPixel(z, far);

            if (rest >= target) {
                outDepths.push(far);
                return Math.min(quality, rest);
            }

            let fails = far;

            for (let j = 0; j < SPLIT_SEARCH_STEPS; j++) {
                let mid = Math.sqrt(holds * fails);

                if (this._getTexelsPerPixel(z, mid) >= target) {
                    holds = mid;
                } else {
                    fails = mid;
                }
            }

            z = holds;
            outDepths.push(z);
            quality = Math.min(quality, Math.max(target, 0.0));
        }

        return z >= far ? quality : -1.0;
    }

    /** Stretches the last slice to the farthest terrain and returns its texels per pixel. */
    protected _takeRest(maxCount: number): number {
        let depths = this.depths;

        while (depths.length > maxCount) {
            depths.pop();
        }

        let near = depths[depths.length - 1];
        depths.push(this._far);

        return this._getTexelsPerPixel(near, this._far);
    }

    /** Texels per pixel of a map fitted over the slice, at the nearest terrain in it; Infinity when it has none. */
    protected _getTexelsPerPixel(nearDepth: number, farDepth: number): number {
        let fit = this.fits[0];
        let texelSize = fit.getTexelSize(this.footprint, this._sunPos, this._resolution, nearDepth, farDepth);

        if (!(texelSize > 0.0) || !Number.isFinite(fit.nearestReceiverDepth)) {
            return Infinity;
        }

        return this._getPixelSize(fit.nearestReceiverDepth) / texelSize;
    }

    /** World size of a screen pixel at a view depth. */
    protected _getPixelSize(depth: number): number {
        let camera = this._camera!;

        if (camera.isOrthographic) {
            let frustum = camera.frustums[0];
            return (frustum.top - frustum.bottom) / camera.height;
        }

        return (depth * 2.0 * Math.tan(camera.viewAngle * RADIANS_HALF)) / camera.height;
    }
}
