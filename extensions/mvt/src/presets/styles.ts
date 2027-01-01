import satellite from "./satellite.json";
import type { IMVTStyle } from "./styleJson";

/**
 * Style documents of the extension, for vector tiles of the OpenMapTiles schema. presetLabels, presetLines and
 * presetFills make the rules of one of them, the satellite style by default; labelRulesFromStyle, lineRulesFromStyle
 * and fillRulesFromStyle make them of any style document.
 */

/**
 * Place names, borders, roads and water over satellite imagery: satellite.json. The default style of the presets.
 */
// The types of a JSON import are of its values, not of a style document
export const SATELLITE_STYLE: IMVTStyle = satellite as unknown as IMVTStyle;
