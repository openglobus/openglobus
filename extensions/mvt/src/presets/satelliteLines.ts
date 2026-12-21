import type { IMVTLineRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./satelliteStyle";
import { lineRulesFromStyle } from "./styleJson";

/**
 * Options of the borders, roads and rivers for satellite imagery.
 * @property {boolean} [borders=true] - Country borders.
 * @property {boolean} [regionBorders=true] - Borders of states and provinces, dashed, from the zoom 3.
 * @property {boolean} [maritimeBorders=false] - Country borders in the sea, dashed: the outer edge of the territorial
 * waters and the borders between the waters of two countries.
 * @property {boolean} [roads=true] - Motorways, trunk and primary roads.
 * @property {boolean} [minorRoads=true] - The other roads and streets, on close zooms.
 * @property {boolean} [rivers=true] - Rivers and canals, from the zoom 5.
 * @property {boolean} [streams=true] - Streams, from the zoom 12. They are drawn when the rivers are.
 * @property {number} [scale=1] - Line width multiplier.
 * @property {MVTColor} [borderColor="rgba(255,196,148,0.5)"] - Country borders color.
 * @property {MVTColor} [regionBorderColor="#ffc494"] - Borders of states and provinces color.
 * @property {MVTColor} [roadColor="rgba(184,195,210,0.6)"] - Roads color.
 * @property {MVTColor} [maritimeColor="#7fd0ff"] - Borders in the sea color.
 * @property {MVTColor} [riverColor="#5cbeff"] - Rivers and streams color.
 * @property {number} [roadOpacity=1] - Roads opacity multiplier.
 */
export interface ISatelliteLinesOptions {
    borders?: boolean;
    regionBorders?: boolean;
    maritimeBorders?: boolean;
    roads?: boolean;
    minorRoads?: boolean;
    rivers?: boolean;
    streams?: boolean;
    scale?: number;
    borderColor?: MVTColor;
    regionBorderColor?: MVTColor;
    roadColor?: MVTColor;
    maritimeColor?: MVTColor;
    riverColor?: MVTColor;
    roadOpacity?: number;
}

/**
 * Line rules of borders, roads and rivers for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): wide light country borders, thin dashed ones of states and provinces,
 * and see-through bluish gray roads that get wider with the zoom, the roads under the borders. Borders in the sea,
 * light blue and dashed, are drawn when they are asked for.
 *
 * Rivers and canals are thin blue lines under the roads, along their whole way: a wide river has its line
 * in the middle of its water (see satelliteFills), a narrow one is its line only. Streams come on close zooms,
 * thinner and fainter.
 *
 * The rules are made of the "lines" of the style document satellite.json (SATELLITE_STYLE), the options set
 * its kinds and variables.
 *
 * Rule ids are "stream", "river", "road-minor", "road-middle", "road-primary", "road-major", "border-maritime",
 * "border-region" and "border-country".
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
            minorRoads: options.minorRoads,
            rivers: options.rivers,
            streams: options.streams
        },
        variables: {
            roadColor: options.roadColor,
            borderColor: options.borderColor,
            regionBorderColor: options.regionBorderColor,
            maritimeColor: options.maritimeColor,
            riverColor: options.riverColor,
            roadOpacity: options.roadOpacity
        },
        scale: options.scale
    });
}
