import style from "./satellite.json";
import softStyle from "./satelliteSoft.json";
import type { IMVTStyle } from "./styleJson";

/**
 * The satellite style, place names, borders and roads over satellite imagery for vector tiles of the OpenMapTiles
 * schema, as a style document: satellite.json. satelliteLabels and satelliteLines make the rules of it with their
 * style option, labelRulesFromStyle and lineRulesFromStyle make them of any style document.
 */
// The types of a JSON import are of its values, not of a style document
export const SATELLITE_STYLE: IMVTStyle = style as unknown as IMVTStyle;

/**
 * The default style of the extension: the satellite style, softer. See-through roads, wide light country borders
 * and no region borders, blue water names, and places shown on closer zooms. satelliteSoft.json, made in the style
 * editor of the sandbox. It has the rules, the kinds and the variables of the satellite style, with colors of its
 * own: satelliteLabels and satelliteLines make the rules of it.
 */
export const SATELLITE_SOFT_STYLE: IMVTStyle = softStyle as unknown as IMVTStyle;

/**
 * The styles of the extension by their name, the default one first: "satellite-soft" and "satellite".
 */
export const MVT_STYLES: Record<string, IMVTStyle> = {
    [SATELLITE_SOFT_STYLE.name as string]: SATELLITE_SOFT_STYLE,
    [SATELLITE_STYLE.name as string]: SATELLITE_STYLE
};
