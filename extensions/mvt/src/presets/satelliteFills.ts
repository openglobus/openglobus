import type { IMVTFillRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./satelliteStyle";
import { fillRulesFromStyle } from "./styleJson";

/**
 * Options of the water for satellite imagery.
 * @property {boolean} [waterAreas=true] - Seas, lakes and wide rivers.
 * @property {MVTColor} [waterAreaColor="#2e5060"] - Water color.
 * @property {number} [waterAreaOpacity=1] - Water opacity multiplier.
 */
export interface ISatelliteFillsOptions {
    waterAreas?: boolean;
    waterAreaColor?: MVTColor;
    waterAreaOpacity?: number;
}

/**
 * Fill rules of the water for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): the seas, the lakes and the wide rivers are evened with a dark blue,
 * as the Mapbox satellite style does. The imagery of the water has waves, sun glints and seams of its pictures:
 * the color hides them on far zooms and goes away between the zooms 10 and 16, where the water itself is seen.
 *
 * The rules are made of the "fills" of the style document satellite.json (SATELLITE_STYLE), the options set
 * its kinds and variables.
 *
 * The rule id is "water-area".
 * @example
 * new MVTLayer("Overlay", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     fills: satelliteFills(),
 *     lines: satelliteLines(),
 *     labels: satelliteLabels()
 * });
 * @param {ISatelliteFillsOptions} [options] - What is drawn and its color.
 * @returns {IMVTFillRule[]} - Rules in the drawing order.
 */
export function satelliteFills(options: ISatelliteFillsOptions = {}): IMVTFillRule[] {
    return fillRulesFromStyle(SATELLITE_STYLE, {
        kinds: {
            waterAreas: options.waterAreas
        },
        variables: {
            waterAreaColor: options.waterAreaColor,
            waterAreaOpacity: options.waterAreaOpacity
        }
    });
}
