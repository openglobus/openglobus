import type { IMVTLineRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_SOFT_STYLE } from "./satelliteStyle";
import { lineRulesFromStyle } from "./styleJson";
import type { IMVTStyle } from "./styleJson";

/**
 * Options of the borders and roads for satellite imagery.
 * @property {boolean} [borders=true] - Country borders.
 * @property {boolean} [regionBorders=true] - Borders of states and provinces, dashed: the satellite style has them,
 * the default one hasn't.
 * @property {boolean} [maritimeBorders=false] - Country borders in the sea, dashed: the outer edge of the territorial
 * waters and the borders between the waters of two countries.
 * @property {boolean} [roads=true] - Motorways, trunk and primary roads.
 * @property {boolean} [minorRoads=true] - The other roads and streets, on close zooms.
 * @property {number} [scale=1] - Line width multiplier.
 * @property {MVTColor} [borderColor="rgba(255,196,148,0.5)"] - Borders color, "#f08298" in the satellite style.
 * @property {MVTColor} [roadColor="rgba(184,195,210,0.6)"] - Roads color, "#b8c3d2" in the satellite style.
 * @property {MVTColor} [maritimeColor="#7fd0ff"] - Borders in the sea color.
 * @property {number} [roadOpacity=1] - Roads opacity multiplier.
 * @property {IMVTStyle} [style=SATELLITE_SOFT_STYLE] - Style document the rules are made of: SATELLITE_STYLE,
 * or a document of the same rules, kinds and variables.
 */
export interface ISatelliteLinesOptions {
    borders?: boolean;
    regionBorders?: boolean;
    maritimeBorders?: boolean;
    roads?: boolean;
    minorRoads?: boolean;
    scale?: number;
    borderColor?: MVTColor;
    roadColor?: MVTColor;
    maritimeColor?: MVTColor;
    roadOpacity?: number;
    style?: IMVTStyle;
}

/**
 * Line rules of borders and roads for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): wide light country borders and see-through bluish gray roads that get wider
 * with the zoom, the roads under the borders. Borders in the sea, light blue and dashed, are drawn when they are
 * asked for. The satellite style (style: SATELLITE_STYLE) has thin reddish borders, dashed ones for regions too,
 * and roads that aren't see-through.
 *
 * The rules are made of the "lines" of the style document satelliteSoft.json (SATELLITE_SOFT_STYLE), or of the style
 * of the options, the options set its kinds and variables.
 *
 * Rule ids are "road-minor", "road-middle", "road-primary", "road-major", "border-maritime", "border-region"
 * and "border-country".
 * @example
 * new MVTLayer("Overlay", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     lines: satelliteLines({ minorRoads: false }),
 *     labels: satelliteLabels()
 * });
 * @param {ISatelliteLinesOptions} [options] - What is drawn, colors and the widths scale.
 * @returns {IMVTLineRule[]} - Rules in the drawing order.
 */
export function satelliteLines(options: ISatelliteLinesOptions = {}): IMVTLineRule[] {
    return lineRulesFromStyle(options.style || SATELLITE_SOFT_STYLE, {
        kinds: {
            borders: options.borders,
            regionBorders: options.regionBorders,
            maritimeBorders: options.maritimeBorders,
            roads: options.roads,
            minorRoads: options.minorRoads
        },
        variables: {
            roadColor: options.roadColor,
            borderColor: options.borderColor,
            maritimeColor: options.maritimeColor,
            roadOpacity: options.roadOpacity
        },
        scale: options.scale
    });
}
