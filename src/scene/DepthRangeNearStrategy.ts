import type { PlanetCamera } from "../camera/PlanetCamera";
import { AltitudeNearPlaneStrategy, type IAltitudeNearPlaneStrategyParams } from "./AltitudeNearPlaneStrategy";

const MIN_NEAR = 0.1;
const RELATIVE_CENTER_NEAREST = 20.0;
const RELATIVE_CENTER_DISTANCE = 10000.0;

function getNearStep(distance: number): number {
    return 10 ** Math.floor(Math.log10(distance));
}

/**
 * Sets the near plane by the nearest distance in the depth buffer.
 * @class
 *
 * @param {IAltitudeNearPlaneStrategyParams} [params] - Strategy parameters:
 * @param {IAltitudeNearPlaneRule[]} [params.rules] - Farthest near plane up to each altitude, in meters.
 */
export class DepthRangeNearStrategy extends AltitudeNearPlaneStrategy {
    protected _depthRange: number[];

    constructor(params: IAltitudeNearPlaneStrategyParams = {}) {
        super(params);
        this._depthRange = [0.0, 0.0];
    }

    public override applyNear(camera: PlanetCamera): void {
        const renderer = camera.planet.renderer;

        if (!renderer || !camera.reverseDepthActive) {
            super.applyNear(camera);
            return;
        }

        renderer.depthRange.requestRead();

        if (!renderer.depthRange.getRange(this._depthRange)) {
            super.applyNear(camera);
            return;
        }

        const nearest = this._depthRange[0];
        const current = camera.frustums[0].near;

        //
        // Between the two steps the plane stays where it is,
        // so it does not jump back and forth.
        //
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
}
