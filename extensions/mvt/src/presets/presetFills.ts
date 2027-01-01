import type { IMVTFillRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./styles";
import { fillRulesFromStyle } from "./styleJson";
import type { IMVTStyle } from "./styleJson";

/**
 * Options of the fill preset: which areas are drawn and their colors.
 * The defaults written here are the ones of the satellite style, another style has its own.
 * @property {boolean} [waterAreas=true] - Seas, lakes and wide rivers.
 * @property {MVTColor} [waterAreaColor="#2e5060"] - Water color.
 * @property {number} [waterAreaOpacity=1] - Water opacity multiplier.
 * @property {IMVTStyle} [style=SATELLITE_STYLE] - Style document the rules are made of: a style with the kinds
 * and the variables the options set.
 */
export interface IPresetFillsOptions {
    waterAreas?: boolean;
    waterAreaColor?: MVTColor;
    waterAreaOpacity?: number;
    style?: IMVTStyle;
}

/**
 * Fill rules of areas for vector tiles of the OpenMapTiles schema (https://openmaptiles.org/schema/), made of
 * the "fills" of a style document: the options set its kinds and variables.
 *
 * The style is the satellite style (SATELLITE_STYLE, satellite.json) unless the options give another one:
 * the seas, the lakes and the wide rivers are evened with a dark blue, as the Mapbox satellite style does.
 * The imagery of the water has waves, sun glints and seams of its pictures: the color hides them on far zooms
 * and goes away between the zooms 10 and 16, where the water itself is seen.
 *
 * The rule id of the satellite style is "water-area".
 * @example
 * new MVTLayer("Overlay", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     fills: presetFills(),
 *     lines: presetLines(),
 *     labels: presetLabels()
 * });
 * @param {IPresetFillsOptions} [options] - What is drawn, its color, the style.
 * @returns {IMVTFillRule[]} - Rules in the drawing order.
 */
export function presetFills(options: IPresetFillsOptions = {}): IMVTFillRule[] {
    return fillRulesFromStyle(options.style || SATELLITE_STYLE, {
        kinds: {
            waterAreas: options.waterAreas
        },
        variables: {
            waterAreaColor: options.waterAreaColor,
            waterAreaOpacity: options.waterAreaOpacity
        }
    });
}
