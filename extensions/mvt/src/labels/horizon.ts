const RAD = Math.PI / 180;

const HALF_PI = Math.PI / 2;

// The camera is tilted from the first pitch on, the margin grows to its size up to the second one.
// Below them the hidden ground is out of the screen anyway, but for a planet seen from far away:
// its horizon is on the screen without a tilt, and the labels at it stay.
const TILT_START = 30 * RAD;
const TILT_FULL = 50 * RAD;

// A camera looking at the horizon or over it has no view center on the ground. It is taken as looking
// this far under the horizon, so a strip under the horizon stays free of labels whatever the tilt is.
const MIN_VIEW_DEPRESSION = 8 * RAD;

function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

/**
 * Returns how far under the horizon the labels of a tilted camera are hidden, radians:
 * a label seen closer to the horizon than this isn't shown.
 *
 * Styles of Mapbox hide the symbols farther from the view center than two screen heights
 * (their "distance-from-center" filters), the screen height being the ground the screen covers
 * at its center. On flat ground the camera sees a point at that distance at an angle under the horizon
 * that depends only on how far under the horizon the camera looks. The angle is what is returned,
 * measured from the horizon of the planet, so the labels end at the same place of the screen
 * whatever the camera height is.
 * @param {number} lookDown - Angle of the camera direction under its horizontal plane, radians:
 * PI / 2 looking straight down, negative looking up.
 * @param {number} dip - Angle of the horizon under the horizontal plane, radians.
 * @param {number} viewAngle - Vertical field of view, degrees.
 * @param {number} distance - Labels are shown up to this distance from the view center, screen heights,
 * negative is closer than the center. Infinity shows all of them.
 * @returns {number} - Zero when nothing is hidden.
 */
export function getHorizonMargin(lookDown: number, dip: number, viewAngle: number, distance: number): number {
    // Not a number, or no limit
    if (!(distance < Infinity)) {
        return 0;
    }

    const tilt = smoothstep(TILT_START, TILT_FULL, HALF_PI - lookDown);

    if (tilt <= 0) {
        return 0;
    }

    // The view center is seen at the angle beta under the horizon, at the distance D from the camera.
    // A point c * D farther along the ground is seen at atan(sin(beta) / (cos(beta) + c)).
    const beta = Math.max(MIN_VIEW_DEPRESSION, Math.min(HALF_PI, lookDown - dip));
    // Negative for a point closer than the view center
    const c = 2 * distance * Math.tan(viewAngle * RAD * 0.5);

    return tilt * Math.atan2(Math.sin(beta), Math.max(1e-6, Math.cos(beta) + c));
}

/**
 * Returns the angle of the horizon under the horizontal plane of the camera, radians.
 * @param {number} height - Camera height over the planet surface, meters.
 * @param {number} radius - Planet radius, meters.
 * @returns {number} -
 */
export function getHorizonDip(height: number, radius: number): number {
    return height > 0 ? Math.acos(radius / (radius + height)) : 0;
}
