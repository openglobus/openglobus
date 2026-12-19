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
import type { PlanetCamera } from "../../camera/PlanetCamera";
import { Vec3 } from "../../math/Vec3";
import { EPS12 } from "../../math";
import type { ILightSpaceBounds, ViewDepthTiles } from "./ViewDepthTiles";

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
    casterHeight?: number;
    snapToTexelGrid?: boolean;
    viewAlignedLightUp?: boolean;
    depthBiasTexels?: number;
    depthBiasOffset?: number;
}

/** Fit measurements, for readouts and debugging. */
export interface IShadowCameraFitStats {
    texelWorldSize: number;
    orthoWidth: number;
    orthoBounds: IOrthoBounds;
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
function getStableLightUp(lightDirection: Vec3): Vec3 {
    let projected = projPerp(Vec3.NORTH, lightDirection);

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
 * Places and sizes an orthographic depth camera over what a camera sees.
 * @class
 * @param {Object} [params] - Fit parameters:
 * @param {number} [params.orthoMarginFactor=0.01] - Padding of each side of the map, as a share of its size.
 * @param {number} [params.casterHeight=20000] - Height above the ground casters are taken up to, in meters.
 * @param {boolean} [params.snapToTexelGrid=true] - Keeps the map on a world texel grid, so that the shadow edges do not
 * crawl while the camera moves.
 * @param {boolean} [params.viewAlignedLightUp=false] - Turns the map along the view instead of the world axes, it
 * wastes fewer texels.
 * @param {number} [params.depthBiasTexels=1] - Depth bias in shadow texels.
 * @param {number} [params.depthBiasOffset=0] - Depth bias added to it, in meters.
 */
export class ShadowCameraFit {
    public orthoMarginFactor: number;
    public casterHeight: number;
    public snapToTexelGrid: boolean;
    public viewAlignedLightUp: boolean;
    public depthBiasTexels: number;
    public depthBiasOffset: number;

    public readonly stats: IShadowCameraFitStats;

    protected _orthoTexelSizeX: number;
    protected _orthoTexelSizeY: number;

    constructor(params: IShadowCameraFitParams = {}) {
        this.orthoMarginFactor = params.orthoMarginFactor ?? 0.01;
        this.casterHeight = params.casterHeight ?? 20000;
        this.snapToTexelGrid = params.snapToTexelGrid ?? true;
        this.viewAlignedLightUp = params.viewAlignedLightUp ?? false;
        this.depthBiasTexels = params.depthBiasTexels ?? 1.0;
        this.depthBiasOffset = params.depthBiasOffset ?? 0;

        this.stats = {
            texelWorldSize: 0.0,
            orthoWidth: 0.0,
            orthoBounds: { left: 0.0, right: 0.0, bottom: 0.0, top: 0.0 }
        };

        this._orthoTexelSizeX = 0.0;
        this._orthoTexelSizeY = 0.0;
    }

    /**
     * Takes what the camera saw when the depths were last read, for fit() and getTexelSize().
     *
     * @returns {boolean} - False when nothing was seen.
     */
    public updateTiles(tiles: ViewDepthTiles, camera: PlanetCamera, sunPos: Vec3): boolean {
        let lightDirection = sunPos.normal().scale(-1.0);

        return tiles.update(camera, lightDirection, this._getLightUp(camera, lightDirection));
    }

    /**
     * Places the depth camera over what the view sees between two view depths, and sets its orthographic
     * projection and depth biases.
     *
     * @param {DepthCamera} depthCamera - Orthographic depth camera to fit.
     * @param {PlanetCamera} camera - Main camera.
     * @param {number} nearDepth - Nearest view depth to cover.
     * @param {number} farDepth - Farthest view depth to cover.
     * @param {ViewDepthTiles} tiles - What the view sees, taken with updateTiles().
     * @returns {boolean} - False when nothing is seen between the depths.
     */
    public fit(
        depthCamera: DepthCamera,
        camera: PlanetCamera,
        nearDepth: number,
        farDepth: number,
        tiles: ViewDepthTiles
    ): boolean {
        if (!depthCamera.initialized) {
            return false;
        }

        // 1. Box what the view sees along the sunlight, from the camera eye.
        if (!tiles.getBounds(nearDepth, farDepth)) {
            return false;
        }

        let { bounds, forward, right, up } = tiles;
        let shadowCamera = depthCamera.camera;
        let textureWidth = depthCamera.framebuffer.width;
        let textureHeight = depthCamera.framebuffer.height;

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
        let center = camera.eye
            .add(right.scaleTo((bounds.minX + bounds.maxX) * 0.5))
            .addA(up.scaleTo((bounds.minY + bounds.maxY) * 0.5))
            .addA(forward.scaleTo((bounds.minZ + bounds.maxZ) * 0.5));
        let sinElevation = Math.max(
            -camera.planet.ellipsoid.getSurfaceNormal3v(center).dot(forward),
            MIN_SUN_ELEVATION_SIN
        );
        let near = depthCamera.near;
        let eyeOffset = bounds.minZ - this.casterHeight / sinElevation - near;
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

        stats.orthoWidth = orthoBounds.right - orthoBounds.left;
        stats.orthoBounds = orthoBounds;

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
    protected _getLightUp(camera: PlanetCamera, lightDirection: Vec3): Vec3 {
        if (this.viewAlignedLightUp) {
            let along = projPerp(camera.getForward(), lightDirection);

            if (along.length2() <= MIN_VIEW_ALIGNED_LENGTH2) {
                along = projPerp(camera.getUp(), lightDirection);
            }

            if (along.length2() > MIN_VIEW_ALIGNED_LENGTH2) {
                return along.normalize();
            }
        }

        return getStableLightUp(lightDirection);
    }

    protected _expandOrthographicBounds(
        bounds: ILightSpaceBounds,
        textureWidth: number,
        textureHeight: number
    ): IOrthoBounds {
        let width = bounds.maxX - bounds.minX;
        let height = bounds.maxY - bounds.minY;
        let paddingX = Math.max(
            width * this.orthoMarginFactor + (width / textureWidth) * SHADOW_ORTHO_TEXEL_PADDING,
            MIN_SHADOW_ORTHO_SIZE
        );
        let paddingY = Math.max(
            height * this.orthoMarginFactor + (height / textureHeight) * SHADOW_ORTHO_TEXEL_PADDING,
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
