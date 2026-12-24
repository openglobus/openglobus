import type { PlanetCamera } from "../camera/PlanetCamera";
import type { Renderer } from "../renderer/Renderer";
import { AltitudeNearPlaneStrategy, type IAltitudeNearPlaneStrategyParams } from "./AltitudeNearPlaneStrategy";

const MIN_NEAR = 0.1;

const RELATIVE_CENTER_NEAREST = 20.0;
const RELATIVE_CENTER_DISTANCE = 10000.0;

const READ_INTERVAL = 1000.0;
const WIDEST_DELAY = 100.0;
const WIDEST_READ_DELAY = 200.0;

const DEPTH_STEPS = 2 ** 24;
const DEPTH_STEP_PIXELS = 0.1;

const FAR_MARGIN = 2.0;
const FAR_STEP = 1.25;

function getFarStep(distance: number): number {
    return FAR_STEP ** Math.ceil(Math.log(distance) / Math.log(FAR_STEP));
}

function getNearStep(distance: number): number {
    return 10 ** Math.floor(Math.log10(distance));
}

/**
 * Sets the near plane by the nearest distance in the depth buffer.
 * In the orthographic mode sets the far plane by the farthest one,
 * the closer it is the finer are the depth steps.
 * @class
 *
 * @param {IAltitudeNearPlaneStrategyParams} [params] - Strategy parameters:
 * @param {IAltitudeNearPlaneRule[]} [params.rules] - Farthest near plane up to each altitude, in meters.
 */
export class DepthRangeNearStrategy extends AltitudeNearPlaneStrategy {
    protected _depthRange: number[];
    protected _readAt: number;
    protected _movedAt: number;
    protected _perspectiveFar: number;

    constructor(params: IAltitudeNearPlaneStrategyParams = {}) {
        super(params);
        this._depthRange = [0.0, 0.0];
        this._readAt = -Infinity;
        this._movedAt = -Infinity;
        this._perspectiveFar = 0.0;
    }

    public override applyNear(camera: PlanetCamera): void {
        const renderer = camera.planet.renderer;

        if (renderer && camera.isOrthographic && camera.frustums.length === 1) {
            this._applyOrthographic(camera, renderer);
            return;
        }

        if (this._perspectiveFar) {
            camera.setNearFar(camera.frustums[0].near, this._perspectiveFar);
            this._perspectiveFar = 0.0;
            this._movedAt = performance.now();
        }

        if (!renderer || !camera.reverseDepthActive || !this._readRange(renderer, 0.0)) {
            super.applyNear(camera);
            return;
        }

        const nearest = this._depthRange[0];
        const current = camera.frustums[0].near;
        const near = Math.min(Math.max(current, getNearStep(nearest / 8.0)), getNearStep(nearest / 4.0));
        const maxNear = this._resolveNear(Math.max(0.0, camera.getAltitude()));
        const targetNear = Math.min(Math.max(near, MIN_NEAR), maxNear);

        if (current !== targetNear) {
            camera.setNearFar(targetNear);
        }

        if (
            nearest < RELATIVE_CENTER_NEAREST &&
            renderer.relativeCenter.distance(camera.eye) > RELATIVE_CENTER_DISTANCE
        ) {
            renderer.setRelativeCenter(camera.eye);
        }
    }

    protected _readRange(renderer: Renderer, delay: number): boolean {
        const { depthRange, activeCamera, handler } = renderer;

        const hasRange = depthRange.getRange(this._depthRange);
        const now = performance.now();

        if (activeCamera.isMoving) {
            this._movedAt = now;
        }

        const isOutdated = depthRange.readAt <= this._movedAt + delay;
        const way = depthRange.eye.distance(activeCamera.eye);

        if (
            now - this._readAt >= READ_INTERVAL ||
            (now - this._movedAt > delay && (isOutdated || handler.idleMode)) ||
            (!activeCamera.isOrthographic &&
                (activeCamera.isFlying() || way > this._depthRange[0] - activeCamera.frustums[0].near * 2.0))
        ) {
            this._readAt = now;
            depthRange.requestRead();
        }

        if (isOutdated) {
            renderer.requestRedraw();
        }

        return hasRange;
    }

    protected _applyOrthographic(camera: PlanetCamera, renderer: Renderer): void {
        const { depthRange, handler } = renderer;

        const frustum = camera.frustums[0];

        const altitude = Math.max(0.0, camera.getAltitude());
        const viewRadius = Math.hypot(frustum.right, frustum.top);
        const horizon = depthRange.maxDistance + Math.sqrt(viewRadius * (viewRadius + 2.0 * camera.eye.length()));
        const planetFar = altitude + camera.planet.ellipsoid.getEquatorialSize() * 2.0;
        const pixelSize = (frustum.top - frustum.bottom) / handler.getHeight();
        const closest = pixelSize * DEPTH_STEP_PIXELS * DEPTH_STEPS;

        let farthest = horizon;

        if (!this._perspectiveFar) {
            this._perspectiveFar = frustum.far;
            this._movedAt = performance.now();
        }

        if (closest < horizon && this._readRange(renderer, WIDEST_READ_DELAY)) {
            const isMoving = performance.now() - this._movedAt <= WIDEST_DELAY;

            if (isMoving || depthRange.readAt > this._movedAt + WIDEST_READ_DELAY) {
                farthest = Math.min(horizon, this._depthRange[1] * FAR_MARGIN);
            }
        }

        const near = this._resolveNear(altitude);
        const far = getFarStep(Math.min(planetFar, Math.max(closest, farthest)));

        if (near !== frustum.near || far !== frustum.far) {
            camera.setNearFar(near, far);
        }
    }
}
