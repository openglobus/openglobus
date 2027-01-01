import { EPSG3857, LonLat, Material, utils, Vec3, Vector } from "@openglobus/og";
import type {
    EntityCollection,
    FetchCache,
    IResponse,
    IVectorParams,
    Planet,
    PlanetCamera,
    QuadTreeNode as Node,
    Segment
} from "@openglobus/og";
import { MVTLineRenderer } from "./drape/MVTLineRenderer";
import type { ILineDraw } from "./drape/MVTLineRenderer";
import { MVTPageRenderer } from "./drape/MVTPageRenderer";
import { releaseTileBuffers } from "./drape/tileBuffers";
import type { ITileDrape } from "./drape/tileBuffers";
import { buildRuleDraws, isDrapeRuleTile } from "./drape/ruleDraws";
import type { IMVTFillRule, IMVTLineRule } from "./drape/types";
import { DEFAULT_FONT, ensureFont, EXTENSION_FONTS, getDefaultFontsSrc, isEngineFont } from "./labels/fonts";
import type { IFontInfo } from "./labels/fonts";
import { DEFAULT_SIZE, resolveStyle } from "./labels/label";
import type { ILabelLine, IMVTLabel, IMVTLabelPicking, IResolvedStyle } from "./labels/label";
import { getLineGlyphs, isPathReversed, LINE_FITS, placeGlyphsOnPath } from "./labels/lineLayout";
import { MVTLabelRenderer } from "./labels/MVTLabelRenderer";
import { LabelPlacement } from "./labels/placement";
import { OCCLUSION_HIDDEN, OCCLUSION_UNKNOWN, TerrainOcclusion } from "./labels/TerrainOcclusion";
import type { IPlacementView } from "./labels/placement";
import { fitTextToAtlas, shapeText } from "./labels/shaping";
import { transformText } from "./labels/styleValue";
import { getHorizonDip, getHorizonMargin } from "./labels/horizon";
import { resolutionAtDistance, resolutionFromZoom, zoomFromResolution } from "./labels/styleZoom";
import type { IMVTLabelRule, IMVTLabelStyle } from "./labels/types";
import { decodeMVTFeatures, getMVTClassProperties, getMVTDecodedProperties } from "./tile/decodeMVTFeatures";
import type { IMVTDecodedTile, IMVTDecodeRequest } from "./tile/decodeMVTFeatures";
import { inverseLat, inverseLon, POLE, POLE2 } from "./tile/mercator";
import { getMVTWorker } from "./tile/MVTWorker";
import type { IMVTDecodedPathLayer } from "./tile/paths";
import type { MVTProperties } from "./tile/VectorTile";

export interface IMVTLayerParams extends IVectorParams {
    /** Tile url template with {z}, {x}, {y} and optional {s}. */
    url?: string;
    /** TileJSON url, used when url isn't set. Its tiles, minzoom, maxzoom and attribution are read. */
    tileJson?: string;
    subdomains?: string[];
    labels?: IMVTLabelRule[];
    /**
     * Rules that draw line features on the terrain, in the drawing order. Lines are drawn as lines: with their
     * width in screen pixels at the current zoom, sharp at any zoom.
     */
    lines?: IMVTLineRule[];
    /**
     * Rules that draw polygon features on the terrain, under the lines, in the drawing order.
     * Polygons are drawn into textures of the terrain tiles, as a part of the terrain picture.
     */
    fills?: IMVTFillRule[];
    /** Size of the texture the polygons of a terrain tile are drawn into, pixels. Default is 256. */
    pageSize?: number;
    /** Terrain tiles that keep a texture of the layer, the ones not drawn for the longest time lose it. Default is 600. */
    maxPages?: number;
    /** Main thread time per frame for drawing the textures of terrain tiles, milliseconds. Default is 4. */
    pageBudget?: number;
    /** Hides labels overlapping higher priority ones. Default is true. */
    declutter?: boolean;
    /** Extra space around each label in declutter, pixels. Default is 2. */
    declutterPadding?: number;
    /** Label box scale in declutter, below 1 labels may overlap partly, above 1 they keep more space. Default is 1. */
    declutterStrength?: number;
    /** Size multiplier of the tile labels. Default is 1. */
    labelScale?: number;
    /** Minimal time between declutter passes while the camera moves, milliseconds. Default is 100. */
    declutterInterval?: number;
    /** Time a label fades in or out, milliseconds. Default is 300. */
    fadeDuration?: number;
    /**
     * With a tilted camera the labels farther from the place it looks at than this are hidden, so there are none
     * near the horizon, and the lines fade out around the same distance. In screen heights: the ground the screen
     * covers at its center. Default is 2, as the "distance-from-center" filters of Mapbox styles.
     * Infinity shows all the labels and keeps the lines whole.
     */
    maxCenterDistance?: number;
    /**
     * Hides the labels behind the terrain: a town behind a mountain has no name on the mountain. A label is hidden
     * whole, by the place its point is at, and fades as the other hidden labels do. Labels are tested
     * when they are put on the terrain, see clampToGround. Default is true.
     */
    terrainOcclusion?: boolean;
    /**
     * Font face of the labels without a face of their own. Default is "Arial-Regular-LGC" (ARIAL_FONT),
     * a font of the extension with Latin, Greek and Cyrillic letters. "GoogleSans-Regular-LGC" (GOOGLE_SANS_FONT)
     * is the other one. "arial" is the label font of the engine, with few accented Latin letters.
     */
    font?: string;
    /**
     * Directory url with the atlas files (face.json, face.png) of the fonts of the extension, and of the layer font
     * when it is a font of the app. Default is the fonts directory next to the extension module, for the fonts
     * of the extension. The engine font, and the faces of the rules that aren't fonts of the extension, are loaded
     * by the engine from the fontsSrc of the globe. With null all fonts are.
     */
    fontsSrc?: string | null;
    /**
     * Screen width a vector tile is drawn up to, pixels, wider tiles are replaced with deeper ones.
     * Default is 512, a tile is drawn at 256 to 512 px. Mapbox GL and MapLibre draw a tile at 512 to 1024 px,
     * that is lodSize 1024: tiles a zoom coarser, with less features to make labels of.
     */
    lodSize?: number;
    /** Decoded tiles kept in memory. Default is 256. */
    maxCachedTiles?: number;
    /** Main thread time per frame for building loaded tiles, milliseconds. At least one tile is built per frame. Default is 4. */
    tileBuildBudget?: number;
    /**
     * Tests the label pixels against the scene depth when the camera looks along the surface, so mountains
     * hide the labels behind them. A label is flat on the screen while the ground under it isn't, so the ground
     * in front of the label point cuts the text too: depthOffset pulls the labels to the camera against that.
     * Default is false: a label is never cut, the ones behind the terrain are hidden whole, see terrainOcclusion.
     */
    depthTest?: boolean;
    /**
     * Fetch RequestCache value
     * https://developer.mozilla.org/en-US/docs/Web/API/Request/cache
     * @default "default"
     */
    cache?: FetchCache;
}

/**
 * Layer counters, for debugging and demos.
 */
export interface IMVTLayerStats {
    /** Tiles in memory. */
    tiles: number;
    shownTiles: number;
    /** Zooms of the shown tiles. */
    zooms: number[];
    /** Tile requests in the loader. */
    requests: number;
    /** Labels of the shown tiles. */
    labels: number;
    /** Labels that are drawn, the fading ones too. */
    drawnLabels: number;
    /** Glyph and dot quads that are drawn. */
    quads: number;
    /** Draw calls of the lines in the last frame. */
    lineDraws: number;
    /** Terrain tiles with a texture of polygons. */
    pages: number;
    /** Terrain tiles waiting for their texture. */
    pendingPages: number;
    styleZoom: number;
}

const TILE_LOADING = 0;
const TILE_READY = 1;

const DEFAULT_MAX_NATIVE_ZOOM = 14;

// Vector tiles are made to be drawn from 512 px until they are twice as wide. The tiles a zoom deeper
// have more places, so there are names for the free space the collisions leave.
const DEFAULT_LOD_SIZE = 512;

// With the depth test the labels lie on the terrain, pulling them toward the camera keeps slopes from cutting them
const DEFAULT_DEPTH_OFFSET = -300;

// Lines fade out near the horizon of a tilted camera: they are gone at the first part of the angle the labels
// are hidden at, and are whole from the second one. Labels end in the middle of the fade.
const LINE_FADE_FROM = 0.25;
const LINE_FADE_TO = 1.6;

// The sines of a fade nothing is in: every line is whole
const NO_FADE_FROM = -3;
const NO_FADE_TO = -2;

// Camera heights to the ground the camera looks at, at most. It is the distance at the pitch of 85 degrees,
// the limit of Mapbox GL: a camera tilted more has the style zoom of that view.
const MAX_VIEW_DISTANCE = 1 / Math.cos((85 * Math.PI) / 180);

// A label at the camera height or over it is seen at the horizon or above it, while it may be on a slope nearby.
// Labels are taken as being at least this part of the camera altitude under the camera, so such a label
// is hidden as one near the horizon only far away.
const HORIZON_MIN_DROP = 0.5;

// Labels along a line (street names): distance between the labels of a line, pixels, and how much
// the line may turn within a letter under a label, degrees. As symbol-spacing and the text-max-angle
// of the road labels of Mapbox styles.
const DEFAULT_LINE_SPACING = 250;
const DEFAULT_LINE_MAX_ANGLE = 30;

// Labels of a line come in levels: the middle of the line, then its quarters, its eighths and so on.
// A level comes when its labels are a spacing apart on the screen, the labels before it stay where they are.
const MAX_LINE_LEVELS = 12;

// A line shorter than this has no labels, meters
const MIN_LINE_LENGTH = 5;

// A label that isn't on the terrain yet is looked for this far out of the screen, pixels
const LAZY_CLAMP_MARGIN = 512;

// A rule that makes more labels than this of a tile has them put on the terrain one by one, when a label
// is about to be shown: house numbers are thousands in a tile, and a few of them are on the screen
const LAZY_CLAMP_LABELS = 200;

// The depth of the terrain is read for this long after the view or the terrain has changed, milliseconds:
// the terrain that has come is drawn in full a bit later, and the labels are put on it
const DEPTH_SETTLE_TIME = 500;

// A label waits this long before it fades in, milliseconds, when it isn't sure that the terrain doesn't hide it.
// One that has come to the screen since the depth of the terrain was drawn: the next depth tells, and a label
// behind the terrain isn't shown at all. And one that was behind the terrain: seen for a moment between two peaks
// while the camera moves, it would blink.
const OCCLUSION_DELAY = 250;

// Zooms a tile may be farther than the screen center before a coarser tile is taken for it
const FAR_ZOOM_TOLERANCE = 0.5;

// A terrain tile of the zoom z is drawn while it is about 128 to 256 px on the screen. A map of 512 px tiles
// shows such a tile at the zooms z - 2 to z - 1, the fill rules of its texture are evaluated in the middle.
const PAGE_STYLE_ZOOM_SHIFT = -1.5;

// The vector tile a terrain tile is drawn of is a zoom coarser: it is 256 to 512 px on the screen then,
// as the tiles the labels are made of
const PAGE_DATA_ZOOM_SHIFT = -1;

// A terrain tile without its own texture shows the texture of an ancestor, magnified with its lines.
// Farther ancestors aren't used, the lines would be too thick.
const MAX_BORROW_LEVELS = 2;

// Textures drawn in a frame at most, the time budget doesn't see the work of the GPU
const MAX_FRAME_PAGES = 24;

// Frames the GL buffers of a tile are kept after its last draw
const TILE_BUFFERS_FRAMES = 120;

/**
 * Material of a terrain tile: the texture with the polygons of the layer, its page.
 */
class MVTMaterial extends Material {
    /** Last frame the terrain tile was drawn with the material. */
    public usedFrame: number = 0;

    /** The material is in the queue of the pages to draw. */
    public queued: boolean = false;

    /** Size of its own texture, pixels. */
    public pageSize: number = 0;
}

interface IMVTTile {
    key: string;
    z: number;
    x: number;
    y: number;
    state: number;
    labels: IMVTLabel[];
    /** Lines the labels of the line rules go along. Their labels are in labels, made as the camera gets closer. */
    lines: ITileLine[];
    /** Style zoom the labels of the lines are made up to. */
    anchorZoom: number;
    /** Decoded features, kept so the labels and the draws are made again when the rules change. */
    decoded: IMVTDecodedTile | null;
    /**
     * Source layers the tile was decoded for, with the kind of their features:
     * "point:place", "line:boundary", "path:transportation_name".
     */
    decodedLayers: string[];
    /** What the line and fill rules draw of the tile, made when a terrain tile first needs it. */
    drape: ITileDrape | null;
    /** Last frame the tile was needed for a rendered node. */
    wantedFrame: number;
    /** Last frame the tile was drawn. */
    shownFrame: number;
    /** Rendered nodes the tile is drawn for in the current frame. */
    nodes: Node[];
    hasShownDescendants: boolean;
    clampSignature: number;
    /** Changes with the terrain under the tile: the labels put on the terrain one by one are put again then. */
    clampStamp: number;
    /** The ground of the tile is about this high over the ellipsoid, meters. */
    groundHeight: number;
    /** Rendered nodes of the tile by their tile index, and their zooms, for putting a label on the terrain. */
    clampIndex: Map<string, Node>;
    clampZooms: number[];
}

/**
 * Line feature the labels of a rule go along, a street, with what its labels share.
 */
interface ITileLine {
    line: ILabelLine;
    rule: number;
    ruleId: string;
    properties: MVTProperties;
    sourceText: string;
    priority: number;
    style: IResolvedStyle;
    minZoom: number;
    maxZoom: number;
    /** Order of the line in the tile, its labels go after it in the order of their levels. */
    order: number;
    /** Levels of labels made. */
    levels: number;
}

function tileKey(z: number, x: number, y: number): string {
    return `${z}/${x}/${y}`;
}

function labelPriority(a: IMVTLabel, b: IMVTLabel): number {
    return b.priority - a.priority || a.zoom - b.zoom || a.order - b.order;
}

// Source layers of a decode request with the kind of their features
function getDecodedLayers(request: IMVTDecodeRequest): string[] {
    return request.pointLayers
        .map((l) => "point:" + l)
        .concat(
            (request.lineLayers || []).map((l) => "line:" + l),
            (request.fillLayers || []).map((l) => "fill:" + l),
            (request.pathLayers || []).map((l) => "path:" + l)
        );
}

function getRuleId(rule: IMVTLabelRule, index: number): string {
    return rule.id ?? String(index);
}

// A rule is applied to the tiles around its style zoom range: the drawn tile zoom
// is about the style zoom near the camera and lower far from it. The deepest tiles there are
// are drawn on every zoom over theirs, so they have the rules of those zooms too: house numbers.
function isRuleTile(rule: IMVTLabelRule, z: number, maxNativeZoom: number): boolean {
    return z >= Math.min(Math.floor(rule.minZoom ?? 0) - 1, maxNativeZoom) && z <= Math.ceil(rule.maxZoom ?? Infinity);
}

const _lonLat = new LonLat();
const _merc = new LonLat();
const _xyz = new Vec3();
const _res = new Vec3();

/**
 * Mapbox Vector Tiles (MVT) layer. Loads Web Mercator vector tiles for the rendered
 * planet tiles and draws labels made from their point features: wrapped text with a halo,
 * sized by the zoom, with an optional dot at the point. Labels overlapping higher priority
 * ones are hidden, they fade in and out.
 * @class
 * @extends {Vector}
 * @param {string} [name] - Layer name.
 * @param {IMVTLayerParams} [options] - Vector layer options, and:
 * @param {string} [options.url] - Tile url template, e.g. "https://example.com/{z}/{x}/{y}.pbf".
 * @param {string} [options.tileJson] - TileJSON url, used when options.url isn't set.
 * @param {Array.<string>} [options.subdomains=['a','b','c']] - Subdomains for the {s} url template key.
 * @param {number} [options.minNativeZoom=0] - Minimal available tile zoom.
 * @param {number} [options.maxNativeZoom=14] - Maximal available tile zoom, deeper planet tiles use it.
 * @param {Array.<IMVTLabelRule>} [options.labels] - Label rules.
 * @param {Array.<IMVTLineRule>} [options.lines] - Rules that draw line features on the terrain, with their width
 * in screen pixels at the current zoom.
 * @param {Array.<IMVTFillRule>} [options.fills] - Rules that draw polygon features on the terrain, under the lines.
 * @param {number} [options.pageSize=256] - Size of the texture the polygons of a terrain tile are drawn into.
 * @param {number} [options.maxPages=600] - Terrain tiles that keep a texture of the layer.
 * @param {number} [options.pageBudget=4] - Main thread time per frame for drawing these textures, milliseconds.
 * @param {boolean} [options.declutter=true] - Hides labels overlapping higher priority ones.
 * @param {number} [options.declutterPadding=2] - Extra space around each label in declutter, pixels.
 * @param {number} [options.declutterStrength=1] - Label box scale in declutter, below 1 labels may overlap partly,
 * above 1 they keep more space, 0 keeps all labels.
 * @param {number} [options.labelScale=1] - Size multiplier of the tile labels.
 * @param {number} [options.declutterInterval=100] - Minimal time between declutter passes, milliseconds.
 * @param {number} [options.fadeDuration=300] - Time a label fades in or out, milliseconds.
 * @param {number} [options.maxCenterDistance=2] - With a tilted camera the labels farther from the place it looks at
 * than this are hidden, so there are none near the horizon, and the lines fade out there. In screen heights,
 * Infinity shows all the labels and keeps the lines whole.
 * @param {boolean} [options.terrainOcclusion=true] - Hides the labels behind the terrain, as a town behind
 * a mountain.
 * @param {string} [options.font="Arial-Regular-LGC"] - Font face of the labels without a face of their own,
 * "GoogleSans-Regular-LGC" is the other font of the extension.
 * @param {string | null} [options.fontsSrc] - Directory url with the atlas files of the fonts of the extension,
 * and of the layer font when it is a font of the app.
 * @param {number} [options.maxCachedTiles=256] - Decoded tiles kept in memory.
 * @param {number} [options.lodSize=512] - Screen width a vector tile is drawn up to, pixels, wider tiles are replaced
 * with deeper ones. 1024 draws a tile at 512 to 1024 px as Mapbox GL does, the default takes tiles a zoom deeper.
 * @param {boolean} [options.clampToGround=true] - Clamp labels to the terrain.
 * @param {boolean} [options.depthTest=false] - Tests the label pixels against the scene depth when the camera looks
 * along the surface. The ground in front of a label cuts its text then; without it the labels behind the terrain
 * are hidden whole, see options.terrainOcclusion.
 * @param {number} [options.depthOffset=-300] - Depth offset along the camera ray in meters, used with depthTest:
 * it keeps terrain slopes from cutting labels at short distances.
 * @param {number} [options.tileBuildBudget=4] - Main thread time per frame for building loaded tiles, milliseconds.
 *
 * @fires load
 * @fires loadend
 *
 * @example
 * new MVTLayer("places", {
 *     tileJson: "https://tiles.openfreemap.org/planet",
 *     labels: [{
 *         layer: "place",
 *         filter: (p) => p.class === "city",
 *         priority: (p) => -p.rank,
 *         label: { size: { stops: [[3, 11], [8, 18]] }, weight: "medium", maxWidth: 7 }
 *     }]
 * });
 */
export class MVTLayer extends Vector {
    /**
     * Tile url template.
     * @public
     * @type {string}
     */
    public url: string;

    protected _declutter: boolean;

    protected _declutterPadding: number;

    protected _declutterStrength: number;

    protected _labelScale: number;

    protected _maxCenterDistance: number;

    protected _terrainOcclusion: boolean;

    /** Depth of the terrain the labels behind it are found by. */
    protected _occlusion: TerrainOcclusion;

    /** The view has changed since the depth was asked for. */
    protected _depthStale: boolean;

    /** The depth is read again until this time, and once more after it: then it is done. */
    protected _depthUntil: number;

    protected _depthDone: boolean;

    /** When the depth was asked for the last time. */
    protected _depthTime: number;

    /** The depth the labels were placed by, see TerrainOcclusion.stamp. */
    protected _depthStamp: number;

    /** Drawn terrain nodes and whether each has its terrain: the terrain is drawn another way when it changes. */
    protected _terrainSignature: number;

    /**
     * The horizon of the camera in the frame. Where the labels near it are hidden from: the sine of the angle
     * under the horizontal plane of the camera (-1 hides nothing), the up direction at the camera, and the least
     * drop of a label under the camera, meters. And the sines of the angles the lines fade out between.
     * @protected
     */
    protected _horizon: {
        sin: number;
        x: number;
        y: number;
        z: number;
        minDrop: number;
        fadeFrom: number;
        fadeTo: number;
    };

    public declutterInterval: number;

    /**
     * Screen width a vector tile is drawn up to, pixels, wider tiles are replaced with deeper ones.
     * Changes apply in the next frame.
     * @public
     * @type {number}
     */
    public lodSize: number;

    public maxCachedTiles: number;

    public tileBuildBudget: number;

    /**
     * Font face of the labels without a face of their own.
     * @public
     * @type {string}
     */
    public readonly font: string;

    /**
     * Loaded tiles waiting to be built.
     * @protected
     */
    protected _pendingTiles: { tile: IMVTTile; decoded: IMVTDecodedTile | null }[];

    /**
     * Tiles being decoded in the worker.
     * @protected
     */
    protected _decodingCount: number;

    protected _tileJson: string;

    protected _tileJsonUrls: string[];

    protected _tileJsonLoading: boolean;

    protected _subdomains: string[];

    protected _requestCount: number;

    protected _cache: FetchCache;

    protected _labelRules: IMVTLabelRule[];

    protected _lineRules: IMVTLineRule[];

    protected _fillRules: IMVTFillRule[];

    /**
     * Size of the texture the polygons of a terrain tile are drawn into, pixels.
     * A change applies to the textures drawn after it.
     * @public
     * @type {number}
     */
    public pageSize: number;

    public maxPages: number;

    public pageBudget: number;

    protected _pageRenderer: MVTPageRenderer;

    protected _lineRenderer: MVTLineRenderer;

    /** Vector tiles on the terrain tiles their lines are drawn on in the frame. The objects are used again. */
    protected _lineDraws: ILineDraw[];

    /** Materials waiting for their texture. */
    protected _pageQueue: MVTMaterial[];

    /** Materials with their own texture. */
    protected _pages: Set<MVTMaterial>;

    /** The user picking flag: the engine one is kept off, it is of the terrain textures. */
    protected _labelPicking: boolean;

    protected _tiles: Map<string, IMVTTile>;

    protected _shownTiles: IMVTTile[];

    protected _frame: number;

    protected _visibilityDirty: boolean;

    /**
     * Labels of the shown tiles not covered by shown descendants, in priority order.
     * @protected
     */
    protected _candidates: IMVTLabel[];

    protected _candidatesDirty: boolean;

    protected _viewChanged: boolean;

    protected _lastVisibilityTime: number;

    protected _labelRenderer: MVTLabelRenderer;

    protected _placement: LabelPlacement;

    protected _placementView: IPlacementView;

    protected _styleZoom: number;

    /** Distance from the camera to the ground the style zoom is measured at. */
    protected _viewDistance: number;

    /** The fontsSrc option, undefined when it isn't given. */
    protected _fontsSrc: string | null | undefined;

    /** The fonts directory next to the extension module, null when the module has none. */
    protected _extensionFontsSrc: string | null;

    /** Loaded fonts by face, null while a font is loading. */
    protected _fonts: Record<string, IFontInfo | null>;

    protected _styles: WeakMap<IMVTLabelStyle, IResolvedStyle>;

    protected _defaultStyle: IMVTLabelStyle;

    /** Own horizon limits of the label rules that have maxCenterDistance, by the rule index; empty without them. */
    protected _ruleHorizonSin: number[];

    /** Glyphs of the labels along lines are to be put on their lines again: the view has changed. */
    protected _lineLayoutDirty: boolean;

    /** A label was moved to the terrain on its own since the labels were given to the renderer. */
    protected _lazyMoved: boolean;

    /** Screen points of a line under a label: x, y of each, y is up. */
    protected _linePath: Float64Array;

    /** Glyphs of a label along its line, the result of _layoutLine. */
    protected _lineGlyphs: Float32Array;

    protected _hasMaxNativeZoom: boolean;

    protected _hasMinNativeZoom: boolean;

    // The events tell handlers apart by the function, so every layer has its own
    protected _onViewChange: () => void;

    constructor(name?: string | null, options: IMVTLayerParams = {}) {
        super(name, {
            ...options,
            clampToGround: options.clampToGround ?? true,
            depthOffset: options.depthOffset ?? DEFAULT_DEPTH_OFFSET,
            // Nothing borrows the textures of the first zooms
            preLoadZoomLevels: options.preLoadZoomLevels ?? []
        });

        // The terrain picking pass takes the engine flag for the texture of the layer. It has no features to pick,
        // so the flag is off and the texture doesn't hide what is under it. Labels have a flag of their own.
        this._labelPicking = options.pickingEnabled ?? true;
        this._pickingEnabled = false;

        this.url = options.url || "";
        this._tileJson = options.tileJson || "";
        this._tileJsonUrls = [];
        this._tileJsonLoading = false;
        this._subdomains = options.subdomains || ["a", "b", "c"];
        this._requestCount = 0;
        this._cache = options.cache || "default";

        this._hasMinNativeZoom = options.minNativeZoom !== undefined;
        this._hasMaxNativeZoom = options.maxNativeZoom !== undefined;
        this.maxNativeZoom = options.maxNativeZoom ?? DEFAULT_MAX_NATIVE_ZOOM;

        this._labelRules = options.labels || [];
        this._lineRules = options.lines || [];
        this._fillRules = options.fills || [];

        this.pageSize = options.pageSize ?? 256;
        this.maxPages = options.maxPages ?? 600;
        this.pageBudget = options.pageBudget ?? 4;
        this._pageQueue = [];
        this._pages = new Set();
        this._pageRenderer = new MVTPageRenderer();
        this._pageRenderer.setRules(this._fillRules);
        this._lineRenderer = new MVTLineRenderer();
        this._lineRenderer.setRules(this._lineRules);
        this._lineDraws = [];

        this._declutter = options.declutter ?? true;
        this._declutterPadding = options.declutterPadding ?? 2;
        this._declutterStrength = options.declutterStrength ?? 1;
        this._labelScale = options.labelScale ?? 1;
        this._maxCenterDistance = options.maxCenterDistance ?? 2;
        this._horizon = { sin: -1, x: 0, y: 0, z: 1, minDrop: 0, fadeFrom: NO_FADE_FROM, fadeTo: NO_FADE_TO };
        this.declutterInterval = options.declutterInterval ?? 100;
        this.lodSize = options.lodSize ?? DEFAULT_LOD_SIZE;
        this.maxCachedTiles = options.maxCachedTiles ?? 256;
        this.tileBuildBudget = options.tileBuildBudget ?? 4;
        this._pendingTiles = [];
        this._decodingCount = 0;

        this.font = options.font || DEFAULT_FONT;
        this._fontsSrc = options.fontsSrc;
        this._extensionFontsSrc = getDefaultFontsSrc(import.meta.url);
        this._fonts = {};
        this._styles = new WeakMap();
        this._defaultStyle = {};

        this._tiles = new Map();
        this._shownTiles = [];
        this._frame = 0;
        this._visibilityDirty = false;
        this._candidates = [];
        this._candidatesDirty = false;
        this._viewChanged = false;
        this._lastVisibilityTime = 0;
        this._terrainOcclusion = options.terrainOcclusion ?? true;
        this._occlusion = new TerrainOcclusion();
        this._depthStale = true;
        this._depthUntil = 0;
        this._depthDone = false;
        this._depthTime = 0;
        this._depthStamp = 0;
        this._terrainSignature = -1;
        this._styleZoom = 0;
        this._viewDistance = 1;
        this._ruleHorizonSin = [];
        this._lineLayoutDirty = false;
        this._lazyMoved = false;
        this._linePath = new Float64Array(256);
        this._lineGlyphs = new Float32Array(192);

        this._labelRenderer = new MVTLabelRenderer();
        this._labelRenderer.depthTest = options.depthTest ?? false;

        this._placement = new LabelPlacement(options.fadeDuration ?? 300);

        this._placementView = {
            zoom: 0,
            width: 0,
            height: 0,
            declutter: true,
            padding: 0,
            strength: 1,
            scale: 1,
            project: (label, out) => this._projectLabel(label, out),
            shape: (label) => this._shapeLabel(label),
            layoutLine: (label, flipped) => this._layoutLine(label, flipped),
            lineFlip: false
        };

        this._onViewChange = () => {
            this._viewChanged = true;
            this._depthStale = true;
            this._lineLayoutDirty = true;
        };
    }

    public override get instanceName(): string {
        return "MVTLayer";
    }

    /**
     * Labels take mouse events. Lines and polygons on the terrain don't.
     * @public
     * @type {boolean}
     */
    public override get pickingEnabled(): boolean {
        return this._labelPicking;
    }

    public override set pickingEnabled(picking: boolean) {
        // Entities added to the layer as to a vector layer
        super.pickingEnabled = picking;
        this._labelPicking = picking;
        this._pickingEnabled = false;
    }

    /**
     * Hides labels overlapping higher priority ones.
     * @public
     * @type {boolean}
     */
    public get declutter(): boolean {
        return this._declutter;
    }

    public set declutter(declutter: boolean) {
        this._declutter = declutter;
        this.updateLabelVisibility();
    }

    /**
     * Extra space around each label in declutter, pixels.
     * @public
     * @type {number}
     */
    public get declutterPadding(): number {
        return this._declutterPadding;
    }

    public set declutterPadding(padding: number) {
        this._declutterPadding = padding;
        this.updateLabelVisibility();
    }

    /**
     * Label box scale in declutter, below 1 labels may overlap partly, above 1 they keep more space,
     * 0 keeps all labels.
     * @public
     * @type {number}
     */
    public get declutterStrength(): number {
        return this._declutterStrength;
    }

    public set declutterStrength(strength: number) {
        this._declutterStrength = strength;
        this.updateLabelVisibility();
    }

    /**
     * Size multiplier of the tile labels.
     * @public
     * @type {number}
     */
    public get labelScale(): number {
        return this._labelScale;
    }

    public set labelScale(scale: number) {
        this._labelScale = scale;
        this.updateLabelVisibility();
    }

    /**
     * With a tilted camera the labels farther from the place it looks at than this are hidden,
     * and the lines fade out there, screen heights. Infinity shows all the labels and keeps the lines whole.
     * @public
     * @type {number}
     */
    public get maxCenterDistance(): number {
        return this._maxCenterDistance;
    }

    public set maxCenterDistance(distance: number) {
        this._maxCenterDistance = distance;
        this.updateLabelVisibility();
    }

    /**
     * Hides the labels behind the terrain.
     * @public
     * @type {boolean}
     */
    public get terrainOcclusion(): boolean {
        return this._terrainOcclusion;
    }

    public set terrainOcclusion(occlusion: boolean) {
        if (occlusion !== this._terrainOcclusion) {
            this._terrainOcclusion = occlusion;
            this._depthStale = true;
            this.updateLabelVisibility();
        }
    }

    /**
     * Time a label fades in or out, milliseconds.
     * @public
     * @type {number}
     */
    public get fadeDuration(): number {
        return this._placement.fadeDuration;
    }

    public set fadeDuration(duration: number) {
        this._placement.fadeDuration = duration;
    }

    /**
     * Tests the label pixels against the scene depth when the camera looks along the surface,
     * see the depthTest option.
     * @public
     * @type {boolean}
     */
    public get depthTest(): boolean {
        return this._labelRenderer.depthTest;
    }

    public set depthTest(depthTest: boolean) {
        this._labelRenderer.depthTest = depthTest;
        this._planet?.renderer?.requestRedraw();
    }

    public override get isIdle(): boolean {
        return (
            super.isIdle &&
            !this._pendingTiles.length &&
            !this._pageQueue.length &&
            this._decodingCount === 0 &&
            (!this._planet || this._planet._tileLoader.getRequestCounter(this) === 0)
        );
    }

    public override addTo(planet: Planet) {
        if (!this._planet) {
            super.addTo(planet);
            planet.camera.events.on("viewchange", this._onViewChange, this);
            if (!this.url && this._tileJson && !this._tileJsonUrls.length) {
                this._loadTileJson(this._tileJson);
            }
        }
    }

    public override remove(): this {
        const p = this._planet;
        if (p) {
            p.camera.events.off("viewchange", this._onViewChange);
            this.abortLoading();
        }
        // The planet adds its layers again when its renderer starts, the tiles are loaded then again
        const res = super.remove();
        this._labelRenderer.detach();
        this._lineRenderer.detach();
        this._pageRenderer.detach();
        this._occlusion.detach();
        return res;
    }

    /**
     * Removes loaded tiles and entities added to the layer.
     * @public
     */
    public override clear() {
        super.clear();
        // Vector constructor calls clear before the tile cache exists
        if (this._tiles) {
            this._clearTiles();
        }
    }

    public override abortLoading() {
        if (this._planet) {
            this._planet._tileLoader.abort(this);
        }
    }

    public override setVisibility(visibility: boolean) {
        if (visibility !== this._visibility) {
            super.setVisibility(visibility);
            if (!visibility) {
                this.abortLoading();
                this._flushPageQueue();
            }
        }
    }

    /**
     * Sets tile url template and reloads tiles.
     * @public
     * @param {string} url - Url template with {z}, {x}, {y} and optional {s}.
     */
    public setUrl(url: string) {
        this.url = url;
        this.abortLoading();
        this._clearTiles();
    }

    /**
     * Returns label rules.
     * @public
     * @returns {Array.<IMVTLabelRule>} -
     */
    public getLabelRules(): IMVTLabelRule[] {
        return this._labelRules;
    }

    /**
     * Sets label rules. The labels of the loaded tiles are made again, a tile is loaded again
     * only when the new rules read a source layer the old ones didn't.
     * @public
     * @param {Array.<IMVTLabelRule>} rules - Label rules.
     */
    public setLabelRules(rules: IMVTLabelRule[]) {
        this._labelRules = rules;
        this._styles = new WeakMap();
        this._applyRules(true, false, false);
    }

    /**
     * Returns the rules of the lines drawn on the terrain.
     * @public
     * @returns {Array.<IMVTLineRule>} -
     */
    public getLineRules(): IMVTLineRule[] {
        return this._lineRules;
    }

    /**
     * Sets the rules of the lines drawn on the terrain. The lines are made again of the loaded tiles,
     * a tile is loaded again only when the new rules read a source layer the old ones didn't.
     * @public
     * @param {Array.<IMVTLineRule>} rules - Line rules, in the drawing order.
     */
    public setLineRules(rules: IMVTLineRule[]) {
        this._lineRules = rules;
        this._applyRules(false, true, false);
    }

    /**
     * Returns the rules of the polygons drawn on the terrain.
     * @public
     * @returns {Array.<IMVTFillRule>} -
     */
    public getFillRules(): IMVTFillRule[] {
        return this._fillRules;
    }

    /**
     * Sets the rules of the polygons drawn on the terrain. The terrain textures are drawn again
     * with the loaded tiles.
     * @public
     * @param {Array.<IMVTFillRule>} rules - Fill rules, in the drawing order.
     */
    public setFillRules(rules: IMVTFillRule[]) {
        this._fillRules = rules;
        this._applyRules(false, false, true);
    }

    /**
     * Applies changed rules to the loaded tiles.
     * @protected
     * @param {boolean} labels - Label rules have changed.
     * @param {boolean} lines - Line rules have changed.
     * @param {boolean} fills - Fill rules have changed.
     */
    protected _applyRules(labels: boolean, lines: boolean, fills: boolean) {
        const reload: IMVTTile[] = [];

        if (lines) {
            this._lineRenderer.setRules(this._lineRules);
        }

        if (fills) {
            this._pageRenderer.setRules(this._fillRules);
        }

        this._tiles.forEach((tile) => {
            if (tile.state !== TILE_READY) {
                // Its decode request has the old rules
                reload.push(tile);
                return;
            }

            const layers = getDecodedLayers(this._createDecodeRequest(tile));

            if (layers.some((l) => tile.decodedLayers.indexOf(l) === -1)) {
                reload.push(tile);
                return;
            }

            if (labels) {
                this._disposeLabels(tile);

                if (tile.decoded) {
                    this._buildTileLabels(tile, tile.decoded);
                }
            }

            if (lines || fills) {
                // The draws are made again when the tile is drawn
                this._disposeDrape(tile);
            }
        });

        if (reload.length) {
            this.abortLoading();
            this._pendingTiles = this._pendingTiles.filter((p) => reload.indexOf(p.tile) === -1);
            for (let i = 0; i < reload.length; i++) {
                this._disposeTile(reload[i]);
            }
        }

        if (fills) {
            if (this.hasImageryTiles()) {
                this._invalidatePages();
            } else {
                // Without fill rules the layer has no terrain textures
                this._flushPageQueue();
                this._planet?._clearLayerMaterial(this);
            }
            this._planet?.updateVisibleLayers();
        }

        this.updateLabelVisibility();
    }

    /**
     * Requests label visibility update (declutter) in the next frame.
     * @public
     */
    public updateLabelVisibility() {
        this._visibilityDirty = true;
        this._candidatesDirty = true;
        this._planet?.renderer?.requestRedraw();
    }

    /**
     * Returns the zoom the label styles are evaluated at: the zoom of a 512 px Web Mercator map
     * with the ground resolution of the screen center. It is the zoom of Mapbox GL and MapLibre styles.
     * @public
     * @returns {number} -
     */
    public getStyleZoom(): number {
        return this._styleZoom;
    }

    /**
     * Returns the layer counters.
     * @public
     * @returns {IMVTLayerStats} -
     */
    public getStats(): IMVTLayerStats {
        const zooms: number[] = [];
        let labels = 0;

        for (let i = 0; i < this._shownTiles.length; i++) {
            const t = this._shownTiles[i];
            labels += t.labels.length;
            if (zooms.indexOf(t.z) === -1) {
                zooms.push(t.z);
            }
        }

        return {
            tiles: this._tiles.size,
            shownTiles: this._shownTiles.length,
            zooms: zooms.sort((a, b) => a - b),
            requests: this._planet ? this._planet._tileLoader.getRequestCounter(this) : 0,
            labels,
            drawnLabels: this._placement.states.length,
            quads: this._labelRenderer.buffers.count,
            lineDraws: this._lineRenderer.drawCalls,
            pages: this._pages.size,
            pendingPages: this._pageQueue.length,
            styleZoom: this._styleZoom
        };
    }

    public override collectVisibleCollections(outArr: EntityCollection[]) {
        // Entities added to the layer as to a vector layer
        if (this._entities.length) {
            super.collectVisibleCollections(outArr);
        }

        const p = this._planet!;
        const qts = p.quadTreeStrategy;
        const renderer = p.renderer;

        if (!renderer) {
            return;
        }

        const frame = ++this._frame;

        this._buildPendingTiles();

        // The terrain asks for its textures by its own zoom test, so they are drawn whatever the tests below say
        this._updatePages();

        // A hidden layer stays in the planet list while it fades out
        if (!this._visibility && !(this._fading && this._fadingOpacity > 0)) {
            return;
        }

        if (
            !(
                (this._fading && this._fadingOpacity > 0.0) ||
                (this.minZoom <= qts.maxCurrZoom && this.maxZoom >= qts.maxCurrZoom)
            ) ||
            !this._hasTileUrl()
        ) {
            return;
        }

        if (!this._labelRenderer.isAttached && renderer.isInitialized()) {
            this._labelRenderer.attach(p);
        }

        const shown = this._shownTiles;
        const prevShownCount = shown.length;
        let shownChanged = false;

        shown.length = 0;

        const nodes = qts._renderedNodes;
        const cam = p.camera;

        const prevZoom = this._styleZoom;
        const styleZoom = (this._styleZoom = this._getCameraStyleZoom(cam));

        this._updateHorizon(cam);

        // A tile of the zoom z is 512 px wide at the style zoom z, and is drawn until it is lodSize wide
        const zoomShift = 1 - Math.log2(Math.max(1, this.lodSize) / 512);
        const viewDistance = this._viewDistance;

        let terrainSignature = nodes.length;

        for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];

            terrainSignature += node.__id * 2 + (node.segment.terrainReady ? 1 : 0);

            if (node.segment._projection.id !== EPSG3857.id) {
                continue;
            }

            // The ground resolution falls with the distance, so tiles far from the camera are coarser.
            // Looking down the edges of the screen are a bit farther than its center, they keep the zoom.
            const distance = cam.eye.distance(node.segment.lodCenter);
            const localZoom =
                styleZoom - Math.max(0, Math.log2(Math.max(distance, 1) / viewDistance) - FAR_ZOOM_TOLERANCE);

            const zt = Math.max(this.minNativeZoom, Math.min(this.maxNativeZoom, Math.floor(localZoom + zoomShift)));

            // The tile of the node, or its ancestor at the zoom
            let n = node;
            while (n.segment.tileZoom > zt && n.parentNode) {
                n = n.parentNode;
            }

            const seg = n.segment;

            let z = seg.tileZoom;

            if (z < this.minNativeZoom || z > this.maxNativeZoom) {
                continue;
            }

            let x = seg.tileX,
                y = seg.tileY;

            const wanted = this._requestTile(z, x, y);

            // Nearest loaded tile, the wanted one or its ancestor
            let tile: IMVTTile | null = wanted.state === TILE_READY ? wanted : null;
            while (!tile && z > this.minNativeZoom) {
                z--;
                x >>= 1;
                y >>= 1;
                const t = this._tiles.get(tileKey(z, x, y));
                if (t && t.state === TILE_READY) {
                    tile = t;
                }
            }

            if (tile) {
                if (tile.shownFrame !== frame) {
                    if (tile.shownFrame !== frame - 1) {
                        shownChanged = true;
                    }
                    tile.shownFrame = frame;
                    tile.nodes.length = 0;
                    tile.hasShownDescendants = false;
                    shown.push(tile);
                }
                tile.nodes.push(node);
            }
        }

        if (shown.length !== prevShownCount) {
            shownChanged = true;
        }

        // An ancestor is drawn as a fallback while its descendant tiles load,
        // its labels inside the drawn descendants are hidden.
        for (let i = 0; i < shown.length; i++) {
            let { z, x, y } = shown[i];
            while (z > this.minNativeZoom) {
                z--;
                x >>= 1;
                y >>= 1;
                const t = this._tiles.get(tileKey(z, x, y));
                if (t && t.shownFrame === frame) {
                    t.hasShownDescendants = true;
                }
            }
        }

        let clamped = false;

        if (this.clampToGround || this.relativeToGround) {
            for (let i = 0; i < shown.length; i++) {
                if (this._clampTile(shown[i])) {
                    clamped = true;
                }
            }
        }

        // Labels of the lines for the zoom. A tile shown from far away has the ones for its own zoom
        for (let i = 0; i < shown.length; i++) {
            const tile = shown[i];
            if (tile.lines.length) {
                const anchorZoom =
                    tile.z >= this.maxNativeZoom
                        ? Math.ceil(styleZoom) + 1
                        : Math.min(Math.ceil(styleZoom), tile.z) + 1;
                if (anchorZoom > tile.anchorZoom) {
                    tile.anchorZoom = anchorZoom;
                    if (this._growLineLabels(tile, anchorZoom)) {
                        shownChanged = true;
                    }
                }
            }
        }

        if (shownChanged) {
            this._visibilityDirty = true;
            this._candidatesDirty = true;
        }

        this._updateLines(styleZoom);

        const placement = this._placement;
        const labelRenderer = this._labelRenderer;
        const now = performance.now();

        const occluded = this._isOcclusionOn();

        if (occluded) {
            this._updateOcclusion(now, terrainSignature);
        }

        // What is hidden depends on the view when labels hide each other, or the ones near the horizon
        // or behind the terrain are hidden. These passes are throttled, new labels stay hidden until the next one.
        const viewDependent = this._declutter || this._maxCenterDistance < Infinity || occluded;

        if (viewDependent ? this._visibilityDirty || this._viewChanged : this._visibilityDirty) {
            if (!viewDependent || now - this._lastVisibilityTime >= this.declutterInterval) {
                this._visibilityDirty = false;
                this._viewChanged = false;
                this._lastVisibilityTime = now;
                this._placeLabels(now);
            } else {
                renderer.requestRedraw();
            }
        }

        let dynamic = placement.advance(now);

        if (this._styleZoom !== prevZoom && placement.updateZoom(this._styleZoom, this._labelScale)) {
            dynamic = true;
        }

        const repack = placement.changed || clamped || this._lazyMoved;

        // Glyphs of the labels along lines follow their lines on the screen
        if (this._lineLayoutDirty || repack || dynamic) {
            this._lineLayoutDirty = false;
            if (this._layoutLineLabels()) {
                dynamic = true;
            }
        }

        if (repack) {
            placement.changed = false;
            this._lazyMoved = false;
            this._assignPicking();
            labelRenderer.setLabels(placement.states);
        } else if (dynamic) {
            labelRenderer.updateDynamic();
        }

        if (placement.isAnimating) {
            renderer.requestRedraw();
        }

        labelRenderer.opacity = this._fadingOpacity;
        labelRenderer.depthOffset = this.depthOffset;
        labelRenderer.pickingEnabled = this._labelPicking;
        labelRenderer.requestFrame();

        if (this._tiles.size > this.maxCachedTiles + 32) {
            this._evictTiles();
        }
    }

    /**
     * Returns the style zoom of the camera view: the ground resolution is taken where the camera looks,
     * on the terrain.
     * A camera tilted to the horizon looks at the ground far away, and past the planet at none: the distance
     * is limited, so the zoom doesn't fall and jump back while the camera is being tilted.
     * @protected
     */
    protected _getCameraStyleZoom(cam: PlanetCamera): number {
        const p = this._planet!;
        const canvas = p.renderer!.handler.canvas;
        const height = (canvas && canvas.clientHeight) || cam.height || 1;

        const cameraHeight = Math.max(1, cam._lonLat.height),
            radius = p.ellipsoid.getEquatorialSize();

        // The camera looks at the ground, which is the terrain: over a city in the mountains the ellipsoid
        // is far under it, and the labels of the closest zooms would never come. The ground the camera
        // looks at is taken as high as the one under the camera.
        const altitude = cam.getAltitude();
        const groundHeight = altitude > 0 ? altitude : cameraHeight;
        const toGround = groundHeight / cameraHeight;

        // A camera that looks at the horizon or over it sees no farther than the horizon
        const maxDistance = Math.min(
            MAX_VIEW_DISTANCE * groundHeight,
            Math.sqrt(cameraHeight * (2 * radius + cameraHeight))
        );

        let distance = maxDistance,
            lat = cam._lonLat.lat;

        const hit = p.ellipsoid.hitRay(cam.eye, cam.getForward());

        if (hit) {
            const hitDistance = cam.eye.distance(hit) * toGround;
            if (hitDistance < maxDistance) {
                distance = Math.max(1, hitDistance);
                lat = p.ellipsoid.cartesianToLonLat(hit).lat;
            }
        }

        this._viewDistance = distance;

        const resolution = resolutionAtDistance(distance, cam.getViewAngle(), height);

        return zoomFromResolution(resolution, lat, 2 * Math.PI * p.ellipsoid.getEquatorialSize());
    }

    /**
     * Sets the lines of the frame: the shown vector tiles on the terrain tiles they are shown for.
     * @protected
     */
    protected _updateLines(styleZoom: number) {
        const lines = this._lineRenderer;
        const draws = this._lineDraws;

        let count = 0;

        if (this._lineRules.length) {
            const p = this._planet!;

            if (!lines.isAttached && p.renderer!.isInitialized()) {
                lines.attach(p);
            }

            const shown = this._shownTiles;

            for (let i = 0; i < shown.length; i++) {
                const tile = shown[i];

                if (!tile.decoded || !tile.decoded.lineLayers.length) {
                    continue;
                }

                const drape = this._getTileDrape(tile);

                if (!drape.lines.length) {
                    continue;
                }

                // A tile is shown for the terrain tiles in it: itself, or the ones it is cut in
                const nodes = tile.nodes;

                for (let j = 0; j < nodes.length; j++) {
                    const d = draws[count] || (draws[count] = {} as ILineDraw);
                    d.drape = drape;
                    d.tileZ = tile.z;
                    d.tileX = tile.x;
                    d.tileY = tile.y;
                    d.segment = nodes[j].segment;
                    count++;
                }
            }
        }

        lines.opacity = this._fadingOpacity;
        lines.setFrame(draws, count, styleZoom, this._frame, this._horizon);
    }

    /**
     * The layer has textures of terrain tiles while it has fill rules.
     * @public
     * @returns {boolean} -
     */
    public override hasImageryTiles(): boolean {
        // The layer is asked before its rules are set, by the constructors it extends
        return !!this._fillRules && this._fillRules.length > 0;
    }

    public override createMaterial(segment: Segment): Material {
        return new MVTMaterial(segment, this);
    }

    /**
     * Returns the part of the material texture the terrain tile is drawn with. The terrain calls it for
     * every tile it draws, in every pass.
     *
     * A tile shows its own page. While the page is drawn the first time the tile shows a part of the page
     * of an ancestor, while it is drawn again it shows the page it has.
     * @public
     */
    public override applyMaterial(material: Material): Material["texOffset"] {
        const m = material as MVTMaterial,
            o = m.texOffset;

        m.usedFrame = this._frame;

        if (m.isReady) {
            return o;
        }

        if (!m.isLoading) {
            this.loadMaterial(m);
            if (m.isReady) {
                return o;
            }
        }

        const own = m._updateTexture;

        if (!own) {
            const seg = m.segment,
                id = this.__id;

            for (let pn = seg.node.parentNode, i = 0; pn && i < MAX_BORROW_LEVELS; pn = pn.parentNode, i++) {
                const pm = pn.segment.materials[id] as MVTMaterial | undefined;

                // Only a page the ancestor owns: what an ancestor shows may be borrowed too
                const texture = pm && pm.textureExists ? (pm.isReady ? pm.texture : pm._updateTexture) : null;

                if (texture) {
                    const ps = pn.segment,
                        k = 1 / Math.pow(2, seg.tileZoom - ps.tileZoom);
                    o[0] = seg.tileX * k - ps.tileX;
                    o[1] = seg.tileY * k - ps.tileY;
                    o[2] = o[3] = k;
                    // The ancestor isn't drawn itself, its page is in use
                    pm!.usedFrame = this._frame;
                    m.texture = texture;
                    return o;
                }
            }
        }

        // Without a texture the terrain takes a transparent one
        m.texture = own;
        o[0] = o[1] = 0;
        o[2] = o[3] = 1;

        return o;
    }

    /**
     * Puts the material in the queue of the pages to draw. The terrain is in the middle of its pass here,
     * the pages are drawn in the next frame.
     * @public
     */
    public override loadMaterial(material: Material) {
        const m = material as MVTMaterial,
            seg = m.segment,
            p = this._planet;

        if (!p || m.isReady || m.isLoading || !seg.initialized) {
            return;
        }

        // Vector tiles are Web Mercator, the polar caps of the planet aren't
        if (seg._projection.id !== EPSG3857.id || seg.tileZoom < this.minNativeZoom || !this.hasImageryTiles()) {
            this._setEmptyPage(m);
            return;
        }

        // Asked again when the terrain tile is drawn the next time
        if (!this._hasTileUrl() || !p.layerLock.isFree()) {
            return;
        }

        m.isLoading = true;

        if (!m.queued) {
            m.queued = true;
            this._pageQueue.push(m);
        }
    }

    public override abortMaterialLoading(material: Material) {
        material.isLoading = false;
    }

    /**
     * Frees the page of the material. The material stays with its terrain tile and is drawn again
     * when the tile needs it.
     * @public
     */
    public override clearMaterial(material: Material) {
        const m = material as MVTMaterial;

        // Only its own texture: the one it shows may be of an ancestor
        const own = m.isReady && m.textureExists ? m.texture : m._updateTexture;

        if (own && !own.default) {
            const renderer = this._planet && this._planet.renderer;
            const gl = (renderer && renderer.handler.gl) || (m.segment && m.segment.handler && m.segment.handler.gl);
            gl && gl.deleteTexture(own);
        }

        this._pages.delete(m);

        m.texture = null;
        m.pickingMask = null;
        m._updateTexture = null;
        m._updatePickingMask = null;
        m.isReady = false;
        m.isLoading = false;
        m.textureExists = false;
        m.pageSize = 0;
    }

    /**
     * Draws the terrain textures of the layer again. The terrain keeps the ones it has until then.
     * @public
     */
    public override redraw() {
        this._invalidatePages();
    }

    /**
     * Makes the material ready without a page: the terrain tile has nothing of the layer.
     * @protected
     */
    protected _setEmptyPage(m: MVTMaterial) {
        // What it shows now is of an ancestor
        this.clearMaterial(m);
        m.textureNotExists();
    }

    protected _flushPageQueue() {
        const queue = this._pageQueue;
        for (let i = 0; i < queue.length; i++) {
            queue[i].queued = false;
            queue[i].isLoading = false;
        }
        queue.length = 0;
    }

    /**
     * Returns what the line and fill rules draw of the tile.
     * @protected
     */
    protected _getTileDrape(tile: IMVTTile): ITileDrape {
        if (!tile.drape) {
            const d = tile.decoded;
            tile.drape = {
                fills: d ? buildRuleDraws(this._fillRules, d.fillLayers, tile.z, this.maxNativeZoom) : [],
                lines: d ? buildRuleDraws(this._lineRules, d.lineLayers, tile.z, this.maxNativeZoom) : [],
                vertexBuffers: null,
                indexBuffers: null,
                usedFrame: this._frame
            };
        }
        return tile.drape;
    }

    /**
     * Draws the pages of the terrain tiles that wait for them, within the frame budget.
     * A page waits until the vector tile it is drawn of is loaded.
     * @protected
     */
    protected _updatePages() {
        const queue = this._pageQueue;
        const frame = this._frame;

        if (queue.length) {
            const renderer = this._planet!.renderer!;
            const pages = this._pageRenderer;

            if (!pages.isAttached && renderer.isInitialized()) {
                pages.attach(renderer);
            }

            if (pages.isAttached) {
                const size = this.pageSize;

                const t0 = performance.now();

                let drawn = 0,
                    count = 0,
                    began = false;

                for (let i = 0; i < queue.length; i++) {
                    const m = queue[i];

                    // The terrain tile isn't drawn anymore, its next draw asks for the page again
                    if (!m.isLoading || m.usedFrame < frame - 1 || !m.segment.initialized) {
                        m.queued = false;
                        m.isLoading = false;
                        continue;
                    }

                    const seg = m.segment;

                    const z = Math.max(
                        this.minNativeZoom,
                        Math.min(this.maxNativeZoom, seg.tileZoom + PAGE_DATA_ZOOM_SHIFT)
                    );

                    const dz = seg.tileZoom - z;

                    // Asked every frame: a tile nobody asks for is dropped
                    const tile = this._requestTile(z, seg.tileX >> dz, seg.tileY >> dz);

                    if (
                        tile.state !== TILE_READY ||
                        drawn >= MAX_FRAME_PAGES ||
                        (drawn > 0 && performance.now() - t0 >= this.pageBudget)
                    ) {
                        queue[count++] = m;
                        continue;
                    }

                    const drape = this._getTileDrape(tile);
                    const styleZoom = seg.tileZoom + PAGE_STYLE_ZOOM_SHIFT;

                    if (
                        !pages.hasGeometry(drape, tile.z, tile.x, tile.y, seg.tileZoom, seg.tileX, seg.tileY, styleZoom)
                    ) {
                        m.queued = false;
                        this._setEmptyPage(m);
                        continue;
                    }

                    const old = m._updateTexture;

                    // Drawn again into the texture the terrain tile shows, unless the page size has changed
                    const texture = old && m.pageSize === size ? old : pages.createTexture(size);

                    if (!texture) {
                        queue[count++] = m;
                        continue;
                    }

                    if (!began) {
                        began = true;
                        pages.begin();
                    }

                    pages.renderToTexture(
                        texture,
                        drape,
                        tile.z,
                        tile.x,
                        tile.y,
                        seg.tileZoom,
                        seg.tileX,
                        seg.tileY,
                        size,
                        styleZoom
                    );

                    drape.usedFrame = frame;

                    m.applyTexture(texture);

                    if (old && old !== texture) {
                        renderer.handler.gl!.deleteTexture(old);
                    }

                    m.pageSize = size;
                    m.queued = false;

                    this._pages.add(m);

                    drawn++;
                }

                queue.length = count;

                if (began) {
                    pages.end();
                }
            }
        }

        if (this._pages.size > this.maxPages) {
            this._evictPages();
        }

        if (frame % 60 === 0) {
            this._releaseTileBuffers();
        }
    }

    /**
     * Frees the pages over the limit, the ones not drawn for the longest time first.
     * @protected
     */
    protected _evictPages() {
        const frame = this._frame;
        const old: MVTMaterial[] = [];

        this._pages.forEach((m) => {
            if (m.usedFrame < frame - 1) {
                old.push(m);
            }
        });

        old.sort((a, b) => a.usedFrame - b.usedFrame);

        const count = Math.min(old.length, this._pages.size - this.maxPages);

        for (let i = 0; i < count; i++) {
            this.clearMaterial(old[i]);
        }
    }

    /**
     * Frees the GL buffers of the tiles no page was drawn of for a while. They are made again when needed.
     * @protected
     */
    protected _releaseTileBuffers() {
        const frame = this._frame;
        this._tiles.forEach((tile) => {
            const d = tile.drape;
            if (d && d.vertexBuffers && frame - d.usedFrame > TILE_BUFFERS_FRAMES) {
                releaseTileBuffers(this._planet?.renderer?.handler.gl, d);
            }
        });
    }

    /**
     * Makes the pages be drawn again: the ones the terrain shows keep their texture until then,
     * the others are freed.
     * @protected
     */
    protected _invalidatePages() {
        const p = this._planet;

        if (!p) {
            return;
        }

        const id = this.__id,
            frame = this._frame;

        const walk = (node: Node) => {
            const m = node.segment && (node.segment.materials[id] as MVTMaterial | undefined);

            if (m && m.isReady) {
                if (m.textureExists && m.usedFrame >= frame - 1) {
                    m.isReady = false;
                    m._updateTexture = m.texture;
                } else {
                    this.clearMaterial(m);
                }
            }

            const children = node.nodes;
            for (let i = 0; i < children.length; i++) {
                children[i] && walk(children[i]);
            }
        };

        const roots = p.quadTreeStrategy.quadTreeList;
        for (let i = 0; i < roots.length; i++) {
            walk(roots[i]);
        }

        p.renderer?.requestRedraw();
    }

    protected _hasTileUrl(): boolean {
        return this.url.length > 0 || this._tileJsonUrls.length > 0;
    }

    protected async _loadTileJson(url: string) {
        // The planet removes and adds its layers when it starts
        if (this._tileJsonLoading) {
            return;
        }

        this._tileJsonLoading = true;

        try {
            const response = await fetch(url, { cache: this._cache });
            if (!response.ok) {
                throw new Error(`Unable to load '${url}'`);
            }

            const json = await response.json();

            if (!Array.isArray(json.tiles) || !json.tiles.length) {
                throw new Error(`No tiles in TileJSON '${url}'`);
            }

            if (!this._hasMinNativeZoom && typeof json.minzoom === "number") {
                this.minNativeZoom = json.minzoom;
            }

            if (!this._hasMaxNativeZoom && typeof json.maxzoom === "number") {
                this.maxNativeZoom = json.maxzoom;
            }

            if (!this.getAttribution() && json.attribution) {
                this.setAttribution(json.attribution);
            }

            this._tileJsonUrls = json.tiles;

            this._planet?.renderer?.requestRedraw();
        } catch (err) {
            console.warn(`MVTLayer "${this.name}": ${err}`);
        } finally {
            this._tileJsonLoading = false;
        }
    }

    protected _getTileUrl(tile: IMVTTile): string {
        const params = { x: tile.x.toString(), y: tile.y.toString(), z: tile.z.toString(), s: "" };

        if (this.url) {
            this._requestCount++;
            params.s = this._subdomains[this._requestCount % this._subdomains.length] || "";
            return utils.stringTemplate(this.url, params);
        }

        const urls = this._tileJsonUrls;
        return utils.stringTemplate(urls[(tile.x + tile.y) % urls.length], params);
    }

    protected _requestTile(z: number, x: number, y: number): IMVTTile {
        const key = tileKey(z, x, y);

        let tile = this._tiles.get(key);

        if (!tile) {
            tile = {
                key,
                z,
                x,
                y,
                state: TILE_LOADING,
                labels: [],
                lines: [],
                anchorZoom: -Infinity,
                decoded: null,
                decodedLayers: [],
                drape: null,
                // Set before loading, the loader may check the request filter right away
                wantedFrame: this._frame,
                shownFrame: 0,
                nodes: [],
                hasShownDescendants: false,
                clampSignature: -1,
                clampStamp: 0,
                groundHeight: 0,
                clampIndex: new Map(),
                clampZooms: []
            };
            this._tiles.set(key, tile);
            this._loadTile(tile);
        }

        tile.wantedFrame = this._frame;

        return tile;
    }

    protected _loadTile(tile: IMVTTile) {
        const p = this._planet!;

        p._tileLoader.load(
            {
                sender: this,
                src: this._getTileUrl(tile),
                type: "arrayBuffer",
                // The request may wait in the queue, skip it if the tile isn't needed anymore
                filter: () => this._tiles.get(tile.key) === tile && this._frame - tile.wantedFrame < 3,
                options: {
                    cache: this._cache
                }
            },
            (response: IResponse) => {
                if (this._tiles.get(tile.key) !== tile) {
                    return;
                }

                if (response.status === "ready") {
                    this._decodeTile(tile, response.data);
                } else if (response.status === "abort") {
                    this._tiles.delete(tile.key);
                } else {
                    // Missing tiles are drawn empty
                    tile.state = TILE_READY;
                }

                p.renderer?.requestRedraw();
            }
        );
    }

    protected _isWanted(tile: IMVTTile): boolean {
        return this._frame - tile.wantedFrame <= 2;
    }

    /**
     * Decodes the tile in the worker, or right away out of a browser.
     * Decoded tiles are built in the next frames, within the time budget.
     * @protected
     */
    protected _decodeTile(tile: IMVTTile, data: ArrayBuffer) {
        if (!this._isWanted(tile)) {
            this._tiles.delete(tile.key);
            return;
        }

        const request = this._createDecodeRequest(tile);

        tile.decodedLayers = getDecodedLayers(request);

        const onDecoded = (decoded: IMVTDecodedTile | null) => {
            if (this._tiles.get(tile.key) === tile) {
                this._pendingTiles.push({ tile, decoded });
                this._planet?.renderer?.requestRedraw();
            }
        };

        const worker = tile.decodedLayers.length && data && data.byteLength ? getMVTWorker() : null;

        if (worker) {
            this._decodingCount++;
            worker.decode(data, request).then((decoded) => {
                this._decodingCount--;
                if (!decoded) {
                    console.warn(`MVTLayer "${this.name}": unable to decode tile ${tile.key}`);
                }
                onDecoded(decoded);
            });
        } else {
            let decoded: IMVTDecodedTile | null = null;
            try {
                decoded = decodeMVTFeatures(data || new ArrayBuffer(0), request);
            } catch (err) {
                console.warn(`MVTLayer "${this.name}": tile ${tile.key}: ${err}`);
            }
            onDecoded(decoded);
        }
    }

    /**
     * Returns the source layers the label rules read at the tile zoom.
     * @protected
     */
    protected _createDecodeRequest(tile: IMVTTile): IMVTDecodeRequest {
        const pointLayers: string[] = [],
            lineLayers: string[] = [],
            fillLayers: string[] = [],
            pathLayers: string[] = [];

        for (let i = 0; i < this._labelRules.length; i++) {
            const rule = this._labelRules[i];
            // Labels at points, or along lines
            const layers = rule.placement === "line" ? pathLayers : pointLayers;
            if (isRuleTile(rule, tile.z, this.maxNativeZoom) && layers.indexOf(rule.layer) === -1) {
                layers.push(rule.layer);
            }
        }

        // A tile is loaded once, for its labels and for the terrain
        for (let i = 0; i < this._lineRules.length; i++) {
            const rule = this._lineRules[i];
            if (isDrapeRuleTile(rule, tile.z, this.maxNativeZoom) && lineLayers.indexOf(rule.layer) === -1) {
                lineLayers.push(rule.layer);
            }
        }

        for (let i = 0; i < this._fillRules.length; i++) {
            const rule = this._fillRules[i];
            if (isDrapeRuleTile(rule, tile.z, this.maxNativeZoom) && fillLayers.indexOf(rule.layer) === -1) {
                fillLayers.push(rule.layer);
            }
        }

        return { z: tile.z, x: tile.x, y: tile.y, pointLayers, lineLayers, fillLayers, pathLayers };
    }

    /**
     * Builds loaded tiles until the frame time budget runs out. Recently needed tiles go first,
     * lower zooms first as they are fallbacks for the deeper ones.
     * Tiles not needed anymore are dropped, they are loaded again when needed.
     * @protected
     */
    protected _buildPendingTiles() {
        const pending = this._pendingTiles;

        if (!pending.length) {
            return;
        }

        pending.sort((a, b) => b.tile.wantedFrame - a.tile.wantedFrame || a.tile.z - b.tile.z);

        const t0 = performance.now();
        let i = 0;

        for (; i < pending.length; i++) {
            if (i > 0 && performance.now() - t0 >= this.tileBuildBudget) {
                break;
            }

            const { tile, decoded } = pending[i];

            if (this._tiles.get(tile.key) !== tile) {
                continue;
            }

            if (!this._isWanted(tile)) {
                this._tiles.delete(tile.key);
                continue;
            }

            tile.state = TILE_READY;
            tile.decoded = decoded;

            if (decoded) {
                this._buildTileLabels(tile, decoded);
            }

            let e = this.events.load!;
            if (e.handlers.length) {
                this.events.dispatch(e, tile);
            }
        }

        pending.splice(0, i);

        if (pending.length) {
            this._planet?.renderer?.requestRedraw();
        }
    }

    protected _buildTileLabels(tile: IMVTTile, decoded: IMVTDecodedTile) {
        try {
            this._createTileLabels(tile, decoded);
        } catch (err) {
            console.warn(`MVTLayer "${this.name}": tile ${tile.key}: ${err}`);
        }
    }

    protected _resolveStyle(style: IMVTLabelStyle): IResolvedStyle {
        let res = this._styles.get(style);
        if (!res) {
            res = resolveStyle(style, this.font);
            this._styles.set(style, res);
        }
        return res;
    }

    protected _createTileLabels(tile: IMVTTile, decoded: IMVTDecodedTile) {
        const rules = this._labelRules;
        const z = tile.z;
        const ellipsoid = this._planet!.ellipsoid;
        const tileSize = POLE2 / Math.pow(2, z);

        // Properties of a feature are shared by the rules reading its layer
        const properties: Record<string, MVTProperties[]> = {};

        for (let r = 0; r < rules.length; r++) {
            const rule = rules[r];

            if (!isRuleTile(rule, z, this.maxNativeZoom)) {
                continue;
            }

            if (rule.placement === "line") {
                this._createTileLines(tile, decoded, rule, r);
                continue;
            }

            let layer = null;
            for (let i = 0; i < decoded.pointLayers.length; i++) {
                if (decoded.pointLayers[i].name === rule.layer) {
                    layer = decoded.pointLayers[i];
                    break;
                }
            }

            if (!layer) {
                continue;
            }

            const ruleId = getRuleId(rule, r);
            const minZoom = rule.minZoom ?? -Infinity,
                maxZoom = rule.maxZoom ?? Infinity;

            const layerProperties = properties[layer.name] || (properties[layer.name] = []);
            const points = layer.points;

            // A lot of labels: each is put on the terrain when it is about to be shown
            const owner = layer.order.length > LAZY_CLAMP_LABELS ? tile : null;

            for (let i = 0; i < layer.order.length; i++) {
                const props = layerProperties[i] || (layerProperties[i] = getMVTDecodedProperties(layer, i));

                if (rule.filter && !rule.filter(props, z)) {
                    continue;
                }

                const textValue = typeof rule.text === "function" ? rule.text(props, z) : props[rule.text || "name"];

                if (textValue == null || textValue === "") {
                    continue;
                }

                const priority = typeof rule.priority === "function" ? rule.priority(props, z) : rule.priority || 0;

                const style = this._resolveStyle(
                    (typeof rule.label === "function" ? rule.label(props, z) : rule.label) || this._defaultStyle
                );

                const sourceText = transformText(String(textValue), style.textTransform);

                // Starts loading the font
                this._getFont(style.face);

                for (let j = layer.pointOffsets[i] * 4, end = layer.pointOffsets[i + 1] * 4; j < end; j += 4) {
                    const u = points[j + 2],
                        v = points[j + 3];

                    _lonLat.lon = points[j];
                    _lonLat.lat = points[j + 1];
                    _lonLat.height = 0;

                    ellipsoid.lonLatToCartesianRes(_lonLat, _xyz);

                    tile.labels.push({
                        rule: r,
                        ruleId,
                        properties: props,
                        sourceText,
                        text: sourceText,
                        priority: priority || 0,
                        zoom: z,
                        order: layer.order[i],
                        minZoom,
                        maxZoom,
                        u,
                        v,
                        mx: -POLE + (tile.x + u) * tileSize,
                        my: POLE - (tile.y + v) * tileSize,
                        x: _xyz.x,
                        y: _xyz.y,
                        z: _xyz.z,
                        style,
                        size: DEFAULT_SIZE,
                        opacity: 1,
                        shaped: null,
                        fontIndex: -1,
                        weightBias: 0,
                        clampNodeId: -1,
                        clampTerrainReady: false,
                        picking: null,
                        line: null,
                        lineIndex: 0,
                        ax: _xyz.x,
                        ay: _xyz.y,
                        az: _xyz.z,
                        owner,
                        clampStamp: -1,
                        occluded: false,
                        fadeDelay: 0
                    });
                }
            }
        }
    }

    /**
     * Makes the lines of a line rule the labels go along: the line features of its source layer.
     * The labels come later, see _growLineLabels.
     * @protected
     */
    protected _createTileLines(tile: IMVTTile, decoded: IMVTDecodedTile, rule: IMVTLabelRule, ruleIndex: number) {
        let layer: IMVTDecodedPathLayer | null = null;
        const pathLayers = decoded.pathLayers || [];
        for (let i = 0; i < pathLayers.length; i++) {
            if (pathLayers[i].name === rule.layer) {
                layer = pathLayers[i];
                break;
            }
        }

        if (!layer) {
            return;
        }

        const z = tile.z;
        const ellipsoid = this._planet!.ellipsoid;
        const tileSize = POLE2 / Math.pow(2, z);
        const ruleId = getRuleId(rule, ruleIndex);

        const minZoom = rule.minZoom ?? -Infinity,
            maxZoom = rule.maxZoom ?? Infinity;

        const spacing = rule.spacing && rule.spacing > 0 ? rule.spacing : DEFAULT_LINE_SPACING,
            maxAngle = ((rule.maxAngle ?? DEFAULT_LINE_MAX_ANGLE) * Math.PI) / 180;

        const classes = layer.classLineOffsets.length - 1;

        for (let c = 0; c < classes; c++) {
            const props = getMVTClassProperties(layer, c);

            if (rule.filter && !rule.filter(props, z)) {
                continue;
            }

            const textValue = typeof rule.text === "function" ? rule.text(props, z) : props[rule.text || "name"];

            if (textValue == null || textValue === "") {
                continue;
            }

            const priority = typeof rule.priority === "function" ? rule.priority(props, z) : rule.priority || 0;

            const style = this._resolveStyle(
                (typeof rule.label === "function" ? rule.label(props, z) : rule.label) || this._defaultStyle
            );

            const sourceText = transformText(String(textValue), style.textTransform);

            // Starts loading the font
            this._getFont(style.face);

            for (let l = layer.classLineOffsets[c], end = layer.classLineOffsets[c + 1]; l < end; l++) {
                const from = layer.lineOffsets[l],
                    count = layer.lineOffsets[l + 1] - from;

                if (count < 2) {
                    continue;
                }

                const uv = layer.points.slice(from * 2, (from + count) * 2);
                const points = new Float64Array(count * 3),
                    dist = new Float64Array(count);

                for (let i = 0; i < count; i++) {
                    _lonLat.lon = inverseLon(-POLE + (tile.x + uv[i * 2]) * tileSize);
                    _lonLat.lat = inverseLat(POLE - (tile.y + uv[i * 2 + 1]) * tileSize);
                    _lonLat.height = 0;

                    ellipsoid.lonLatToCartesianRes(_lonLat, _xyz);

                    points[i * 3] = _xyz.x;
                    points[i * 3 + 1] = _xyz.y;
                    points[i * 3 + 2] = _xyz.z;

                    if (i) {
                        dist[i] =
                            dist[i - 1] +
                            Math.hypot(
                                _xyz.x - points[i * 3 - 3],
                                _xyz.y - points[i * 3 - 2],
                                _xyz.z - points[i * 3 - 1]
                            );
                    }
                }

                const length = dist[count - 1];

                if (!(length >= MIN_LINE_LENGTH)) {
                    continue;
                }

                tile.lines.push({
                    line: {
                        points,
                        uv,
                        dist,
                        count,
                        length,
                        spacing,
                        maxAngle,
                        height: 0,
                        glyphs: null,
                        shaped: null,
                        text: sourceText,
                        owner: tile
                    },
                    rule: ruleIndex,
                    ruleId,
                    properties: props,
                    sourceText,
                    priority: priority || 0,
                    style,
                    minZoom,
                    maxZoom,
                    order: tile.lines.length,
                    levels: 0
                });
            }
        }
    }

    /**
     * Makes the labels of the tile lines for the zooms up to the given one. A line has a label in its
     * middle, then in its quarters, in its eighths and so on: a level of them comes at the zoom its labels
     * are a spacing apart on the screen at. The labels made before stay, so a name stays where it is
     * while the camera gets closer and the new ones come between.
     * @protected
     * @returns {boolean} - True if labels were made.
     */
    protected _growLineLabels(tile: IMVTTile, zoom: number): boolean {
        const lines = tile.lines;
        const z = tile.z;
        const tileSize = POLE2 / Math.pow(2, z);

        // Ground meters in a pixel at the zoom 0, at the tile
        const resolution = resolutionFromZoom(0, inverseLat(POLE - (tile.y + 0.5) * tileSize));

        let grown = false;

        for (let i = 0; i < lines.length; i++) {
            const tl = lines[i],
                line = tl.line;

            for (; tl.levels < MAX_LINE_LEVELS; tl.levels++) {
                const k = tl.levels;
                const parts = Math.pow(2, k + 1);

                // The zoom the labels of the level are a spacing apart at
                const levelZoom = k === 0 ? -Infinity : Math.log2((line.spacing * resolution * parts) / line.length);

                if (levelZoom > zoom || levelZoom >= tl.maxZoom) {
                    break;
                }

                // The places between the ones of the levels before
                for (let j = 1; j < parts; j += 2) {
                    const d = (line.length * j) / parts;

                    let s = 0;
                    while (s < line.count - 2 && line.dist[s + 1] < d) {
                        s++;
                    }

                    const segment = line.dist[s + 1] - line.dist[s];
                    const t = segment > 0 ? (d - line.dist[s]) / segment : 0;

                    const u = line.uv[s * 2] + (line.uv[s * 2 + 2] - line.uv[s * 2]) * t,
                        v = line.uv[s * 2 + 1] + (line.uv[s * 2 + 3] - line.uv[s * 2 + 1]) * t;

                    // In the tile buffer it is of the tile next to this one
                    if (!(u >= 0 && v >= 0 && u < 1 && v < 1)) {
                        continue;
                    }

                    const p = line.points;
                    const x = p[s * 3] + (p[s * 3 + 3] - p[s * 3]) * t,
                        y = p[s * 3 + 1] + (p[s * 3 + 4] - p[s * 3 + 1]) * t,
                        zz = p[s * 3 + 2] + (p[s * 3 + 5] - p[s * 3 + 2]) * t;

                    tile.labels.push({
                        rule: tl.rule,
                        ruleId: tl.ruleId,
                        properties: tl.properties,
                        sourceText: tl.sourceText,
                        text: tl.sourceText,
                        priority: tl.priority,
                        zoom: z,
                        // The levels before go first, so their labels keep their places
                        order: tl.order + (k + j / parts) / (MAX_LINE_LEVELS + 1),
                        minZoom: Math.max(tl.minZoom, levelZoom),
                        maxZoom: tl.maxZoom,
                        u,
                        v,
                        mx: -POLE + (tile.x + u) * tileSize,
                        my: POLE - (tile.y + v) * tileSize,
                        x,
                        y,
                        z: zz,
                        style: tl.style,
                        size: DEFAULT_SIZE,
                        opacity: 1,
                        shaped: null,
                        fontIndex: -1,
                        weightBias: 0,
                        clampNodeId: -1,
                        clampTerrainReady: false,
                        picking: null,
                        line,
                        lineIndex: s,
                        ax: x,
                        ay: y,
                        az: zz,
                        owner: tile,
                        clampStamp: -1,
                        occluded: false,
                        fadeDelay: 0
                    });

                    grown = true;
                }
            }
        }

        return grown;
    }

    /**
     * Puts the tile labels on the terrain of the nodes the tile is drawn for.
     * @protected
     * @returns {boolean} - True if a label has moved.
     */
    protected _clampTile(tile: IMVTTile): boolean {
        const nodes = tile.nodes;

        let signature = nodes.length;
        for (let i = 0; i < nodes.length; i++) {
            signature += nodes[i].__id * 2 + (nodes[i].segment.terrainReady ? 1 : 0);
        }

        if (signature === tile.clampSignature) {
            return false;
        }

        tile.clampSignature = signature;
        tile.clampStamp++;

        // Nodes are the tile itself or its descendants, find each label's node by tile index
        const index = tile.clampIndex;
        const zooms = tile.clampZooms;
        index.clear();
        zooms.length = 0;
        for (let i = 0; i < nodes.length; i++) {
            const seg = nodes[i].segment;
            index.set(tileKey(seg.tileZoom, seg.tileX, seg.tileY), nodes[i]);
            if (zooms.indexOf(seg.tileZoom) === -1) {
                zooms.push(seg.tileZoom);
            }
        }

        // How high the ground of the tile is, by the middle of its first node
        if (nodes.length) {
            const seg = nodes[0].segment;
            const size = POLE2 / Math.pow(2, seg.tileZoom);

            _merc.lon = -POLE + (seg.tileX + 0.5) * size;
            _merc.lat = POLE - (seg.tileY + 0.5) * size;

            _lonLat.lon = inverseLon(_merc.lon);
            _lonLat.lat = inverseLat(_merc.lat);
            _lonLat.height = 0;

            this._planet!.ellipsoid.lonLatToCartesianRes(_lonLat, _xyz);
            _res.copy(_xyz);
            seg.getTerrainPoint(_xyz, _merc, _res);

            tile.groundHeight = _res.length() - _xyz.length();
        }

        const labels = tile.labels;
        let moved = false;

        for (let i = 0; i < labels.length; i++) {
            // The labels of a line or of a rule with a lot of them are mostly out of the screen:
            // each is put on the terrain when it is about to be shown, see _clampLazyLabel
            if (!labels[i].owner && this._clampLabel(tile, labels[i])) {
                moved = true;
            }
        }

        return moved;
    }

    /**
     * Puts the label on the terrain of the node of the tile it is in.
     * @protected
     * @returns {boolean} - True if the label has moved.
     */
    protected _clampLabel(tile: IMVTTile, label: IMVTLabel): boolean {
        const zooms = tile.clampZooms;

        for (let j = 0; j < zooms.length; j++) {
            const s = Math.pow(2, zooms[j] - tile.z);
            const node = tile.clampIndex.get(
                tileKey(zooms[j], Math.floor((tile.x + label.u) * s), Math.floor((tile.y + label.v) * s))
            );
            if (node) {
                const seg = node.segment;
                if (label.clampNodeId !== node.__id || label.clampTerrainReady !== seg.terrainReady) {
                    label.clampNodeId = node.__id;
                    label.clampTerrainReady = seg.terrainReady;
                    // The segment takes the position inside it in its projection, Web Mercator here
                    _merc.lon = label.mx;
                    _merc.lat = label.my;
                    // From the ellipsoid, where the label was made
                    _xyz.set(label.ax, label.ay, label.az);
                    _res.copy(_xyz);
                    seg.getTerrainPoint(_xyz, _merc, _res);
                    if (_res.x !== label.x || _res.y !== label.y || _res.z !== label.z) {
                        label.x = _res.x;
                        label.y = _res.y;
                        label.z = _res.z;
                        return true;
                    }
                }
                break;
            }
        }

        return false;
    }

    /**
     * Puts a label that is put on the terrain on its own there, when the terrain under its tile has changed.
     * A label far out of the screen is left as it is.
     * @protected
     * @returns {boolean} - False for a label out of the screen.
     */
    protected _clampLazyLabel(label: IMVTLabel): boolean {
        const line = label.line,
            tile = label.owner as IMVTTile;

        if (label.clampStamp === tile.clampStamp) {
            return true;
        }

        // Where the label is about: at the height of the ground under its line, or under its tile
        const height = line && line.height ? line.height : tile.groundHeight;
        const k = 1 + height / Math.sqrt(label.ax * label.ax + label.ay * label.ay + label.az * label.az);
        const x = label.ax * k,
            y = label.ay * k,
            z = label.az * k;

        const m = this._planet!.camera.frustums[0].projectionViewMatrix._m;
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];

        if (w <= 0) {
            return false;
        }

        const view = this._placementView;
        const sx = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * view.width * 0.5,
            sy = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * view.height * 0.5;

        if (
            sx < -LAZY_CLAMP_MARGIN ||
            sy < -LAZY_CLAMP_MARGIN ||
            sx > view.width + LAZY_CLAMP_MARGIN ||
            sy > view.height + LAZY_CLAMP_MARGIN
        ) {
            return false;
        }

        label.clampStamp = tile.clampStamp;

        if (this._clampLabel(tile, label)) {
            if (line) {
                line.height =
                    Math.sqrt(label.x * label.x + label.y * label.y + label.z * label.z) -
                    Math.sqrt(label.ax * label.ax + label.ay * label.ay + label.az * label.az);
            }
            this._lazyMoved = true;
        }

        return true;
    }

    /**
     * Places the labels of the shown tiles: hides the ones covered by drawn descendant tiles and,
     * when declutter is on, the ones overlapping higher priority labels.
     * @protected
     */
    protected _placeLabels(now: number) {
        if (this._candidatesDirty) {
            this._candidatesDirty = false;
            this._collectCandidates();
        }

        const p = this._planet!;
        const canvas = p.renderer!.handler.canvas;
        const cam = p.camera;

        const view = this._placementView;
        view.zoom = this._styleZoom;
        view.width = (canvas && canvas.clientWidth) || cam.width;
        view.height = (canvas && canvas.clientHeight) || cam.height;
        view.declutter = this._declutter;
        view.padding = this._declutterPadding;
        view.strength = this._declutterStrength;
        view.scale = this._labelScale;

        this._placement.run(this._candidates, view, now);
    }

    /**
     * Labels behind the terrain are hidden: of a layer that puts its labels on the terrain. Labels left
     * on the ellipsoid are under the terrain, all of them would be behind it.
     * @protected
     */
    protected _isOcclusionOn(): boolean {
        return this._terrainOcclusion && (this.clampToGround || this.relativeToGround);
    }

    /**
     * Asks for the depth of the terrain while the view or the terrain changes and a while after,
     * and has the labels placed again when a depth has come.
     * @protected
     */
    protected _updateOcclusion(now: number, terrainSignature: number) {
        const occlusion = this._occlusion;
        const renderer = this._planet!.renderer!;

        if (!occlusion.isAttached && renderer.isInitialized()) {
            occlusion.attach(this._planet!);
        }

        if (this._depthStale || terrainSignature !== this._terrainSignature) {
            this._depthStale = false;
            this._terrainSignature = terrainSignature;
            this._depthUntil = now + DEPTH_SETTLE_TIME;
            this._depthDone = false;
        }

        if (occlusion.stamp !== this._depthStamp) {
            this._depthStamp = occlusion.stamp;
            this._visibilityDirty = true;
        }

        if (!occlusion.isAttached || this._depthDone) {
            return;
        }

        if (!occlusion.isReading && now - this._depthTime >= this.declutterInterval) {
            this._depthTime = now;
            // The last depth is asked for when the time is over, it is of the terrain as it stays
            this._depthDone = now > this._depthUntil;
            occlusion.request();
        }

        // The depth is read when a frame is drawn
        renderer.requestRedraw();
    }

    /**
     * Sets where the labels near the horizon are hidden from, and the lines fade out, for the camera view.
     * @protected
     */
    protected _updateHorizon(cam: PlanetCamera) {
        const horizon = this._horizon;

        horizon.sin = -1;
        horizon.fadeFrom = NO_FADE_FROM;
        horizon.fadeTo = NO_FADE_TO;

        const rules = this._labelRules;
        const ruleSin = this._ruleHorizonSin;

        // Rules with a distance of their own, as the street names that are shown closer
        let ownRules = false;
        for (let i = 0; i < rules.length; i++) {
            if (rules[i].maxCenterDistance !== undefined) {
                ownRules = true;
                break;
            }
        }

        ruleSin.length = 0;

        if (!(this._maxCenterDistance < Infinity) && !ownRules) {
            return;
        }

        const ellipsoid = this._planet!.ellipsoid;
        const up = ellipsoid.getSurfaceNormal3v(cam.eye),
            forward = cam.getForward();

        const lookDown = Math.asin(
            Math.max(-1, Math.min(1, -(forward.x * up.x + forward.y * up.y + forward.z * up.z)))
        );
        const dip = getHorizonDip(cam._lonLat.height, ellipsoid.getEquatorialSize());
        const viewAngle = cam.getViewAngle();
        const margin = getHorizonMargin(lookDown, dip, viewAngle, this._maxCenterDistance);

        horizon.x = up.x;
        horizon.y = up.y;
        horizon.z = up.z;
        horizon.minDrop = HORIZON_MIN_DROP * Math.max(0, cam.getAltitude());

        if (margin > 0) {
            horizon.sin = Math.sin(Math.min(Math.PI / 2, dip + margin));
            horizon.fadeFrom = Math.sin(Math.min(Math.PI / 2, dip + LINE_FADE_FROM * margin));
            horizon.fadeTo = Math.max(
                horizon.fadeFrom + 1e-6,
                Math.sin(Math.min(Math.PI / 2, dip + LINE_FADE_TO * margin))
            );
        }

        if (ownRules) {
            const pitch = 90 - (lookDown * 180) / Math.PI;

            for (let i = 0; i < rules.length; i++) {
                const d = rules[i].maxCenterDistance;
                if (d === undefined) {
                    ruleSin[i] = horizon.sin;
                } else {
                    const m = getHorizonMargin(lookDown, dip, viewAngle, typeof d === "function" ? d(pitch) : d);
                    ruleSin[i] = m > 0 ? Math.sin(Math.min(Math.PI / 2, dip + m)) : -1;
                }
            }
        }
    }

    /**
     * Projects the label point to the screen in css pixels, y is down.
     * @protected
     * @returns {boolean} - False for a label behind the horizon or the camera, or too near the horizon.
     */
    protected _projectLabel(label: IMVTLabel, out: number[]): boolean {
        const cam = this._planet!.camera;
        const eye = cam.eye;

        if (label.owner) {
            // Behind the horizon it isn't put on the terrain
            if (label.ax * (eye.x - label.ax) + label.ay * (eye.y - label.ay) + label.az * (eye.z - label.az) <= 0) {
                return false;
            }
            if ((this.clampToGround || this.relativeToGround) && !this._clampLazyLabel(label)) {
                return false;
            }
        }

        const x = label.x,
            y = label.y,
            z = label.z;

        // In front of the horizon
        if (x * (eye.x - x) + y * (eye.y - y) + z * (eye.z - z) <= 0) {
            return false;
        }

        const horizon = this._horizon;
        const ruleSin = this._ruleHorizonSin;
        const sin = ruleSin.length ? ruleSin[label.rule] : horizon.sin;

        // Not near the horizon of a tilted camera
        if (sin > -1) {
            const dx = x - eye.x,
                dy = y - eye.y,
                dz = z - eye.z;
            const drop = -(dx * horizon.x + dy * horizon.y + dz * horizon.z);
            if (Math.max(drop, horizon.minDrop) < sin * Math.sqrt(dx * dx + dy * dy + dz * dz)) {
                return false;
            }
        }

        const m = cam.frustums[0].projectionViewMatrix._m;
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];

        if (w <= 0) {
            return false;
        }

        label.fadeDelay = 0;

        // Not behind the terrain
        if (this._isOcclusionOn()) {
            const wasOccluded = label.occluded;
            const occlusion = this._occlusion.depth.getOcclusion(x, y, z, wasOccluded);
            label.occluded = occlusion === OCCLUSION_HIDDEN;
            if (label.occluded) {
                return false;
            }
            if (wasOccluded || occlusion === OCCLUSION_UNKNOWN) {
                label.fadeDelay = OCCLUSION_DELAY;
            }
        }

        const view = this._placementView;

        out[0] = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * view.width * 0.5;
        out[1] = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * view.height * 0.5;

        return true;
    }

    /**
     * Lays out the label text with its font.
     * @protected
     * @returns {boolean} - False while the font is loading.
     */
    protected _shapeLabel(label: IMVTLabel): boolean {
        if (label.shaped) {
            return true;
        }

        const style = label.style;
        const font = this._getFont(style.face);

        if (!font) {
            return false;
        }

        const atlas = font.atlas;
        const line = label.line;

        if (line) {
            // One line of text, the same for the labels of the line
            if (!line.shaped) {
                line.text = fitTextToAtlas(label.sourceText, atlas);
                line.shaped = shapeText(line.text, atlas, {
                    maxWidth: 0,
                    lineHeight: style.lineHeight,
                    letterSpacing: style.letterSpacing
                });
                line.glyphs = getLineGlyphs(line.shaped, style.textTransform === "uppercase");
            }
            label.text = line.text;
            label.shaped = line.shaped;
        } else {
            label.text = fitTextToAtlas(label.sourceText, atlas);
            label.shaped = shapeText(label.text, atlas, {
                maxWidth: style.maxWidth,
                lineHeight: style.lineHeight,
                letterSpacing: style.letterSpacing
            });
        }

        label.fontIndex = font.index;
        // The stroke growth is in em, the atlas keeps the distance as a part of its range
        label.weightBias = atlas.distanceRange ? (style.weight * atlas.gliphSize) / atlas.distanceRange : 0;

        return true;
    }

    /**
     * Lays the text of a label along its line as the line is on the screen: the points of the line around
     * the label go to the screen, the glyphs are put along them from the label point. The line is taken
     * as high over the ellipsoid as the label is, the ground under a name is about level.
     * @protected
     * @param {IMVTLabel} label - Label of a line, shaped.
     * @param {boolean} flipped - Whether the text is turned around now.
     * @returns {Float32Array | null} - Three numbers a glyph, see ILabelState.glyphs; null when the line
     * has no place for the text. The array is used again by the next call. lineFlip of the placement view
     * tells whether the text is turned around.
     */
    protected _layoutLine(label: IMVTLabel, flipped: boolean): Float32Array | null {
        const line = label.line!,
            glyphs = line.glyphs;

        if (!glyphs || !glyphs.count) {
            return null;
        }

        const view = this._placementView;
        const m = this._planet!.camera.frustums[0].projectionViewMatrix._m;
        const hw = view.width * 0.5,
            hh = view.height * 0.5;

        const size = label.size;

        // The way the text takes from its middle, and some more for the turns
        const need = (glyphs.width * 0.5 + 1.25) * size;

        const lx = label.x - label.ax,
            ly = label.y - label.ay,
            lz = label.z - label.az;

        let w = m[3] * label.x + m[7] * label.y + m[11] * label.z + m[15];

        if (w <= 0) {
            return null;
        }

        const ax = (1 + (m[0] * label.x + m[4] * label.y + m[8] * label.z + m[12]) / w) * hw,
            ay = (1 + (m[1] * label.x + m[5] * label.y + m[9] * label.z + m[13]) / w) * hh;

        const p = line.points;

        if (this._linePath.length < (line.count + 1) * 4) {
            this._linePath = new Float64Array((line.count + 1) * 8);
        }

        // The points before the label go from the middle of the array down, the ones after it up
        const path = this._linePath;
        const middle = (path.length >> 2) * 2;

        path[middle] = ax;
        path[middle + 1] = ay;

        let first = middle,
            last = middle;

        for (let side = 0; side < 2; side++) {
            let px = ax,
                py = ay,
                way = 0;

            for (
                let i = side ? label.lineIndex + 1 : label.lineIndex;
                i >= 0 && i < line.count && way < need;
                i += side ? 1 : -1
            ) {
                const x = p[i * 3] + lx,
                    y = p[i * 3 + 1] + ly,
                    z = p[i * 3 + 2] + lz;

                w = m[3] * x + m[7] * y + m[11] * z + m[15];

                // Behind the camera
                if (w <= 0) {
                    break;
                }

                const sx = (1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * hw,
                    sy = (1 + (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * hh;

                way += Math.hypot(sx - px, sy - py);
                px = sx;
                py = sy;

                if (side) {
                    last += 2;
                    path[last] = sx;
                    path[last + 1] = sy;
                } else {
                    first -= 2;
                    path[first] = sx;
                    path[first + 1] = sy;
                }
            }
        }

        const count = (last - first) / 2 + 1,
            anchor = (middle - first) / 2;

        const points = path.subarray(first, last + 2);

        const flip = isPathReversed(points, count, anchor, glyphs.width * 0.5 * size, flipped);

        if (this._lineGlyphs.length < glyphs.count * 3) {
            this._lineGlyphs = new Float32Array(glyphs.count * 6);
        }

        view.lineFlip = flip;

        return placeGlyphsOnPath(points, count, anchor, glyphs, size, flip, line.maxAngle, this._lineGlyphs) ===
            LINE_FITS
            ? this._lineGlyphs
            : null;
    }

    /**
     * Puts the glyphs of the drawn labels along lines where their lines are on the screen now.
     * A label whose line has no place for it in the frame isn't drawn in it.
     * @protected
     * @returns {boolean} - True if there are such labels.
     */
    protected _layoutLineLabels(): boolean {
        const states = this._placement.states;
        const view = this._placementView;

        let any = false;

        for (let i = 0; i < states.length; i++) {
            const state = states[i],
                label = state.label;

            if (!label.line || !state.glyphs) {
                continue;
            }

            any = true;

            const glyphs = this._layoutLine(label, state.flip);

            if (glyphs && state.glyphs.length <= glyphs.length) {
                state.glyphs.set(glyphs.subarray(0, state.glyphs.length));
                state.flip = view.lineFlip;
                state.fits = true;
            } else {
                state.fits = false;
            }
        }

        return any;
    }

    /**
     * Collects labels of the shown tiles, without the ones inside shown descendant tiles.
     * The order only changes with the shown tiles, so it's sorted here, not in every pass.
     * @protected
     */
    protected _collectCandidates() {
        const shown = this._shownTiles;
        const candidates = this._candidates;

        candidates.length = 0;

        let maxZoom = 0;
        for (let i = 0; i < shown.length; i++) {
            maxZoom = Math.max(maxZoom, shown[i].z);
        }

        for (let i = 0; i < shown.length; i++) {
            const tile = shown[i];
            const labels = tile.labels;
            for (let j = 0; j < labels.length; j++) {
                const label = labels[j];
                if (!(tile.hasShownDescendants && this._isCovered(tile, label, maxZoom))) {
                    candidates.push(label);
                }
            }
        }

        candidates.sort(labelPriority);
    }

    /**
     * Checks whether the label position is inside a drawn descendant tile.
     * @protected
     */
    protected _isCovered(tile: IMVTTile, label: IMVTLabel, maxZoom: number): boolean {
        const frame = this._frame;
        for (let z = tile.z + 1; z <= maxZoom; z++) {
            const s = Math.pow(2, z - tile.z);
            const t = this._tiles.get(
                tileKey(z, Math.floor((tile.x + label.u) * s), Math.floor((tile.y + label.v) * s))
            );
            if (t && t.shownFrame === frame) {
                return true;
            }
        }
        return false;
    }

    /**
     * Returns the directory with the atlas files of the face, null when the engine loads it from the fontsSrc
     * of the globe.
     * @protected
     */
    protected _getFontsSrc(face: string): string | null {
        const fontsSrc = this._fontsSrc;

        // A font of the extension: where its fonts are served from, or next to its module
        if (EXTENSION_FONTS.indexOf(face) !== -1) {
            return fontsSrc !== undefined ? fontsSrc : this._extensionFontsSrc;
        }

        // The engine has its own font. A font of the app is in the directory it gives
        return face === this.font && !isEngineFont(face) && fontsSrc ? fontsSrc : null;
    }

    /**
     * Returns the loaded font of the face, null while it is loading.
     * @protected
     */
    protected _getFont(face: string): IFontInfo | null {
        const font = this._fonts[face];
        const renderer = this._planet && this._planet.renderer;

        if (font === undefined && renderer && renderer.isInitialized()) {
            this._fonts[face] = null;
            ensureFont(renderer, {
                face,
                fontsSrc: this._getFontsSrc(face)
            }).then(
                (info) => {
                    this._fonts[face] = info;
                    this.updateLabelVisibility();
                },
                (err) => {
                    console.warn(`MVTLayer "${this.name}": ${err}`);
                }
            );
            return null;
        }

        return font || null;
    }

    /**
     * Gives picking objects to the drawn labels, the layer mouse events come with them.
     * @protected
     */
    protected _assignPicking() {
        const renderer = this._planet!.renderer!;

        if (!this._labelPicking) {
            return;
        }

        const states = this._placement.states;

        for (let i = 0; i < states.length; i++) {
            const label = states[i].label;
            // A label along a line has no box to pick it by
            if (!label.picking && !label.line) {
                const picking: IMVTLabelPicking = {
                    properties: label.properties,
                    text: label.sourceText,
                    ruleId: label.ruleId,
                    lon: inverseLon(label.mx),
                    lat: inverseLat(label.my),
                    // The renderer sends the mouse events of a picked object here
                    rendererEvents: this.events,
                    _layer: this
                };
                renderer.assignPickingColor(picking as any);
                label.picking = picking;
            }
        }
    }

    protected _disposeLabels(tile: IMVTTile) {
        const renderer = this._planet && this._planet.renderer;
        const labels = tile.labels;
        if (renderer) {
            for (let i = 0; i < labels.length; i++) {
                const picking = labels[i].picking;
                if (picking) {
                    renderer.clearPickingColor(picking as any);
                    labels[i].picking = null;
                }
            }
        }
        tile.labels = [];
        tile.lines = [];
        tile.anchorZoom = -Infinity;
        tile.clampSignature = -1;
    }

    protected _evictTiles() {
        const frame = this._frame;
        const candidates: IMVTTile[] = [];

        this._tiles.forEach((tile) => {
            if (tile.shownFrame !== frame && tile.wantedFrame !== frame) {
                candidates.push(tile);
            }
        });

        candidates.sort((a, b) => Math.max(a.wantedFrame, a.shownFrame) - Math.max(b.wantedFrame, b.shownFrame));

        const count = Math.min(candidates.length, this._tiles.size - this.maxCachedTiles);
        for (let i = 0; i < count; i++) {
            this._disposeTile(candidates[i]);
        }
    }

    protected _disposeDrape(tile: IMVTTile) {
        if (tile.drape) {
            releaseTileBuffers(this._planet?.renderer?.handler.gl, tile.drape);
            tile.drape = null;
        }
    }

    protected _disposeTile(tile: IMVTTile) {
        this._tiles.delete(tile.key);
        this._disposeLabels(tile);
        this._disposeDrape(tile);
        tile.decoded = null;
        tile.nodes.length = 0;
    }

    protected _clearTiles() {
        this._flushPageQueue();
        this._pendingTiles.length = 0;
        this._tiles.forEach((tile) => this._disposeTile(tile));
        this._tiles.clear();
        this._shownTiles.length = 0;
        this._candidates.length = 0;
        this._placement.clear();
        this._placement.changed = false;
        this._labelRenderer.setLabels([]);
        this._planet?.renderer?.requestRedraw();
    }
}
