import type { MVTColor, MVTValueCallback, MVTZoomValue } from "../labels/types";

/**
 * Rule that draws the line features of one source layer on the terrain.
 * @property {string} [id] - Rule id.
 * @property {string} layer - Source layer name in the tile, e.g. "transportation".
 * @property {number} [minZoom] - Style zoom the lines are drawn from.
 * @property {number} [maxZoom] - Style zoom the lines are drawn below.
 * @property {Function} [filter] - Feature filter, called with the feature properties and the tile zoom.
 * It is called once for the features with the same properties.
 * @property {MVTColor} [color="#ffffff"] - Line color.
 * @property {MVTZoomValue} [opacity=1] - Opacity.
 * @property {MVTZoomValue} [width=1] - Line width, pixels.
 * @property {[number, number]} [dash] - Lengths of a dash and of a gap, pixels.
 */
export interface IMVTLineRule {
    id?: string;
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTValueCallback<boolean>;
    color?: MVTColor;
    opacity?: MVTZoomValue;
    width?: MVTZoomValue;
    dash?: [number, number];
}

/**
 * Rule that draws the polygon features of one source layer on the terrain.
 * @property {string} [id] - Rule id.
 * @property {string} layer - Source layer name in the tile, e.g. "water".
 * @property {number} [minZoom] - Style zoom the polygons are drawn from.
 * @property {number} [maxZoom] - Style zoom the polygons are drawn below.
 * @property {Function} [filter] - Feature filter, called with the feature properties and the tile zoom.
 * It is called once for the features with the same properties.
 * @property {MVTColor} [color="#ffffff"] - Fill color.
 * @property {MVTZoomValue} [opacity=1] - Opacity.
 */
export interface IMVTFillRule {
    id?: string;
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTValueCallback<boolean>;
    color?: MVTColor;
    opacity?: MVTZoomValue;
}

export type MVTDrapeRule = IMVTLineRule | IMVTFillRule;
