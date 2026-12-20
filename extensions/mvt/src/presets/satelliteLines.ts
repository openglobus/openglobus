import type { IMVTLineRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./satelliteStyle";
import { lineRulesFromStyle } from "./styleJson";

/**
 * Options of the borders and roads for satellite imagery.
 * @property {boolean} [borders=true] - Country borders.
 * @property {boolean} [regionBorders=true] - Borders of states and provinces, dashed.
 * @property {boolean} [maritimeBorders=false] - Country borders in the sea, dashed: the outer edge of the territorial
 * waters and the borders between the waters of two countries.
 * @property {boolean} [roads=true] - Motorways, trunk and primary roads.
 * @property {boolean} [minorRoads=true] - The other roads and streets, on close zooms.
 * @property {number} [scale=1] - Line width multiplier.
 * @property {MVTColor} [borderColor="#f08298"] - Borders color.
 * @property {MVTColor} [roadColor="#b8c3d2"] - Roads color.
 * @property {MVTColor} [maritimeColor="#7fd0ff"] - Borders in the sea color.
 * @property {number} [roadOpacity=1] - Roads opacity multiplier.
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
}

/**
 * Line rules of borders and roads for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): thin reddish borders, dashed for regions, and bluish gray
 * roads that get wider with the zoom, the roads under the borders. Borders in the sea, light blue and dashed,
 * are drawn when they are asked for.
 *
 * The rules are made of the "lines" of the style document satellite.json (SATELLITE_STYLE), the options set
 * its kinds and variables.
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
    return lineRulesFromStyle(SATELLITE_STYLE, {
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
