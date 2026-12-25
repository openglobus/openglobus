import type { PlanetCamera } from "../camera/PlanetCamera";
import type { Renderer } from "../renderer/Renderer";
import type { INearPlaneStrategy } from "./AltitudeNearPlaneStrategy";

const MIN_NEAR = 0.01;
const MAX_NEAR = 3500.0;

// Keeps the near plane well before the nearest object, so that it is not cut
const NEAREST_SHARE = 0.05;

// Keeps the ground from being cut when a low camera quickly turns down, meters
const GROUND_ALTITUDE = 10.0;

// Keeps close objects from trembling, meters
const RELATIVE_CENTER_DISTANCE = 10000.0;

// Keeps depth reads rare, they are slow, milliseconds
const READ_INTERVAL = 1000.0;

// Keeps depth reads rare while the camera moves, meters
const READ_WAY = 100.0;

// Finds close objects that come into the view when the camera turns, cosine of about 14 degrees
const READ_TURN = 0.97;

// Precision of the 24-bit depth buffer
const DEPTH_STEPS = 2 ** 24;

// Keeps the ground at the bottom of a tilted orthographic view from being cut
const ORTHO_GROUND_MARGIN = 1.05;

// Keeps the near plane from going to infinity when an orthographic camera looks at the horizon
const ORTHO_MIN_GROUND_SLOPE = 0.04;

// Keeps surfaces from flickering in the orthographic view, depth step in pixels
const ORTHO_DEPTH_STEP_PIXELS = 0.1;

// Keeps far objects of the orthographic view from being cut before new depths come
const ORTHO_FAR_MARGIN = 2.0;

// Keeps the orthographic far plane from changing in each frame
const ORTHO_FAR_STEP = 1.25;

function getFarStep(distance: number): number {
    return ORTHO_FAR_STEP ** Math.ceil(Math.log(distance) / Math.log(ORTHO_FAR_STEP));
}

function getNearStep(distance: number): number {
    return 10 ** Math.floor(Math.log10(distance));
}

/**
 * Sets the near plane by the nearest distance in the depth buffer.
 * In the orthographic mode sets the far plane by the farthest one,
 * the closer it is the finer are the depth steps.
 * @class
 */
export class DepthRangeNearStrategy implements INearPlaneStrategy {
    protected _depthRange: number[];
    protected _readAt: number;
    protected _movedAt: number;
    protected _depthFar: number;
    protected _perspectiveFar: number;

    constructor() {
        this._depthRange = [0.0, 0.0];
        this._readAt = -Infinity;
        this._movedAt = -Infinity;
        this._depthFar = 0.0;
        this._perspectiveFar = 0.0;
    }

    public applyNear(camera: PlanetCamera): void {
        const renderer = camera.planet.renderer;

        if (!renderer || camera.frustums.length !== 1) {
            return;
        }

        if (camera.isOrthographic) {
            this._applyOrthographic(camera, renderer);
            return;
        }

        if (this._perspectiveFar) {
            camera.setNearFar(camera.frustums[0].near, this._perspectiveFar);
            this._perspectiveFar = 0.0;
            this._movedAt = performance.now();
        }

        const hasRange = this._readRange(camera, renderer);
        const current = camera.frustums[0].near;

        let nearest = 0.0;

        if (renderer.depthRange.isOrthographic) {
            nearest = camera.focusDistance;
        } else if (hasRange) {
            // Something may have come closer by the way of the camera since then, the depth is not exact from far away
            nearest = this._depthRange[0] * (1.0 - NEAREST_SHARE) - renderer.depthRange.eye.distance(camera.eye);
        }

        const altitude = camera.getAltitude();
        if (altitude < GROUND_ALTITUDE) {
            nearest = Math.min(nearest, altitude);
        }

        const farthestNear = Math.max(0.0, nearest) * NEAREST_SHARE;
        const near = Math.min(Math.max(current, getNearStep(farthestNear / 2.0)), getNearStep(farthestNear));

        // Two depth steps for the horizon, with one the globe is lost from far away
        const horizonNear = getNearStep((2.0 * renderer.depthRange.maxDistance) / DEPTH_STEPS) * 10.0;
        const targetNear = Math.min(Math.max(near, horizonNear, MIN_NEAR), MAX_NEAR);

        if (current !== targetNear) {
            camera.setNearFar(targetNear);
        }

        if (targetNear < 1.0 && renderer.relativeCenter.distance(camera.eye) > RELATIVE_CENTER_DISTANCE) {
            renderer.setRelativeCenter();
        }
    }

    /**
     * Keeps far objects of the orthographic view in the depth buffer.
     * @public
     * @param {PlanetCamera} camera - Planet camera.
     */
    public applyDepthFar(camera: PlanetCamera): void {
        const frustum = camera.frustums[0];

        if (this._perspectiveFar && camera.isOrthographic && frustum.far !== this._depthFar) {
            camera.setNearFar(frustum.near, this._depthFar);
            camera.update();
        }
    }

    protected _readRange(camera: PlanetCamera, renderer: Renderer): boolean {
        const { depthRange, handler } = renderer;

        const hasRange = depthRange.getRange(this._depthRange);
        const now = performance.now();

        if (camera.isMoving) {
            this._movedAt = now;
        }

        const isOutdated = depthRange.readAt <= this._movedAt;

        let isReadNeeded = now - this._readAt >= READ_INTERVAL;

        if (now > this._movedAt) {
            isReadNeeded ||= isOutdated || handler.idleMode;
        } else if (!camera.isOrthographic) {
            //
            // In motion only when the camera went or turned far enough to see something closer
            //
            isReadNeeded =
                depthRange.eye.distance(camera.eye) > Math.max(READ_WAY, hasRange ? this._depthRange[0] / 2.0 : 0.0) ||
                depthRange.forward.dot(camera.getForward()) < READ_TURN;
        }

        if (isReadNeeded) {
            this._readAt = now;
            depthRange.requestRead();
        }

        if (isOutdated) {
            renderer.requestRedraw();
        }

        return hasRange;
    }

    /**
     * Keeps the ground at the bottom of a tilted orthographic view from being cut,
     * for this the near plane goes back behind the camera.
     * @protected
     * @param {PlanetCamera} camera - Planet camera.
     * @returns {number} - Near plane distance, negative behind the camera.
     */
    protected _getOrthographicNear(camera: PlanetCamera): number {
        const slope = Math.max(0.0, camera.slope);
        const halfHeight = camera.frustums[0].top * Math.abs(camera.getUp().dot(camera.eyeNorm));
        const depth = halfHeight * ORTHO_GROUND_MARGIN - camera.getAltitude();

        return Math.min(MIN_NEAR, (-depth * slope) / Math.max(slope, ORTHO_MIN_GROUND_SLOPE) ** 2);
    }

    protected _applyOrthographic(camera: PlanetCamera, renderer: Renderer): void {
        const { depthRange, handler } = renderer;

        const frustum = camera.frustums[0];

        const altitude = Math.max(0.0, camera.getAltitude());
        const viewRadius = Math.hypot(frustum.right, frustum.top);
        const horizon = depthRange.maxDistance + Math.sqrt(viewRadius * (viewRadius + 2.0 * camera.eye.length()));
        const planetFar = altitude + camera.planet.ellipsoid.getEquatorialSize() * 2.0;
        const pixelSize = (frustum.top - frustum.bottom) / handler.getHeight();
        const closest = pixelSize * ORTHO_DEPTH_STEP_PIXELS * DEPTH_STEPS;

        let farthest = horizon;

        if (!this._perspectiveFar) {
            this._perspectiveFar = frustum.far;
            this._movedAt = performance.now();
        }

        if (closest < horizon && this._readRange(camera, renderer)) {
            farthest = Math.min(horizon, this._depthRange[1] * ORTHO_FAR_MARGIN);
        }

        const near = this._getOrthographicNear(camera);
        const far = getFarStep(Math.min(planetFar, Math.max(closest, farthest)));
        this._depthFar = Math.max(far, getFarStep(Math.min(planetFar, horizon)));

        if (near !== frustum.near || far !== frustum.far) {
            camera.setNearFar(near, far);
        }
    }
}
