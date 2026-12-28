import type { BandFunction } from "./types";

/**
 * Functions for the `bandFunction` render option. An application can add its own ones.
 * @example
 * geotiff.BAND_FUNCTIONS.sum = ([a, b], result, isNoData) => {
 *     for (let i = 0; i < result.length; i++) {
 *         result[i] = isNoData(a[i]) || isNoData(b[i]) ? NaN : a[i] + b[i];
 *     }
 * };
 */
export const BAND_FUNCTIONS: Record<string, BandFunction> = {
    /** NDVI, NDWI, NDBI, NBR and other indices of the form (a - b) / (a + b) */
    normalizedDifference: ([a, b], result, isNoData) => {
        for (let i = 0; i < result.length; i++) {
            if (isNoData(a[i]) || isNoData(b[i])) {
                result[i] = NaN;
                continue;
            }
            const sum = a[i] + b[i];
            result[i] = sum !== 0 ? (a[i] - b[i]) / sum : 0;
        }
    },
    ratio: ([a, b], result, isNoData) => {
        for (let i = 0; i < result.length; i++) {
            if (isNoData(a[i]) || isNoData(b[i])) {
                result[i] = NaN;
                continue;
            }
            result[i] = b[i] !== 0 ? a[i] / b[i] : 0;
        }
    },
    difference: ([a, b], result, isNoData) => {
        for (let i = 0; i < result.length; i++) {
            result[i] = isNoData(a[i]) || isNoData(b[i]) ? NaN : a[i] - b[i];
        }
    }
};
