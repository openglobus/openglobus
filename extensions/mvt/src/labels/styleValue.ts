import type { MVTProperties } from "../tile/VectorTile";
import type { IMVTLabelStyle, MVTAnchor, MVTZoomValue } from "./types";

/**
 * Interpolates the value between zoom stops, as an "interpolate" expression of the Mapbox style spec.
 * Out of the stops range the nearest stop value is returned.
 * @param {number} zoom - Zoom.
 * @param {Array.<[number, number]>} stops - [zoom, value] pairs in ascending zoom order.
 * @param {number} [base=1] - Interpolation base, 1 is linear.
 * @returns {number} -
 */
export function interpolateStops(zoom: number, stops: [number, number][], base: number = 1): number {
    const n = stops.length;

    if (n === 0) {
        return 0;
    }

    if (zoom <= stops[0][0]) {
        return stops[0][1];
    }

    if (zoom >= stops[n - 1][0]) {
        return stops[n - 1][1];
    }

    let i = 1;
    while (zoom >= stops[i][0]) {
        i++;
    }

    const z0 = stops[i - 1][0],
        z1 = stops[i][0],
        v0 = stops[i - 1][1],
        v1 = stops[i][1];

    const d = z1 - z0,
        p = zoom - z0;

    const t = d === 0 ? 0 : base === 1 ? p / d : (Math.pow(base, p) - 1) / (Math.pow(base, d) - 1);

    return v0 + (v1 - v0) * t;
}

/**
 * Returns the value at the zoom.
 * @param {MVTZoomValue | undefined} value - Constant, zoom stops or a function.
 * @param {MVTProperties} properties - Feature properties, given to the function.
 * @param {number} zoom - Style zoom.
 * @param {number} def - Result for an undefined or not numeric value.
 * @returns {number} -
 */
export function evaluateZoomValue(
    value: MVTZoomValue | undefined,
    properties: MVTProperties,
    zoom: number,
    def: number
): number {
    if (typeof value === "number") {
        return value;
    }

    if (value == null) {
        return def;
    }

    const res = typeof value === "function" ? value(properties, zoom) : interpolateStops(zoom, value.stops, value.base);

    return typeof res === "number" && res === res ? res : def;
}

/**
 * Whether the value changes with the zoom.
 * @param {MVTZoomValue | undefined} value - Value.
 * @returns {boolean} -
 */
export function isZoomDependent(value: MVTZoomValue | undefined): boolean {
    return value != null && typeof value !== "number";
}

const WEIGHTS: Record<string, number> = {
    regular: 0,
    medium: 0.02,
    bold: 0.045
};

/**
 * Returns the stroke growth of the weight, em.
 * @param {number | string | undefined} weight - "regular", "medium", "bold" or the growth itself.
 * @returns {number} -
 */
export function getWeightBias(weight: IMVTLabelStyle["weight"]): number {
    if (typeof weight === "number") {
        return weight;
    }
    return (weight && WEIGHTS[weight]) || 0;
}

/**
 * Returns the italic shear, the x shift per em of height.
 * @param {boolean | number | undefined} italic - Italic.
 * @returns {number} -
 */
export function getItalicSkew(italic: IMVTLabelStyle["italic"]): number {
    if (typeof italic === "number") {
        return italic;
    }
    return italic ? 0.2 : 0;
}

const ANCHORS: MVTAnchor[] = ["center", "left", "right", "top", "bottom"];

/**
 * Returns the anchors of the style in the order they are tried.
 * @param {IMVTLabelStyle} style - Label style.
 * @returns {MVTAnchor[]} -
 */
export function getStyleAnchors(style: IMVTLabelStyle): MVTAnchor[] {
    const a = style.anchor;

    if (Array.isArray(a)) {
        const res = a.filter((v) => ANCHORS.indexOf(v) !== -1);
        if (res.length) {
            return res;
        }
    } else if (a && ANCHORS.indexOf(a) !== -1) {
        return [a];
    }

    // Engine label alignment
    if (style.align === "left" || style.align === "right") {
        return [style.align];
    }

    return ["center"];
}

/**
 * Applies the text transform of the style.
 * @param {string} text - Text.
 * @param {string} [transform] - "uppercase", "lowercase" or "none".
 * @returns {string} -
 */
export function transformText(text: string, transform?: IMVTLabelStyle["textTransform"]): string {
    if (transform === "uppercase") {
        return text.toUpperCase();
    }
    if (transform === "lowercase") {
        return text.toLowerCase();
    }
    return text;
}
