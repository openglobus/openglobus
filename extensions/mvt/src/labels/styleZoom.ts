/** Earth equator length, meters, the Web Mercator world width. */
export const EARTH_CIRCUMFERENCE = 40075016.685578488;

/** World width at zoom 0 in pixels, as vector tile styles count the zoom. */
export const STYLE_TILE_SIZE = 512;

const RAD = Math.PI / 180;

// Near the poles the Web Mercator scale grows without a limit
const MIN_COS_LAT = 0.2;

/**
 * Returns the zoom vector tile styles use (512 px world at zoom 0) for the ground resolution.
 * Halving the resolution adds one zoom. On the Web Mercator map a pixel covers less ground
 * away from the equator, so the same resolution is a lower zoom there.
 * @param {number} metersPerPixel - Ground meters in a screen pixel.
 * @param {number} [lat=0] - Degrees latitude of the place.
 * @param {number} [circumference] - Planet equator length, meters.
 * @param {number} [tileSize=512] - World width at zoom 0, pixels.
 * @returns {number} -
 */
export function zoomFromResolution(
    metersPerPixel: number,
    lat: number = 0,
    circumference: number = EARTH_CIRCUMFERENCE,
    tileSize: number = STYLE_TILE_SIZE
): number {
    if (!(metersPerPixel > 0)) {
        return 0;
    }
    const k = Math.max(MIN_COS_LAT, Math.cos(lat * RAD));
    return Math.log2((circumference * k) / (tileSize * metersPerPixel));
}

/**
 * Returns the ground resolution of the zoom, the inverse of zoomFromResolution.
 * @param {number} zoom - Style zoom.
 * @param {number} [lat=0] - Degrees latitude of the place.
 * @param {number} [circumference] - Planet equator length, meters.
 * @param {number} [tileSize=512] - World width at zoom 0, pixels.
 * @returns {number} - Ground meters in a screen pixel.
 */
export function resolutionFromZoom(
    zoom: number,
    lat: number = 0,
    circumference: number = EARTH_CIRCUMFERENCE,
    tileSize: number = STYLE_TILE_SIZE
): number {
    const k = Math.max(MIN_COS_LAT, Math.cos(lat * RAD));
    return (circumference * k) / (tileSize * Math.pow(2, zoom));
}

/**
 * Returns ground meters in a screen pixel at the distance, for a perspective camera.
 * @param {number} distance - Distance from the camera to the ground, meters.
 * @param {number} viewAngle - Vertical field of view, degrees.
 * @param {number} viewportHeight - Viewport height, pixels.
 * @returns {number} -
 */
export function resolutionAtDistance(distance: number, viewAngle: number, viewportHeight: number): number {
    return (2 * distance * Math.tan(viewAngle * RAD * 0.5)) / Math.max(1, viewportHeight);
}
