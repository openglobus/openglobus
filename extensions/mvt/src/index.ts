export { default, EXTENSION_ID } from "./extension";
export type { IMVTExports } from "./extension";

export { MVTLayer } from "./MVTLayer";
export type { IMVTLayerParams, IMVTLayerStats } from "./MVTLayer";

export { OPENFREEMAP_ATTRIBUTION, OPENFREEMAP_TILEJSON } from "./presets/openFreeMap";
export { presetLabels } from "./presets/presetLabels";
export type { IPresetLabelsOptions } from "./presets/presetLabels";
export { presetLines } from "./presets/presetLines";
export type { IPresetLinesOptions } from "./presets/presetLines";
export { presetFills } from "./presets/presetFills";
export type { IPresetFillsOptions } from "./presets/presetFills";
export { SATELLITE_STYLE } from "./presets/styles";
export { compileStyleFilter, fillRulesFromStyle, labelRulesFromStyle, lineRulesFromStyle } from "./presets/styleJson";
export type {
    IMVTStyle,
    IMVTStyleCondition,
    IMVTStyleFillRule,
    IMVTStyleLabelRule,
    IMVTStyleLabelStyle,
    IMVTStyleLabelVariants,
    IMVTStyleLineRule,
    IMVTStyleOptions,
    IMVTStylePriorityTerm,
    MVTNameLanguage,
    MVTStyleFilter,
    MVTStylePitchDistance,
    MVTStylePriority
} from "./presets/styleJson";

export type { IMVTFillRule, IMVTLineRule } from "./drape/types";

export type {
    IMVTDotStyle,
    IMVTLabelRule,
    IMVTLabelStyle,
    IMVTZoomStops,
    MVTAnchor,
    MVTColor,
    MVTValueCallback,
    MVTZoomValue
} from "./labels/types";
export type { IMVTLabelPicking } from "./labels/label";

export { ARIAL_FONT, DEFAULT_FONT, GOOGLE_SANS_FONT } from "./labels/fonts";
export { interpolateStops } from "./labels/styleValue";
export { resolutionFromZoom, zoomFromResolution } from "./labels/styleZoom";
export { fitTextToAtlas, shapeText } from "./labels/shaping";
export { LabelDeclutter } from "./labels/LabelDeclutter";

export { PbfReader } from "./tile/PbfReader";
export {
    MVT_LINESTRING,
    MVT_POINT,
    MVT_POLYGON,
    MVT_UNKNOWN,
    tileCoordinatesToLonLat,
    VectorTile,
    VectorTileFeature,
    VectorTileLayer
} from "./tile/VectorTile";
export type { MVTProperties, MVTValue } from "./tile/VectorTile";
export { decodeMVTFeatures } from "./tile/decodeMVTFeatures";
