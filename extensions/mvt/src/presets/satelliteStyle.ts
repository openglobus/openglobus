import style from "./satellite.json";
import type { IMVTStyle } from "./styleJson";

/**
 * The default style of the extension, place names, borders and roads over satellite imagery for vector tiles
 * of the OpenMapTiles schema, as a style document: satellite.json. satelliteLabels and satelliteLines make
 * the rules of it, labelRulesFromStyle and lineRulesFromStyle make them of any style document.
 */
// The types of a JSON import are of its values, not of a style document
export const SATELLITE_STYLE: IMVTStyle = style as unknown as IMVTStyle;
