import type { MVTProperties } from "../tile/VectorTile";

/**
 * CSS color (hex, rgb(), rgba() or a color name) or [r, g, b, a] in 0..1.
 */
export type MVTColor = string | [number, number, number, number?];

/**
 * Side of the text box that sits at the feature point, as in the Mapbox style spec:
 * "left" puts the text to the right of the point, "top" below it.
 */
export type MVTAnchor = "center" | "left" | "right" | "top" | "bottom";

/**
 * Value interpolated between zoom stops, as an "interpolate" expression of the Mapbox style spec.
 * @property {Array.<[number, number]>} stops - [zoom, value] pairs in ascending zoom order.
 * @property {number} [base=1] - Interpolation base, 1 is linear, above 1 the value grows faster at higher zooms.
 */
export interface IMVTZoomStops {
    stops: [number, number][];
    base?: number;
}

/**
 * Number that may depend on the zoom: a constant, zoom stops, or a function called
 * with the feature properties and the style zoom whenever the zoom changes.
 */
export type MVTZoomValue = number | IMVTZoomStops | ((properties: MVTProperties, zoom: number) => number);

/**
 * Dot drawn at the feature point, the text is placed beside it.
 * @property {number} [radius=3] - Fill radius, pixels.
 * @property {MVTColor} [color="#ffffff"] - Fill color.
 * @property {MVTColor} [ringColor="rgba(0,0,0,0.8)"] - Ring color.
 * @property {number} [ringWidth=1.25] - Ring width, pixels.
 * @property {number} [maxZoom] - Style zoom the dot is drawn below. From that zoom the text is centered on the point.
 */
export interface IMVTDotStyle {
    radius?: number;
    color?: MVTColor;
    ringColor?: MVTColor;
    ringWidth?: number;
    maxZoom?: number;
}

/**
 * Label appearance. Lengths marked "em" are in font size units.
 * @property {string} [face] - Font face of the renderer font atlas. Default is the layer font.
 * @property {MVTZoomValue} [size=14] - Font size, pixels.
 * @property {MVTZoomValue} [opacity=1] - Opacity.
 * @property {MVTColor} [color="#ffffff"] - Text color.
 * @property {MVTColor} [haloColor="rgba(0,0,0,0.75)"] - Halo color.
 * @property {number} [haloWidth=1.25] - Halo width, pixels. The font atlas limits it to about 0.15 em.
 * @property {number} [haloBlur=0.5] - Halo edge softness, pixels.
 * @property {number | string} [weight="regular"] - Stroke weight made from the same font: "regular", "medium", "bold",
 * or the stroke growth in em (0.02 is about medium).
 * @property {boolean | number} [italic=false] - Slants the text, a number is the shear (true is 0.2).
 * @property {string} [textTransform="none"] - "none", "uppercase" or "lowercase".
 * @property {number} [letterSpacing=0] - Space added between letters, em.
 * @property {number} [lineHeight=1.2] - Line height, em.
 * @property {number} [maxWidth=10] - Line width the text is wrapped at, em. 0 keeps one line.
 * @property {string} [justify="auto"] - Lines justification: "left", "center", "right",
 * or "auto" that follows the anchor.
 * @property {MVTAnchor | MVTAnchor[]} [anchor="center"] - Text anchor. With an array the first anchor
 * the label fits with is used.
 * @property {number} [radialOffset=0] - Gap between the point (or the dot edge) and the text, em.
 * @property {[number, number]} [offset] - Screen offset, pixels, y is up.
 * @property {number} [padding] - Extra collision space around the label, pixels. Default is the layer declutterPadding.
 * @property {IMVTDotStyle | boolean} [dot] - Dot at the feature point.
 * @property {boolean} [allowOverlap=false] - The label is always shown and doesn't hide others.
 * @property {number} [outline] - Same as haloWidth, as in the engine labels.
 * @property {MVTColor} [outlineColor] - Same as haloColor.
 * @property {string} [align] - Engine label alignment: "left" is anchor "left", "right" is anchor "right".
 */
export interface IMVTLabelStyle {
    face?: string;
    size?: MVTZoomValue;
    opacity?: MVTZoomValue;
    color?: MVTColor;
    haloColor?: MVTColor;
    haloWidth?: number;
    haloBlur?: number;
    weight?: number | "regular" | "medium" | "bold";
    italic?: boolean | number;
    textTransform?: "none" | "uppercase" | "lowercase";
    letterSpacing?: number;
    lineHeight?: number;
    maxWidth?: number;
    justify?: "auto" | "left" | "center" | "right";
    anchor?: MVTAnchor | MVTAnchor[];
    radialOffset?: number;
    offset?: [number, number];
    padding?: number;
    dot?: IMVTDotStyle | boolean;
    allowOverlap?: boolean;
    outline?: number;
    outlineColor?: MVTColor;
    align?: "left" | "center" | "right";
}

export type MVTValueCallback<T> = (properties: MVTProperties, zoom: number) => T;

/**
 * Rule that makes labels from the features of one source layer: of its point features,
 * or along its line features (placement "line").
 * Every rule is applied independently, a feature matching two rules gets two labels.
 * @property {string} [id] - Rule id, unique in the layer. Default is its index in the rules.
 * @property {string} layer - Source layer name in the tile, e.g. "place".
 * @property {number} [minZoom] - Style zoom the labels are shown from.
 * @property {number} [maxZoom] - Style zoom the labels are shown below.
 * @property {Function} [filter] - Feature filter, called with the feature properties and the tile zoom.
 * @property {string | Function} [text="name"] - Feature property with the label text, or a function returning the text.
 * @property {number | Function} [priority=0] - Labels with higher priority win in declutter.
 * @property {IMVTLabelStyle | Function} [label] - Label appearance, or a function returning it for a feature.
 * The function is called once when the tile is built, zoom dependent values are {@link MVTZoomValue}.
 * @property {string} [placement="point"] - "point": a label at every point feature. "line": the text goes along
 * the line features, letter by letter, as a street name does. It is one line of text, repeated along a long line,
 * and it isn't shown where the line is too short or turns too sharply for it. As symbol-placement of the Mapbox style spec.
 * @property {number} [spacing=250] - Line placement: distance between the labels of a line, pixels.
 * The same text isn't repeated closer than that on other lines either.
 * @property {number} [maxAngle=30] - Line placement: how much the line may turn within the length of a letter
 * under a label, degrees.
 * @property {number | Function} [maxCenterDistance] - With a tilted camera the labels of the rule farther from
 * the place it looks at than this aren't shown, in screen heights, negative is closer than that place.
 * A function gets the camera pitch in degrees. Default is maxCenterDistance of the layer.
 */
export interface IMVTLabelRule {
    id?: string;
    layer: string;
    minZoom?: number;
    maxZoom?: number;
    filter?: MVTValueCallback<boolean>;
    text?: string | MVTValueCallback<string | null | undefined>;
    priority?: number | MVTValueCallback<number>;
    label?: IMVTLabelStyle | MVTValueCallback<IMVTLabelStyle>;
    placement?: "point" | "line";
    spacing?: number;
    maxAngle?: number;
    maxCenterDistance?: number | ((pitch: number) => number);
}

/**
 * Glyph of a font atlas, the part of the engine FontTextureAtlasNode the labels read.
 */
export interface IGlyph {
    /** Atlas texture coordinates of the glyph quad, 12 numbers. */
    texCoords: number[];
    metrics: {
        /** Quad size, em. */
        nWidth: number;
        nHeight: number;
        /** Pen advance, em. */
        nAdvance: number;
        /** Quad left from the pen, em. */
        nXOffset: number;
        /** Quad top above the baseline, em. */
        nYOffset: number;
    };
}

/**
 * Glyphs by code point, e.g. a font atlas of the renderer.
 */
export interface IGlyphSource {
    get(code: number): IGlyph | undefined;
}
