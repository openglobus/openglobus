import { utils } from "@openglobus/og";
import type { MVTProperties } from "../tile/VectorTile";
import { getAnchorOrigin, getTextBox } from "./shaping";
import type { IShapedText } from "./shaping";
import { getItalicSkew, getStyleAnchors, getWeightBias, isZoomDependent } from "./styleValue";
import type { IMVTLabelStyle, MVTAnchor, MVTColor, MVTZoomValue } from "./types";

export const DEFAULT_SIZE = 14;

const DEFAULT_COLOR = "#ffffff";
const DEFAULT_HALO_COLOR = "rgba(0,0,0,0.75)";
const DEFAULT_HALO_WIDTH = 1.25;
const DEFAULT_HALO_BLUR = 0.5;
const DEFAULT_DOT_RADIUS = 3;
const DEFAULT_DOT_RING_WIDTH = 1.25;

/** Color as bytes: red, green, blue, alpha. */
export type ColorBytes = [number, number, number, number];

export interface IResolvedDot {
    radius: number;
    color: ColorBytes;
    ringColor: ColorBytes;
    ringWidth: number;
    maxZoom: number;
}

/**
 * Label style with the defaults applied and the values parsed.
 */
export interface IResolvedStyle {
    face: string;
    size: MVTZoomValue | undefined;
    opacity: MVTZoomValue | undefined;
    /** Size or opacity changes with the zoom. */
    isDynamic: boolean;
    color: ColorBytes;
    haloColor: ColorBytes;
    haloWidth: number;
    haloBlur: number;
    /** Stroke growth, em. */
    weight: number;
    skew: number;
    textTransform: IMVTLabelStyle["textTransform"];
    letterSpacing: number;
    lineHeight: number;
    maxWidth: number;
    justify: IMVTLabelStyle["justify"];
    anchors: MVTAnchor[];
    radialOffset: number;
    offsetX: number;
    offsetY: number;
    /** Collision padding, pixels, -1 for the layer one. */
    padding: number;
    dot: IResolvedDot | null;
    allowOverlap: boolean;
}

/**
 * Label of a tile feature.
 */
export interface IMVTLabel {
    /** Rule index and id. */
    rule: number;
    ruleId: string;
    properties: MVTProperties;
    /** Feature text with the text transform, and the drawn one with the glyphs missing in the font replaced. */
    sourceText: string;
    text: string;
    priority: number;
    /** Tile zoom, labels from lower zooms win on equal priority. */
    zoom: number;
    /** Feature order in its source layer. */
    order: number;
    /** Style zoom range of the rule the label is shown in. */
    minZoom: number;
    maxZoom: number;
    /** Tile-relative position, [0, 1) */
    u: number;
    v: number;
    /** Web Mercator position, meters. */
    mx: number;
    my: number;
    /** World position, on the terrain when the layer is clamped. */
    x: number;
    y: number;
    z: number;
    style: IResolvedStyle;
    /** Font size in pixels and opacity at the current style zoom. */
    size: number;
    opacity: number;
    /** Laid out text, null until the font is loaded. */
    shaped: IShapedText | null;
    fontIndex: number;
    /** Stroke growth in distance field units of the font atlas. */
    weightBias: number;
    /** Node and its terrain state the label was last clamped to. */
    clampNodeId: number;
    clampTerrainReady: boolean;
    /** Object the renderer picking returns for the label, made when the label is first drawn. */
    picking: IMVTLabelPicking | null;
}

/**
 * Picking object of a label, the pickingObject of the layer mouse events.
 */
export interface IMVTLabelPicking {
    properties: MVTProperties;
    text: string;
    ruleId: string;
    lon: number;
    lat: number;
    [key: string]: any;
}

/**
 * Drawn label: a feature label with its fade. A feature has labels in several tiles (zooms),
 * the state stays while the label it draws changes, so the label doesn't blink.
 */
export interface ILabelState {
    key: string;
    label: IMVTLabel;
    /** Fade: opacity goes from `from` at time t0 to target, 0 or 1. */
    t0: number;
    from: number;
    target: number;
    /** Current fade opacity. */
    fade: number;
    anchor: MVTAnchor;
    /** The dot is drawn. */
    dot: boolean;
    /** Last placement pass the label was placed in. */
    pass: number;
}

function toByte(v: number): number {
    return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Parses the color to bytes.
 * @param {MVTColor | undefined} color - Color.
 * @param {string} def - Color used when the color isn't set.
 * @returns {ColorBytes} -
 */
export function parseColor(color: MVTColor | undefined, def: string): ColorBytes {
    const c = color ?? def;

    if (typeof c === "string") {
        const v = utils.htmlColorToRgba(c);
        return [toByte(v.x), toByte(v.y), toByte(v.z), toByte(v.w)];
    }

    return [toByte(c[0]), toByte(c[1]), toByte(c[2]), toByte(c[3] ?? 1)];
}

/**
 * Applies the defaults to the style and parses its values.
 * @param {IMVTLabelStyle} style - Label style.
 * @param {string} defaultFace - Font face of the layer.
 * @returns {IResolvedStyle} -
 */
export function resolveStyle(style: IMVTLabelStyle, defaultFace: string): IResolvedStyle {
    let dot: IResolvedDot | null = null;

    if (style.dot) {
        const d = style.dot === true ? {} : style.dot;
        dot = {
            radius: d.radius ?? DEFAULT_DOT_RADIUS,
            color: parseColor(d.color, DEFAULT_COLOR),
            ringColor: parseColor(d.ringColor, "rgba(0,0,0,0.8)"),
            ringWidth: d.ringWidth ?? DEFAULT_DOT_RING_WIDTH,
            maxZoom: d.maxZoom ?? Infinity
        };
    }

    const offset = style.offset as any;

    return {
        face: style.face || defaultFace,
        size: style.size,
        opacity: style.opacity,
        isDynamic: isZoomDependent(style.size) || isZoomDependent(style.opacity),
        color: parseColor(style.color, DEFAULT_COLOR),
        haloColor: parseColor(style.haloColor ?? style.outlineColor, DEFAULT_HALO_COLOR),
        haloWidth: style.haloWidth ?? style.outline ?? DEFAULT_HALO_WIDTH,
        haloBlur: style.haloBlur ?? DEFAULT_HALO_BLUR,
        weight: getWeightBias(style.weight),
        skew: getItalicSkew(style.italic),
        textTransform: style.textTransform,
        letterSpacing: style.letterSpacing || 0,
        lineHeight: style.lineHeight ?? 1.2,
        maxWidth: style.maxWidth ?? 10,
        justify: style.justify,
        anchors: getStyleAnchors(style),
        radialOffset: style.radialOffset || 0,
        // The engine labels take the offset as an array or a Vec2
        offsetX: (offset && (offset.x ?? offset[0])) || 0,
        offsetY: (offset && (offset.y ?? offset[1])) || 0,
        padding: style.padding ?? -1,
        dot,
        allowOverlap: !!style.allowOverlap
    };
}

/**
 * Where the label text sits for an anchor.
 */
export interface ILabelLayout {
    /** Shaped text origin from the label point, em. */
    originX: number;
    originY: number;
    /** Screen offset of the text, pixels, y is up. */
    offsetX: number;
    offsetY: number;
}

const _origin = [0, 0];

/**
 * Returns the text position of the label for the anchor. With a dot the text of a side anchor
 * starts behind the dot edge.
 * @param {IMVTLabel} label - Label, shaped.
 * @param {MVTAnchor} anchor - Text anchor.
 * @param {boolean} dot - The dot is drawn.
 * @param {ILabelLayout} out - Result.
 * @returns {ILabelLayout} -
 */
export function getLabelLayout(label: IMVTLabel, anchor: MVTAnchor, dot: boolean, out: ILabelLayout): ILabelLayout {
    const style = label.style;

    getAnchorOrigin(label.shaped!, anchor, style.radialOffset, _origin);

    out.originX = _origin[0];
    out.originY = _origin[1];
    out.offsetX = style.offsetX;
    out.offsetY = style.offsetY;

    if (dot && style.dot) {
        const r = style.dot.radius + style.dot.ringWidth;
        if (anchor === "left") {
            out.offsetX += r;
        } else if (anchor === "right") {
            out.offsetX -= r;
        } else if (anchor === "top") {
            out.offsetY -= r;
        } else if (anchor === "bottom") {
            out.offsetY += r;
        }
    }

    return out;
}

const _box = [0, 0, 0, 0];

/**
 * Returns the label text box around its point in pixels, y is up.
 * @param {IMVTLabel} label - Label, shaped.
 * @param {ILabelLayout} layout - Text position.
 * @param {number[]} [out] - Result [minX, minY, maxX, maxY].
 * @returns {number[]} -
 */
export function getLabelTextBox(label: IMVTLabel, layout: ILabelLayout, out: number[] = [0, 0, 0, 0]): number[] {
    getTextBox(label.shaped!, layout.originX, layout.originY, _box);
    const size = label.size;
    out[0] = _box[0] * size + layout.offsetX;
    out[1] = _box[1] * size + layout.offsetY;
    out[2] = _box[2] * size + layout.offsetX;
    out[3] = _box[3] * size + layout.offsetY;
    return out;
}
