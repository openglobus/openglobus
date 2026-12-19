/**
 * Web Mercator math of the tile decoder. The decoder runs in a worker,
 * so it can't take it from "@openglobus/og".
 */

/** Half of the Web Mercator square side, meters. */
export const POLE = 20037508.34;

/** Web Mercator square side, meters. */
export const POLE2 = POLE * 2.0;

const DEG = 180.0 / Math.PI;

/**
 * Converts mercator x to degrees longitude.
 * @param {number} x - Mercator x, meters.
 * @returns {number} -
 */
export function inverseLon(x: number): number {
    return (180.0 * x) / POLE;
}

/**
 * Converts mercator y to degrees latitude.
 * @param {number} y - Mercator y, meters.
 * @returns {number} -
 */
export function inverseLat(y: number): number {
    return DEG * (2.0 * Math.atan(Math.exp((y * Math.PI) / POLE)) - Math.PI * 0.5);
}

/**
 * Converts degrees latitude to mercator y.
 * @param {number} lat - Degrees latitude.
 * @returns {number} -
 */
export function forwardLat(lat: number): number {
    return (Math.log(Math.tan(((90.0 + lat) * Math.PI) / 360.0)) * POLE) / Math.PI;
}
