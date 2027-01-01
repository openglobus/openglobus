import type { IMVTLineRule } from "../drape/types";
import type { MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./styles";
import { lineRulesFromStyle } from "./styleJson";
import type { IMVTStyle } from "./styleJson";

/**
 * Options of the line preset: which borders, roads and rivers are drawn, their colors and widths.
 * The defaults written here are the ones of the satellite style, another style has its own.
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
 * @property {IMVTStyle} [style=SATELLITE_STYLE] - Style document the rules are made of: a style with the kinds
 * and the variables the options set.
 */
export interface IPresetLinesOptions {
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
    style?: IMVTStyle;
}

/**
 * Line rules of borders, roads and rivers for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/), made of the "lines" of a style document: the options set its kinds
 * and variables.
 *
 * The style is the satellite style (SATELLITE_STYLE, satellite.json) unless the options give another one:
 * wide light country borders, thin dashed ones of states and provinces, and see-through bluish gray roads that get
 * wider with the zoom, the roads under the borders. Borders in the sea, light blue and dashed, are drawn when they
 * are asked for. Rivers and canals are thin blue lines under the roads, along their whole way: a wide river has its
 * line in the middle of its water (see presetFills), a narrow one is its line only. Streams come on close zooms,
 * thinner and fainter.
 *
 * Rule ids of the satellite style are "stream", "river", "road-minor", "road-middle", "road-primary", "road-major",
 * "border-maritime", "border-region" and "border-country".
 * @example
 * new MVTLayer("Overlay", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     lines: presetLines({ minorRoads: false }),
 *     labels: presetLabels()
 * });
 * @param {IPresetLinesOptions} [options] - What is drawn, colors, the widths scale, the style.
 * @returns {IMVTLineRule[]} - Rules in the drawing order.
 */
export function presetLines(options: IPresetLinesOptions = {}): IMVTLineRule[] {
    return lineRulesFromStyle(options.style || SATELLITE_STYLE, {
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
