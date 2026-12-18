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

import type { DepthCamera } from "../../renderer/depthCamera/DepthCamera";
import type { Planet } from "../../scene/Planet";
import type { CameraFootprint } from "../../utils/cameraFootprint";
import type { Ellipsoid } from "../../ellipsoid/Ellipsoid";
import { Vec3 } from "../../math/Vec3";
import { EPS12 } from "../../math";
import { ViewDepthTiles, type ILightSpaceBounds } from "./ViewDepthTiles";

/**
 * How high above the footprint a caster may stand and still reach the shadow map.
 * Raising it is cheap. It only moves the camera sunward.
 */
const SHADOW_CASTER_HEIGHT_FACTOR = 0.25;
const MIN_SHADOW_CASTER_HEIGHT = 100;
const MAX_SHADOW_CASTER_HEIGHT = 10000;

/**
 * Controls shadow camera height snapping.
 * A value of 1 uses 128, 256, 512 m, etc., preventing small movements every frame.
 */
const SHADOW_CASTER_HEIGHT_STEPS = 1;

/**
 * Sun elevation of about 1 degree, the lowest the caster distance toward the Sun is computed for.
 * Under it the distance grows without bound.
 */
const MIN_SUN_ELEVATION_SIN = 0.0175;

/** Far plane margin past the deepest receiver. */
const SHADOW_RECEIVER_DEPTH_PADDING = 500;

const SHADOW_ORTHO_TEXEL_PADDING = 3;

const ORTHO_TEXEL_QUANTIZATION_STEPS = 4;
const ORTHO_TEXEL_QUANTIZATION_RATIO = Math.pow(2.0, 1.0 / ORTHO_TEXEL_QUANTIZATION_STEPS);
const ORTHO_TEXEL_RELEASE_SLACK = 0.15;

const MIN_SHADOW_ORTHO_SIZE = 1.0;

export interface IOrthoBounds {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

export interface IShadowCameraFitParams {
    orthoMarginFactor?: number;
    minCasterHeight?: number;
    snapToTexelGrid?: boolean;
    horizonAlignedLightUp?: boolean;
    viewAlignedLightUp?: boolean;
    motionMarginFrames?: number;
    depthBiasTexels?: number;
    depthBiasOffset?: number;
}

/**Fit measurements, for readouts and debugging. */
export interface IShadowCameraFitStats {
    texelWorldSize: number;
    footprintRadius: number;
    casterHeight: number;
    cameraStep: number;
    orthoWidth: number;
    orthoHeight: number;
    orthoBounds: IOrthoBounds;
    near: number;
    far: number;
    nearDepth: number;
    farDepth: number;
}

const MIN_VIEW_ALIGNED_LENGTH2 = 0.01;

function projPerp(vector: Vec3, axis: Vec3): Vec3 {
    return vector.sub(axis.scaleTo(vector.dot(axis)));
}

/**
 * Fallback seed for the light space up vector, for when
 * the preferred one turns out to be parallel to the light.
 */
function getLeastAlignedAxis(direction: Vec3): Vec3 {
    let x = Math.abs(direction.x);
    let y = Math.abs(direction.y);
    let z = Math.abs(direction.z);

    if (x <= y && x <= z) {
        return Vec3.UNIT_X;
    }

    return y <= z ? Vec3.UNIT_Y : Vec3.UNIT_Z;
}

/**
 * Up vector of the light space basis, that is, how the shadow rectangle
 * is turned around the sun direction.
 */
function getStableLightUp(center: Vec3, ellipsoid: Ellipsoid, lightDirection: Vec3, horizonAligned: boolean): Vec3 {
    let seed = horizonAligned ? ellipsoid.getSurfaceNormal3v(center) : Vec3.NORTH;
    let projected = projPerp(seed, lightDirection);

    if (projected.length2() <= EPS12) {
        projected = projPerp(getLeastAlignedAxis(lightDirection), lightDirection);
    }

    return projected.normalize();
}

function isFittableBounds(bounds: IOrthoBounds): boolean {
    return bounds.right > bounds.left && bounds.top > bounds.bottom;
}

function quantizeUp(value: number, stepsPerOctave: number): number {
    if (!(value > 0.0)) {
        return 0.0;
    }

    return Math.pow(2.0, Math.ceil(Math.log2(value) * stepsPerOctave) / stepsPerOctave);
}

/**
 * Places and sizes an orthographic depth camera over a camera footprint.
 * @class
 * @param {Object} [params] - Fit parameters:
 * @param {number} [params.orthoMarginFactor=0.01] - Padding of each side of the map, as a share of its size.
 * @param {number} [params.minCasterHeight=20000] - Height above the ground casters are taken up to, in meters. A large
 * footprint can raise it.
 * @param {boolean} [params.snapToTexelGrid=true] - Keeps the map on a world texel grid, so that the shadow edges do not
 * crawl while the camera moves.
 * @param {boolean} [params.horizonAlignedLightUp=false] - Turns the map along the local horizon instead of the world
 * axes.
 * @param {boolean} [params.viewAlignedLightUp=false] - Turns the map along the view, it wastes fewer texels. Overrides
 * horizonAlignedLightUp.
 * @param {number} [params.motionMarginFrames=0] - Padding of each side of the map, in camera steps per frame.
 * @param {number} [params.depthBiasTexels=1] - Depth bias in shadow texels.
 * @param {number} [params.depthBiasOffset=0] - Depth bias added to it, in meters.
 */
export class ShadowCameraFit {
    public orthoMarginFactor: number;
    public minCasterHeight: number;
    public snapToTexelGrid: boolean;
    public horizonAlignedLightUp: boolean;
    public viewAlignedLightUp: boolean;
    public motionMarginFrames: number;
    public depthBiasTexels: number;
    public depthBiasOffset: number;

    public readonly stats: IShadowCameraFitStats;

    protected _tiles: ViewDepthTiles;
    protected _lastCameraEye: Vec3;
    protected _cameraStep: number;

    protected _orthoTexelSizeX: number;
    protected _orthoTexelSizeY: number;

    constructor(params: IShadowCameraFitParams = {}) {
        this.orthoMarginFactor = params.orthoMarginFactor ?? 0.01;
        this.minCasterHeight = params.minCasterHeight ?? 20000;
        this.snapToTexelGrid = params.snapToTexelGrid ?? true;
        this.horizonAlignedLightUp = params.horizonAlignedLightUp ?? false;
        this.viewAlignedLightUp = params.viewAlignedLightUp ?? false;
        this.motionMarginFrames = params.motionMarginFrames ?? 0.0;
        this.depthBiasTexels = params.depthBiasTexels ?? 1.0;
        this.depthBiasOffset = params.depthBiasOffset ?? 0;

        this.stats = {
            texelWorldSize: 0.0,
            footprintRadius: 0.0,
            casterHeight: 0.0,
            cameraStep: 0.0,
            orthoWidth: 0.0,
            orthoHeight: 0.0,
            orthoBounds: { left: 0.0, right: 0.0, bottom: 0.0, top: 0.0 },
            near: 0.0,
            far: 0.0,
            nearDepth: 0.0,
            farDepth: 0.0
        };

        this._tiles = new ViewDepthTiles();
        this._lastCameraEye = new Vec3();
        this._cameraStep = 0.0;
        this._orthoTexelSizeX = 0.0;
        this._orthoTexelSizeY = 0.0;
    }

    public reset(): void {
        this._lastCameraEye.set(0.0, 0.0, 0.0);
        this._cameraStep = 0.0;
        this._orthoTexelSizeX = 0.0;
        this._orthoTexelSizeY = 0.0;
    }

    /**
     * Takes what the camera saw in the last frame, for fit() and getTexelSize().
     *
     * @returns {boolean} - False when the footprint is incomplete or nothing was seen.
     */
    public updateTiles(tiles: ViewDepthTiles, footprint: CameraFootprint, sunPos: Vec3): boolean {
        if (!footprint.isValid || !footprint.camera) {
            return false;
        }

        let lightDirection = sunPos.normal().scale(-1.0);

        return tiles.update(
            footprint.camera,
            lightDirection,
            this._getLightUp(footprint, lightDirection),
            footprint.screenMargin
        );
    }

    /**
     * Places the depth camera over what the view sees between two view depths, and sets its orthographic
     * projection and depth biases.
     *
     * @param {DepthCamera} depthCamera - Orthographic depth camera to fit.
     * @param {CameraFootprint} footprint - Footprint of the main camera this frame.
     * @param {Vec3} sunPos - Sun position.
     * @param {number} [nearDepth=0] - Nearest view depth to cover.
     * @param {number} [farDepth=Infinity] - Farthest view depth to cover.
     * @param {ViewDepthTiles} [tiles] - What the view sees, when updateTiles() has taken it already.
     * @returns {boolean} - False when nothing is seen between the depths.
     */
    public fit(
        depthCamera: DepthCamera,
        footprint: CameraFootprint,
        sunPos: Vec3,
        nearDepth: number = 0.0,
        farDepth: number = Infinity,
        tiles?: ViewDepthTiles
    ): boolean {
        let camera = footprint.camera;

        if (!camera || !depthCamera.initialized) {
            return false;
        }

        if (!tiles) {
            tiles = this._tiles;

            if (!this.updateTiles(tiles, footprint, sunPos)) {
                return false;
            }
        }

        // 1. Box what the view sees along the sunlight, from the camera eye.
        if (!tiles.getBounds(nearDepth, farDepth)) {
            return false;
        }

        let { bounds, forward, right, up } = tiles;
        let shadowCamera = depthCamera.camera;
        let textureWidth = depthCamera.framebuffer.width;
        let textureHeight = depthCamera.framebuffer.height;

        this._cameraStep = this._lastCameraEye.isZero() ? 0.0 : camera.eye.distance(this._lastCameraEye);
        this._lastCameraEye.copy(camera.eye);

        // 2. Pad that box and round it onto the world texel grid.
        let orthoBounds = this._snapOrthographicBounds(
            this._expandOrthographicBounds(bounds, textureWidth, textureHeight),
            right,
            up,
            camera.eye,
            textureWidth,
            textureHeight
        );

        if (!isFittableBounds(orthoBounds)) {
            return false;
        }

        // 3. Move the eye sunward, until the whole caster volume stands in front of the near plane. Along
        // forward only, so the box stays exactly as it was fitted.
        let casterHeight = Math.max(this._getCasterHeight(camera.planet, footprint.radius), this.minCasterHeight);
        let center = camera.eye
            .add(right.scaleTo((bounds.minX + bounds.maxX) * 0.5))
            .addA(up.scaleTo((bounds.minY + bounds.maxY) * 0.5))
            .addA(forward.scaleTo((bounds.minZ + bounds.maxZ) * 0.5));
        let sinElevation = Math.max(
            -camera.planet.ellipsoid.getSurfaceNormal3v(center).dot(forward),
            MIN_SUN_ELEVATION_SIN
        );
        let near = depthCamera.near;
        let eyeOffset = bounds.minZ - casterHeight / sinElevation - near;
        let eye = camera.eye.add(forward.scaleTo(eyeOffset));

        // 4. Push the far plane past the deepest receiver.
        let far = Math.max(near + MIN_SHADOW_ORTHO_SIZE, bounds.maxZ + SHADOW_RECEIVER_DEPTH_PADDING - eyeOffset);

        // 5. Apply, then hand the depth pass its biases.
        shadowCamera.set(eye, eye.add(forward), up);
        shadowCamera.frustum.setOrthoProjection(
            orthoBounds.left,
            orthoBounds.right,
            orthoBounds.bottom,
            orthoBounds.top,
            near,
            far
        );
        shadowCamera.update();

        this._updateDepthBiases(depthCamera, orthoBounds, textureWidth);

        let stats = this.stats;

        stats.footprintRadius = footprint.radius;
        stats.casterHeight = casterHeight;
        stats.cameraStep = this._cameraStep;
        stats.orthoWidth = orthoBounds.right - orthoBounds.left;
        stats.orthoHeight = orthoBounds.top - orthoBounds.bottom;
        stats.orthoBounds = orthoBounds;
        stats.near = near;
        stats.far = far;
        stats.nearDepth = Math.max(nearDepth, tiles.near);
        stats.farDepth = Math.min(farDepth, tiles.far);

        return true;
    }

    /**
     * Shadow texel size, in world units, fit() would give what is seen between two view depths, before the texel grid
     * rounding, and 0 when there is nothing. Changes nothing else.
     */
    public getTexelSize(tiles: ViewDepthTiles, resolution: number, nearDepth: number, farDepth: number): number {
        if (!tiles.getBounds(nearDepth, farDepth)) {
            return 0.0;
        }

        let bounds = this._expandOrthographicBounds(tiles.bounds, resolution, resolution);

        return Math.max(bounds.right - bounds.left, bounds.top - bounds.bottom) / resolution;
    }

    /**
     * Up axis of the shadow rectangle. Turned with the view, it runs along the view depth, so that a slice of the
     * view lies along the rectangle whatever the camera roll, or along the screen up when the view looks along the
     * sunlight.
     */
    protected _getLightUp(footprint: CameraFootprint, lightDirection: Vec3): Vec3 {
        let camera = footprint.camera;

        if (this.viewAlignedLightUp && camera) {
            let along = projPerp(camera.getForward(), lightDirection);

            if (along.length2() <= MIN_VIEW_ALIGNED_LENGTH2) {
                along = projPerp(camera.getUp(), lightDirection);
            }

            if (along.length2() > MIN_VIEW_ALIGNED_LENGTH2) {
                return along.normalize();
            }
        }

        return getStableLightUp(footprint.center, footprint.ellipsoid!, lightDirection, this.horizonAlignedLightUp);
    }

    /**
     * Returns the caster height, rounded to a coarse step. It decides where the shadow camera stands, and a
     * camera that jumps every time the terrain range is revised makes the whole map blink.
     */
    protected _getCasterHeight(planet: Planet, footprintRadius: number): number {
        let height = footprintRadius * SHADOW_CASTER_HEIGHT_FACTOR * (planet._heightFactor || 1.0);
        let clamped = Math.min(MAX_SHADOW_CASTER_HEIGHT, Math.max(MIN_SHADOW_CASTER_HEIGHT, height));

        return Math.min(MAX_SHADOW_CASTER_HEIGHT, quantizeUp(clamped, SHADOW_CASTER_HEIGHT_STEPS));
    }

    protected _expandOrthographicBounds(
        bounds: ILightSpaceBounds,
        textureWidth: number,
        textureHeight: number
    ): IOrthoBounds {
        let width = bounds.maxX - bounds.minX;
        let height = bounds.maxY - bounds.minY;
        let motionPadding = this._cameraStep * this.motionMarginFrames;
        let paddingX = Math.max(
            width * this.orthoMarginFactor + (width / textureWidth) * SHADOW_ORTHO_TEXEL_PADDING + motionPadding,
            MIN_SHADOW_ORTHO_SIZE
        );
        let paddingY = Math.max(
            height * this.orthoMarginFactor + (height / textureHeight) * SHADOW_ORTHO_TEXEL_PADDING + motionPadding,
            MIN_SHADOW_ORTHO_SIZE
        );

        return {
            left: bounds.minX - paddingX,
            right: bounds.maxX + paddingX,
            bottom: bounds.minY - paddingY,
            top: bounds.maxY + paddingY
        };
    }

    /**
     * Returns the texel size to fit the extent onto, keeping the previous one while it is still large enough.
     */
    protected _quantizeOrthoTexelSize(extent: number, resolution: number, prevTexelSize: number): number {
        let texelSize = extent / resolution;
        let releaseBelow = prevTexelSize / (ORTHO_TEXEL_QUANTIZATION_RATIO * (1.0 + ORTHO_TEXEL_RELEASE_SLACK));

        if (prevTexelSize > 0.0 && texelSize <= prevTexelSize && texelSize > releaseBelow) {
            return prevTexelSize;
        }

        return quantizeUp(texelSize, ORTHO_TEXEL_QUANTIZATION_STEPS);
    }

    protected _snapOrthographicBounds(
        bounds: IOrthoBounds,
        right: Vec3,
        up: Vec3,
        anchor: Vec3,
        resolutionX: number,
        resolutionY: number
    ): IOrthoBounds {
        if (!this.snapToTexelGrid) {
            return bounds;
        }

        let texelSizeX = this._quantizeOrthoTexelSize(bounds.right - bounds.left, resolutionX, this._orthoTexelSizeX);
        let texelSizeY = this._quantizeOrthoTexelSize(bounds.top - bounds.bottom, resolutionY, this._orthoTexelSizeY);

        if (texelSizeX <= 0.0 || texelSizeY <= 0.0) {
            return bounds;
        }

        this._orthoTexelSizeX = texelSizeX;
        this._orthoTexelSizeY = texelSizeY;

        let width = texelSizeX * resolutionX;
        let height = texelSizeY * resolutionY;
        let anchorX = anchor.dot(right);
        let anchorY = anchor.dot(up);
        let centerX = (bounds.left + bounds.right) * 0.5;
        let centerY = (bounds.bottom + bounds.top) * 0.5;
        let left = Math.floor((anchorX + centerX - width * 0.5) / texelSizeX) * texelSizeX - anchorX;
        let bottom = Math.floor((anchorY + centerY - height * 0.5) / texelSizeY) * texelSizeY - anchorY;

        return {
            left,
            right: left + width,
            bottom,
            top: bottom + height
        };
    }

    protected _updateDepthBiases(depthCamera: DepthCamera, orthoBounds: IOrthoBounds, textureWidth: number): void {
        let texelWorldSize =
            Math.max(orthoBounds.right - orthoBounds.left, orthoBounds.top - orthoBounds.bottom) / textureWidth;

        this.stats.texelWorldSize = texelWorldSize;

        depthCamera.depthBiasWorld = texelWorldSize * this.depthBiasTexels + this.depthBiasOffset;
    }
}
