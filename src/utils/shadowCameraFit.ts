import type { DepthCamera } from "../renderer/depthCamera/DepthCamera";
import type { Planet } from "../scene/Planet";
import type { PlanetCamera } from "../camera/PlanetCamera";
import type { Segment } from "../segment/Segment";
import type { CameraFootprint } from "./cameraFootprint";
import type { Ellipsoid } from "../ellipsoid/Ellipsoid";
import { Vec3 } from "../math/Vec3";
import { EPS12 } from "../math";

/**
 * How high above the footprint a caster may stand and still reach the shadow map.
 * Raising it is cheap. It only moves the camera sunward.
 */
const SHADOW_CASTER_RELIEF_FACTOR = 1.25;
const SHADOW_CASTER_HEIGHT_FACTOR = 0.25;
const MIN_SHADOW_CASTER_HEIGHT = 100;
const MAX_SHADOW_CASTER_HEIGHT = 10000;

/**
 * Controls shadow camera height snapping.
 * A value of 1 uses 128, 256, 512 m, etc., preventing small movements every frame.
 */
const SHADOW_CASTER_HEIGHT_STEPS = 1;

/**
 * Sun elevation of about 1 degree, the lowest the caster distance toward the Sun is computed for. Under it the
 * distance grows without bound.
 */
const MIN_SUN_ELEVATION_SIN = 0.0175;

/** Far plane margin past the deepest receiver. */
const SHADOW_RECEIVER_DEPTH_PADDING = 500;

/**
 * Extra border around the fitted bounds, in texels.
 * Keeps soft-shadow samples inside the map and prevents edge artifacts.
 */
const SHADOW_ORTHO_TEXEL_PADDING = 3;

/**
 * Snaps the fitted extent to four size levels per doubling.
 * Slack delays shrinking, preventing texel-grid movement and shadow shimmer.
 * See _quantizeOrthoTexelSize().
 */
const ORTHO_TEXEL_QUANTIZATION_STEPS = 4;
const ORTHO_TEXEL_QUANTIZATION_RATIO = Math.pow(2.0, 1.0 / ORTHO_TEXEL_QUANTIZATION_STEPS);
const ORTHO_TEXEL_RELEASE_SLACK = 0.15;

/** Smallest bounds padding and far-near gap, in world units. */
const MIN_SHADOW_ORTHO_SIZE = 1.0;

export interface ILightSpaceBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
}

export interface IOrthoBounds {
    left: number;
    right: number;
    bottom: number;
    top: number;
}

interface IReceivers {
    points: Vec3[];
    minHeight: number;
    maxHeight: number;
    nearDepth: number;
    farDepth: number;
    nearestDepth: number;
}

export interface IShadowCameraFitParams {
    /**
     * Adds proportional padding to each side of the fitted bounds.
     * 0.01 adds 1% per side. This keeps curved ground between the four
     * sampled screen corners inside the shadow map.
     */
    orthoMarginFactor?: number;

    /**
     * Height above the ground up to which anything casts onto the footprint, in meters. The terrain relief
     * raises it on its own. A caster that high stands height / sin(sun elevation) away toward the Sun, so
     * the low Sun pushes the shadow camera far back.
     */
    minCasterHeight?: number;

    /**
     * Aligns the fitted bounds to a texel grid fixed in the world, so that shadow edges stop crawling while
     * the camera moves. See _snapOrthographicBounds.
     */
    snapToTexelGrid?: boolean;

    /**
     * How the shadow rectangle is turned around the sun direction: along the local horizon under the
     * footprint, or along the world axes. The camera aims at the sun either way, only the roll changes.
     * Horizon aligned wastes less of the map, but then the rectangle turns as the camera moves and its
     * texel grid stops holding still. See getStableLightUp.
     */
    horizonAlignedLightUp?: boolean;

    /**
     * Turns the shadow rectangle with the view, so that the screen band lies along it and wastes less of the map.
     * The texel grid then holds still only while the view does not turn. Overrides horizonAlignedLightUp.
     */
    viewAlignedLightUp?: boolean;

    /**
     * Cuts the view to the depths the renderer saw the ground at in the last frame, see Renderer.depthRangeEnabled.
     * Without it the far rays of a low view reach the far mountains behind a near slope.
     */
    useDepthRange?: boolean;

    /**
     * Pads each side of the shadow map by the distance the camera travels in one frame, times this number.
     *
     * The fit always runs a frame behind the view, so while flying fast the ground right in front of the
     * camera can fall outside the map and lose its shadow - this is what covers it. In exchange the map size
     * follows the camera speed and the shadow edges start crawling, so it is off by default.
     */
    motionMarginFrames?: number;

    /**
     * Shadow depth bias, counted in shadow map texels so that it follows its resolution, plus a flat
     * offset in metres:
     *
     *     depthBiasWorld = texelWorldSize * depthBiasTexels + depthBiasOffset
     *
     * Too little and surfaces shadow themselves, too much and the shadow comes away from the foot of its
     * caster by depthBiasWorld * cos(sunElevation). The shader adds a slope term of its own, also
     * counted in texels, see SHADOW_MAP_SLOPE_DEPTH_BIAS.
     */
    depthBiasTexels?: number;
    depthBiasOffset?: number;
}

/** Last fit measurements, for readouts and debugging. */
export interface IShadowCameraFitStats {
    /** Shadow texel size in world units, the way ShadowManager measures it. */
    texelWorldSize: number;
    footprintRadius: number;
    /** Height range of the terrain the fit covers. */
    minHeight: number;
    maxHeight: number;
    casterHeight: number;
    /** Main camera displacement since the previous fit, in world units. */
    cameraStep: number;
    orthoWidth: number;
    orthoHeight: number;
    orthoBounds: IOrthoBounds;
    near: number;
    far: number;
    /** View depths of the terrain the fit covers. */
    nearDepth: number;
    farDepth: number;
}

/** Share by which the seen depths of the last frame are widened, for the view having moved since. */
const DEPTH_RANGE_MARGIN = 0.25;

/** Cosine of the largest camera turn since the last frame the seen depths still hold for. */
const MAX_DEPTH_RANGE_TURN_COS = Math.cos(1.0 * (Math.PI / 180.0));

const _seenRange = [0.0, 0.0];
const _depthRange = [0.0, 0.0];

/** Below it the view axis runs too close along the sunlight to turn the shadow rectangle by. */
const MIN_VIEW_ALIGNED_LENGTH2 = 0.01;

function projPerp(vector: Vec3, axis: Vec3): Vec3 {
    return vector.sub(axis.scaleTo(vector.dot(axis)));
}

/**
 * Fallback seed for the light space up vector, for when
 * the preferred one turns out to be parallel to the light.
 */
function getLeastAlignedAxis(direction: Vec3): Vec3 {
    let x = Math.abs(direction.x);
    let y = Math.abs(direction.y);
    let z = Math.abs(direction.z);

    if (x <= y && x <= z) {
        return Vec3.UNIT_X;
    }

    return y <= z ? Vec3.UNIT_Y : Vec3.UNIT_Z;
}

/**
 * Up vector of the light space basis, that is, how the shadow rectangle
 * is turned around the sun direction.
 */
function getStableLightUp(center: Vec3, ellipsoid: Ellipsoid, lightDirection: Vec3, horizonAligned: boolean): Vec3 {
    let seed = horizonAligned ? ellipsoid.getSurfaceNormal3v(center) : Vec3.NORTH;
    let projected = projPerp(seed, lightDirection);

    if (projected.length2() <= EPS12) {
        projected = projPerp(getLeastAlignedAxis(lightDirection), lightDirection);
    }

    return projected.normalize();
}

const DEPTH_BUCKETS_PER_OCTAVE = 8;
const DEPTH_BUCKETS = 26 * DEPTH_BUCKETS_PER_OCTAVE;

/** Widens the terrain height range of a slice, in world units. */
const SHELL_HEIGHT_PADDING = 10;

const _depthHeights = {
    strategy: null as Planet["quadTreeStrategy"] | null,
    version: -1,
    viewProjection: new Float64Array(16),
    min: new Float64Array(DEPTH_BUCKETS),
    max: new Float64Array(DEPTH_BUCKETS),
    near: Infinity,
    far: -Infinity
};

function getDepthBucket(depth: number): number {
    return depth > 1.0 ? Math.min(Math.floor(Math.log2(depth) * DEPTH_BUCKETS_PER_OCTAVE), DEPTH_BUCKETS - 1) : 0;
}

const _heightRange = [0.0, 0.0];
const _upperHit = [0.0, 0.0];
const _lowerHit = [0.0, 0.0];
const _span = [0.0, 0.0];
/** Geocentric radius of the ellipsoid surface in the direction of a point. */
function getSurfaceRadius(ellipsoid: Ellipsoid, x: number, y: number, z: number): number {
    let a = ellipsoid.equatorialSize;
    let b = ellipsoid.polarSize;
    let sin2 = (z * z) / (x * x + y * y + z * z);

    return (a * b) / Math.sqrt(b * b * (1.0 - sin2) + a * a * sin2);
}

function isSameMatrix(stored: Float64Array, matrix: ArrayLike<number>): boolean {
    for (let i = 0; i < 16; i++) {
        if (stored[i] !== matrix[i]) {
            return false;
        }
    }

    return true;
}

/** How far below the polar radius the horizon occluder sits, in world units. */
const HORIZON_OCCLUDER_DEPTH = 12000;

/** Most blocks along a side of a segment its vertices are gathered into for heights and screen rows. */
const SEGMENT_BLOCKS = 4;

/**
 * Whether a sphere is hidden from the eye behind a ball of the given radius around the planet center: it lies
 * beyond the horizon plane and inside the cone of the horizon.
 */
function isBelowHorizon(eye: Vec3, occluderRadius: number, center: Vec3, radius: number): boolean {
    let eyeDistance = eye.length();

    if (!(eyeDistance > occluderRadius)) {
        return false;
    }

    let towardEye = (center.x * eye.x + center.y * eye.y + center.z * eye.z) / eyeDistance;

    if (towardEye + radius >= (occluderRadius * occluderRadius) / eyeDistance) {
        return false;
    }

    let dx = center.x - eye.x;
    let dy = center.y - eye.y;
    let dz = center.z - eye.z;
    let distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (!(distance > radius)) {
        return false;
    }

    let fromAxis = Math.acos(Math.min(1.0, (eyeDistance - towardEye) / distance));

    return fromAxis + Math.asin(radius / distance) < Math.asin(occluderRadius / eyeDistance);
}

/** Whether the line of sight from the eye to a point passes through a ball of the given radius around the planet center. */
function isPointBelowHorizon(eye: Vec3, occluderRadius: number, x: number, y: number, z: number): boolean {
    let vx = x - eye.x;
    let vy = y - eye.y;
    let vz = z - eye.z;
    let s = -(eye.x * vx + eye.y * vy + eye.z * vz) / (vx * vx + vy * vy + vz * vz);

    if (!(s > 0.0 && s < 1.0)) {
        return false;
    }

    let cx = eye.x + vx * s;
    let cy = eye.y + vy * s;
    let cz = eye.z + vz * s;

    return cx * cx + cy * cy + cz * cz < occluderRadius * occluderRadius;
}

interface ISegmentBlocks {
    vertices: Float64Array | null;
    size: number;
    /** Block corner points on the ellipsoid surface, x, y, z each. */
    corners: Float64Array;
    /** Min and max height of the vertices of each block. */
    heights: Float64Array;
    min: number;
    max: number;
}

const _segmentBlocks = new WeakMap<Segment, ISegmentBlocks>();

/**
 * The vertices a segment is drawn with, gathered into blocks: the block corners dropped to the surface, and the
 * height range of each block. Kept until the vertices change. Without vertices one block spans the corners of the
 * segment and its geocentric radius range.
 */
function getSegmentBlocks(segment: Segment, ellipsoid: Ellipsoid): ISegmentBlocks {
    let vertices = segment.renderVertices;
    let gridSize = segment.gridSize;
    let size = gridSize + 1;

    if (!vertices || vertices.length < size * size * 3) {
        vertices = null;
    }

    let blocks = _segmentBlocks.get(segment);

    if (blocks && vertices && blocks.vertices === vertices) {
        return blocks;
    }

    if (!vertices) {
        let corners = [segment._sw, segment._nw, segment._se, segment._ne];
        let surface = new Float64Array(12);
        let minHeight = Infinity;
        let maxHeight = -Infinity;

        for (let i = 0; i < 4; i++) {
            let c = corners[i];
            let length = c.length();
            let radius = getSurfaceRadius(ellipsoid, c.x, c.y, c.z);
            let scale = length > 0.0 ? radius / length : 0.0;

            surface[i * 3] = c.x * scale;
            surface[i * 3 + 1] = c.y * scale;
            surface[i * 3 + 2] = c.z * scale;

            if (segment.maxTerrainRadius > 0.0) {
                minHeight = Math.min(minHeight, segment.minTerrainRadius - radius);
                maxHeight = Math.max(maxHeight, segment.maxTerrainRadius - radius);
            }
        }

        if (!(minHeight <= maxHeight)) {
            minHeight = maxHeight = 0.0;
        }

        return {
            vertices: null,
            size: 2,
            corners: surface,
            heights: new Float64Array([minHeight, maxHeight]),
            min: minHeight,
            max: maxHeight
        };
    }

    let step = Math.ceil(gridSize / SEGMENT_BLOCKS);
    let count = Math.ceil(gridSize / step);
    let rtc = segment._relativeCenter;
    let heights = new Float64Array(count * count * 2);
    let corners = new Float64Array((count + 1) * (count + 1) * 3);

    heights.fill(Infinity);

    for (let k = 0; k < count * count; k++) {
        heights[k * 2 + 1] = -Infinity;
    }

    for (let i = 0; i < size; i++) {
        for (let j = 0; j < size; j++) {
            let v = (i * size + j) * 3;
            let x = vertices[v] + rtc.x;
            let y = vertices[v + 1] + rtc.y;
            let z = vertices[v + 2] + rtc.z;
            let length = Math.sqrt(x * x + y * y + z * z);
            let radius = getSurfaceRadius(ellipsoid, x, y, z);
            let height = length - radius;

            if (i % step === 0 || i === gridSize) {
                if (j % step === 0 || j === gridSize) {
                    let c = (Math.ceil(i / step) * (count + 1) + Math.ceil(j / step)) * 3;
                    let scale = radius / length;

                    corners[c] = x * scale;
                    corners[c + 1] = y * scale;
                    corners[c + 2] = z * scale;
                }
            }

            for (let bi = Math.max(0, Math.ceil(i / step) - 1); bi <= Math.min(count - 1, Math.floor(i / step)); bi++) {
                for (
                    let bj = Math.max(0, Math.ceil(j / step) - 1);
                    bj <= Math.min(count - 1, Math.floor(j / step));
                    bj++
                ) {
                    let b = (bi * count + bj) * 2;

                    heights[b] = Math.min(heights[b], height);
                    heights[b + 1] = Math.max(heights[b + 1], height);
                }
            }
        }
    }

    let min = Infinity;
    let max = -Infinity;

    for (let k = 0; k < count * count; k++) {
        min = Math.min(min, heights[k * 2]);
        max = Math.max(max, heights[k * 2 + 1]);
    }

    blocks = { vertices, size: count + 1, corners, heights, min, max };
    _segmentBlocks.set(segment, blocks);

    return blocks;
}

const _box = {
    x: new Float64Array(8),
    y: new Float64Array(8),
    w: new Float64Array(8),
    depth: new Float64Array(8),
    outcode: new Uint8Array(8)
};

/** Least clip w a point in front of the camera has. */
const MIN_CLIP_W = 1e-6;

/** Faces of a box whose bottom corners are points 0 to 3 and top corners 4 to 7, in the same order. */
const BOX_FACES = [
    [0, 1, 3, 2],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [1, 3, 7, 5],
    [3, 2, 6, 7],
    [2, 0, 4, 6]
];

let _polygon = new Float64Array(4 * 16);
let _clipped = new Float64Array(4 * 16);
const _clipDepth = [0.0, 0.0];

function getPlaneDistance(plane: number, x: number, y: number, w: number): number {
    switch (plane) {
        case 0:
            return w - MIN_CLIP_W;
        case 1:
            return w + x;
        case 2:
            return w - x;
        case 3:
            return w + y;
        default:
            return w - y;
    }
}

function addClipDepth(depth: number): void {
    _clipDepth[0] = Math.min(_clipDepth[0], depth);
    _clipDepth[1] = Math.max(_clipDepth[1], depth);
}

/** Clips a face of the box to the view frustum and adds the view depth extent of what is left. */
function addClippedFace(face: number[]): void {
    let count = face.length;

    for (let i = 0; i < count; i++) {
        let k = face[i];

        _polygon[i * 4] = _box.x[k];
        _polygon[i * 4 + 1] = _box.y[k];
        _polygon[i * 4 + 2] = _box.w[k];
        _polygon[i * 4 + 3] = _box.depth[k];
    }

    for (let plane = 0; plane < 5 && count; plane++) {
        let next = 0;

        for (let i = 0; i < count; i++) {
            let j = (i + 1) % count;
            let a = i * 4;
            let b = j * 4;
            let da = getPlaneDistance(plane, _polygon[a], _polygon[a + 1], _polygon[a + 2]);
            let db = getPlaneDistance(plane, _polygon[b], _polygon[b + 1], _polygon[b + 2]);

            if (da >= 0.0) {
                for (let c = 0; c < 4; c++) {
                    _clipped[next * 4 + c] = _polygon[a + c];
                }
                next++;
            }

            if (da >= 0.0 !== db >= 0.0) {
                let t = da / (da - db);

                for (let c = 0; c < 4; c++) {
                    _clipped[next * 4 + c] = _polygon[a + c] + (_polygon[b + c] - _polygon[a + c]) * t;
                }
                next++;
            }
        }

        let swap = _polygon;
        _polygon = _clipped;
        _clipped = swap;
        count = next;
    }

    for (let i = 0; i < count; i++) {
        addClipDepth(_polygon[i * 4 + 3]);
    }
}

/**
 * View depth extent of the box between four surface points raised to two heights, clipped to the view frustum,
 * into _clipDepth. False when nothing of it is in the frustum or it is hidden behind the horizon.
 */
function getBoxDepthRange(
    pv: ArrayLike<number>,
    eye: Vec3,
    forward: Vec3,
    occluderRadius: number,
    corners: Float64Array,
    indices: number[],
    minHeight: number,
    maxHeight: number
): boolean {
    let box = _box;
    let hidden = 0;

    for (let i = 0; i < 4; i++) {
        let c = indices[i] * 3;
        let sx = corners[c];
        let sy = corners[c + 1];
        let sz = corners[c + 2];
        let radius = Math.sqrt(sx * sx + sy * sy + sz * sz);

        for (let j = 0; j < 2; j++) {
            let scale = (radius + (j === 0 ? minHeight : maxHeight)) / radius;
            let x = sx * scale;
            let y = sy * scale;
            let z = sz * scale;
            let k = i + j * 4;
            let cx = pv[0] * x + pv[4] * y + pv[8] * z + pv[12];
            let cy = pv[1] * x + pv[5] * y + pv[9] * z + pv[13];
            let cw = pv[3] * x + pv[7] * y + pv[11] * z + pv[15];

            box.x[k] = cx;
            box.y[k] = cy;
            box.w[k] = cw;
            box.depth[k] = (x - eye.x) * forward.x + (y - eye.y) * forward.y + (z - eye.z) * forward.z;
            box.outcode[k] =
                (cw < MIN_CLIP_W ? 1 : 0) |
                (cx < -cw ? 2 : 0) |
                (cx > cw ? 4 : 0) |
                (cy < -cw ? 8 : 0) |
                (cy > cw ? 16 : 0);

            if (j === 1 && occluderRadius > 0.0 && isPointBelowHorizon(eye, occluderRadius, x, y, z)) {
                hidden++;
            }
        }
    }

    if (hidden === 4) {
        return false;
    }

    let crossing = 0;
    let outside = 31;

    for (let k = 0; k < 8; k++) {
        crossing |= box.outcode[k];
        outside &= box.outcode[k];
    }

    if (outside) {
        return false;
    }

    _clipDepth[0] = Infinity;
    _clipDepth[1] = -Infinity;

    if (crossing) {
        for (let i = 0; i < BOX_FACES.length; i++) {
            addClippedFace(BOX_FACES[i]);
        }
    } else {
        for (let k = 0; k < 8; k++) {
            addClipDepth(box.depth[k]);
        }
    }

    return _clipDepth[0] <= _clipDepth[1];
}

const _blockCorners = [0, 0, 0, 0];

/** Depth buckets a segment must span to be split into its blocks. */
const SPLIT_SEGMENT_BUCKETS = 3;

/**
 * Adds a height range to the depth buckets covered by the box between four block corners raised to it.
 * Returns the number of buckets, 0 when the box is out of view.
 */
function addBoxHeights(
    camera: PlanetCamera,
    pv: ArrayLike<number>,
    occluderRadius: number,
    corners: Float64Array,
    minHeight: number,
    maxHeight: number,
    table: typeof _depthHeights,
    add: boolean
): number {
    if (!getBoxDepthRange(pv, camera.eye, camera._f, occluderRadius, corners, _blockCorners, minHeight, maxHeight)) {
        return 0;
    }

    let first = getDepthBucket(_clipDepth[0]);
    let last = getDepthBucket(_clipDepth[1]);

    if (add) {
        for (let k = first; k <= last; k++) {
            table.min[k] = Math.min(table.min[k], minHeight);
            table.max[k] = Math.max(table.max[k], maxHeight);
        }

        table.near = Math.min(table.near, _clipDepth[0]);
        table.far = Math.max(table.far, _clipDepth[1]);
    }

    return last - first + 1;
}

/**
 * Adds the height range of a segment to the depth buckets its box covers, or, when it spans more than a few
 * of them, the ranges of its blocks. The minimum is lowered by how far the flat triangles between the vertices sink
 * below the surface, and the maximum raised by how far the surface bulges between the box corners.
 */
function addSegmentHeights(
    segment: Segment,
    camera: PlanetCamera,
    pv: ArrayLike<number>,
    occluderRadius: number,
    table: typeof _depthHeights
): void {
    let ellipsoid = camera.planet.ellipsoid;
    let blocks = getSegmentBlocks(segment, ellipsoid);
    let size = blocks.size;
    let blockCount = size - 1;
    let diagonal = segment._sw.distance(segment._ne);
    let cell = diagonal / (blocks.vertices ? segment.gridSize : 1);
    let sag = (cell * cell) / (8.0 * ellipsoid.polarSize);
    let tileBulge = (diagonal * diagonal) / (8.0 * ellipsoid.polarSize);
    let blockBulge = tileBulge / (blockCount * blockCount);

    _blockCorners[0] = 0;
    _blockCorners[1] = blockCount;
    _blockCorners[2] = blockCount * size;
    _blockCorners[3] = size * size - 1;

    let buckets = addBoxHeights(
        camera,
        pv,
        occluderRadius,
        blocks.corners,
        blocks.min - sag,
        blocks.max + tileBulge,
        table,
        false
    );

    if (!buckets) {
        return;
    }

    if (blockCount === 1 || buckets <= SPLIT_SEGMENT_BUCKETS) {
        addBoxHeights(
            camera,
            pv,
            occluderRadius,
            blocks.corners,
            blocks.min - sag,
            blocks.max + tileBulge,
            table,
            true
        );
        return;
    }

    for (let i = 0; i < blockCount; i++) {
        for (let j = 0; j < blockCount; j++) {
            let b = (i * blockCount + j) * 2;

            _blockCorners[0] = i * size + j;
            _blockCorners[1] = i * size + j + 1;
            _blockCorners[2] = (i + 1) * size + j;
            _blockCorners[3] = (i + 1) * size + j + 1;

            addBoxHeights(
                camera,
                pv,
                occluderRadius,
                blocks.corners,
                blocks.heights[b] - sag,
                blocks.heights[b + 1] + blockBulge,
                table,
                true
            );
        }
    }
}

/**
 * Height ranges of the terrain above the horizon, gathered into buckets by the view depth it is at. Taken once per
 * collected frame and camera view.
 */
function getDepthHeights(camera: PlanetCamera): typeof _depthHeights {
    let planet = camera.planet;
    let qts = planet.quadTreeStrategy;
    let table = _depthHeights;
    let pv = camera.frustums[0].projectionViewMatrix._m;

    if (
        table.strategy === qts &&
        table.version === qts.renderedNodesVersion &&
        isSameMatrix(table.viewProjection, pv)
    ) {
        return table;
    }

    table.strategy = qts;
    table.version = qts.renderedNodesVersion;
    table.viewProjection.set(pv);
    table.min.fill(Infinity);
    table.max.fill(-Infinity);
    table.near = Infinity;
    table.far = -Infinity;

    let nodes = qts._renderedNodes;
    let occluderRadius = camera.isOrthographic ? 0.0 : planet.ellipsoid.polarSize - HORIZON_OCCLUDER_DEPTH;

    for (let i = 0; i < nodes.length; i++) {
        let segment = nodes[i].segment;

        if (
            occluderRadius > 0.0 &&
            isBelowHorizon(camera.eye, occluderRadius, segment.bsphere.center, segment.bsphere.radius)
        ) {
            continue;
        }

        addSegmentHeights(segment, camera, pv, occluderRadius, table);
    }

    return table;
}

function getBucketHeightRange(table: typeof _depthHeights, first: number, last: number, out: number[]): boolean {
    let min = Infinity;
    let max = -Infinity;

    for (let k = first; k <= last; k++) {
        min = Math.min(min, table.min[k]);
        max = Math.max(max, table.max[k]);
    }

    out[0] = min;
    out[1] = max;

    return min <= max;
}

/**
 * Height range of the rendered terrain seen between two view depths, into out as [min, max]. The range of the whole
 * view stands in when no terrain is known between them.
 */
function getSliceHeightRange(camera: PlanetCamera, nearDepth: number, farDepth: number, out: number[]): boolean {
    let table = getDepthHeights(camera);

    return (
        getBucketHeightRange(table, getDepthBucket(nearDepth), getDepthBucket(farDepth), out) ||
        getBucketHeightRange(table, 0, DEPTH_BUCKETS - 1, out)
    );
}

const _ray = {
    orthographic: false,
    width: 0,
    height: 0,
    eye: new Vec3(),
    right: new Vec3(),
    up: new Vec3(),
    forward: new Vec3(),
    scaleX: 0.0,
    scaleY: 0.0,
    shiftX: 0.0,
    shiftY: 0.0,
    origin: new Vec3(),
    direction: new Vec3()
};

/** Takes the camera basis and projection the view rays are built from. */
function setRayCamera(camera: PlanetCamera): void {
    let ray = _ray;
    let frustum = camera.frustums[0];

    ray.orthographic = camera.isOrthographic;
    ray.width = camera.width;
    ray.height = camera.height;
    ray.eye.copy(camera.eye);
    ray.right.copy(camera._r);
    ray.up.copy(camera._u);
    ray.forward.copy(camera._f);

    if (ray.orthographic) {
        ray.scaleX = 0.5 * (frustum.right - frustum.left);
        ray.scaleY = 0.5 * (frustum.top - frustum.bottom);
        ray.shiftX = ray.shiftY = 0.0;
    } else {
        let p = frustum.projectionMatrix._m;

        ray.scaleX = 1.0 / p[0];
        ray.scaleY = 1.0 / p[5];
        ray.shiftX = p[8] / p[0];
        ray.shiftY = p[9] / p[5];
    }
}

/** Sets the view ray through a screen point, not normalized. */
function setRay(x: number, y: number): void {
    let ray = _ray;
    let dx = ((2.0 * x) / ray.width - 1.0) * ray.scaleX + ray.shiftX;
    let dy = (1.0 - (2.0 * y) / ray.height) * ray.scaleY + ray.shiftY;
    let { eye, right, up, forward } = ray;

    if (ray.orthographic) {
        ray.origin.set(
            eye.x + right.x * dx + up.x * dy,
            eye.y + right.y * dx + up.y * dy,
            eye.z + right.z * dx + up.z * dy
        );
        ray.direction.copy(forward);
    } else {
        ray.origin.copy(eye);
        ray.direction.set(
            forward.x + right.x * dx + up.x * dy,
            forward.y + right.y * dx + up.y * dy,
            forward.z + right.z * dx + up.z * dy
        );
    }
}

const _pointPool: Vec3[] = [];
const _receiverPoints: Vec3[] = [];

/** Rays of the slice are cut to these view depths. Along a view ray the ray parameter is the view depth. */
let _nearDepth = 0.0;
let _farDepth = Infinity;
let _nearestReceiverDepth = Infinity;

function addPoint(x: number, y: number, z: number, depth: number, points: Vec3[]): void {
    let point = _pointPool[points.length] || (_pointPool[points.length] = new Vec3());

    points.push(point.set(x, y, z));
    _nearestReceiverDepth = Math.min(_nearestReceiverDepth, depth);
}

/** Adds the point of the current ray at a ray parameter. */
function addRayPoint(t: number, points: Vec3[]): void {
    let { origin, direction } = _ray;

    addPoint(origin.x + direction.x * t, origin.y + direction.y * t, origin.z + direction.z * t, t, points);
}

/** Ray parameters where the current ray enters and leaves the ellipsoid raised by height, into out. */
function hitShell(ellipsoid: Ellipsoid, height: number, out: number[]): boolean {
    let a = ellipsoid.equatorialSize + height;
    let b = ellipsoid.polarSize + height;
    let { origin, direction } = _ray;
    let ox = origin.x / a;
    let oy = origin.y / a;
    let oz = origin.z / b;
    let dx = direction.x / a;
    let dy = direction.y / a;
    let dz = direction.z / b;
    let qa = dx * dx + dy * dy + dz * dz;
    let qb = ox * dx + oy * dy + oz * dz;
    let qc = ox * ox + oy * oy + oz * oz - 1.0;
    let disc = qb * qb - qa * qc;

    if (disc < 0.0) {
        return false;
    }

    let s = Math.sqrt(disc);

    out[0] = (-qb - s) / qa;
    out[1] = (-qb + s) / qa;

    return out[1] > 0.0;
}

/** Clamps a parameter of the current ray to the slice depths, or -1 when past them. */
function clampRayT(t: number): number {
    return t > _farDepth ? -1.0 : Math.max(t, _nearDepth);
}

/**
 * The part of the current ray, inside the slice, where it can meet terrain between minHeight and maxHeight: from
 * where it enters the upper shell to where it reaches the lower one, or leaves the upper one. Into out as
 * [start, end]. False when there is no such part.
 */
function getShellSpan(ellipsoid: Ellipsoid, minHeight: number, maxHeight: number, out: number[]): boolean {
    if (!hitShell(ellipsoid, maxHeight, _upperHit)) {
        return false;
    }

    let start = Math.max(_upperHit[0], 0.0);
    let end = _upperHit[1];

    if (hitShell(ellipsoid, minHeight, _lowerHit)) {
        if (_lowerHit[0] > start) {
            end = _lowerHit[0];
        } else if (_lowerHit[1] > start) {
            start = _lowerHit[1];
        }
    }

    out[0] = Math.max(start, _nearDepth);
    out[1] = Math.min(end, _farDepth);

    return out[1] > out[0];
}

function addShellSpan(
    ellipsoid: Ellipsoid,
    x: number,
    y: number,
    minHeight: number,
    maxHeight: number,
    points: Vec3[]
): void {
    setRay(x, y);

    if (getShellSpan(ellipsoid, minHeight, maxHeight, _span)) {
        addRayPoint(_span[0], points);
        addRayPoint(_span[1], points);
    }
}

/** Adds the point where the current ray touches, or comes nearest to, the ellipsoid raised by height. */
function addShellTouch(ellipsoid: Ellipsoid, height: number, points: Vec3[]): void {
    let a = ellipsoid.equatorialSize + height;
    let b = ellipsoid.polarSize + height;
    let { origin, direction } = _ray;
    let dx = direction.x / a;
    let dy = direction.y / a;
    let dz = direction.z / b;
    let t = -((origin.x / a) * dx + (origin.y / a) * dy + (origin.z / b) * dz) / (dx * dx + dy * dy + dz * dz);

    if (t > 0.0) {
        t = clampRayT(t);

        if (t > 0.0) {
            addRayPoint(t, points);
        }
    }
}

const _rayStart = { origin: new Vec3(), direction: new Vec3() };
const _tangents = [0.0, 0.0];

/**
 * Shares of the way along the screen segment from (x0, y0) to (x1, y1) where the view ray touches the ellipsoid
 * raised by height, into _tangents. Along the segment the ray origin or direction moves linearly, so the
 * discriminant of the ray hit is quadratic in the share.
 */
function getShellTangents(
    ellipsoid: Ellipsoid,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    height: number
): number {
    let a = ellipsoid.equatorialSize + height;
    let b = ellipsoid.polarSize + height;
    let start = _rayStart;

    setRay(x0, y0);
    start.origin.set(_ray.origin.x / a, _ray.origin.y / a, _ray.origin.z / b);
    start.direction.set(_ray.direction.x / a, _ray.direction.y / a, _ray.direction.z / b);
    setRay(x1, y1);

    let o0 = start.origin;
    let d0 = start.direction;
    let ox = _ray.origin.x / a - o0.x;
    let oy = _ray.origin.y / a - o0.y;
    let oz = _ray.origin.z / b - o0.z;
    let dx = _ray.direction.x / a - d0.x;
    let dy = _ray.direction.y / a - d0.y;
    let dz = _ray.direction.z / b - d0.z;

    let a0 = d0.dot(d0);
    let a1 = 2.0 * (d0.x * dx + d0.y * dy + d0.z * dz);
    let a2 = dx * dx + dy * dy + dz * dz;
    let b0 = o0.dot(d0);
    let b1 = o0.x * dx + o0.y * dy + o0.z * dz + ox * d0.x + oy * d0.y + oz * d0.z;
    let c0 = o0.dot(o0) - 1.0;
    let c1 = 2.0 * (o0.x * ox + o0.y * oy + o0.z * oz);
    let c2 = ox * ox + oy * oy + oz * oz;

    let qa = b1 * b1 - (a2 * c0 + a1 * c1 + a0 * c2);
    let qb = 2.0 * b0 * b1 - (a1 * c0 + a0 * c1);
    let qc = b0 * b0 - a0 * c0;
    let count = 0;

    if (Math.abs(qa) > EPS12 * Math.max(Math.abs(qb), Math.abs(qc))) {
        let disc = qb * qb - 4.0 * qa * qc;

        if (disc >= 0.0) {
            let s = Math.sqrt(disc);
            let r0 = (-qb - s) / (2.0 * qa);
            let r1 = (-qb + s) / (2.0 * qa);

            if (r0 > 0.0 && r0 < 1.0) {
                _tangents[count++] = r0;
            }

            if (r1 > 0.0 && r1 < 1.0 && r1 !== r0) {
                _tangents[count++] = r1;
            }
        }
    } else if (Math.abs(qb) > 0.0) {
        let r = -qc / qb;

        if (r > 0.0 && r < 1.0) {
            _tangents[count++] = r;
        }
    }

    return count;
}

/**
 * Adds, where a ray of the screen segment touches one of the shells, the touch point and the span of the ray there:
 * the spans jump at those rays, from ending on the lower shell to leaving the upper one.
 */
function addShellTangents(
    ellipsoid: Ellipsoid,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    minHeight: number,
    maxHeight: number,
    points: Vec3[]
): void {
    for (let i = 0; i < 2; i++) {
        let height = i === 0 ? minHeight : maxHeight;
        let count = getShellTangents(ellipsoid, x0, y0, x1, y1, height);

        for (let j = 0; j < count; j++) {
            let r = _tangents[j];

            addShellSpan(ellipsoid, x0 + (x1 - x0) * r, y0 + (y1 - y0) * r, minHeight, maxHeight, points);
            addShellTouch(ellipsoid, height, points);

            if (hitShell(ellipsoid, maxHeight, _upperHit)) {
                let t = clampRayT(_upperHit[1]);

                if (t > 0.0) {
                    addRayPoint(t, points);
                }
            }
        }
    }
}

/** Point of the view ray through a screen point at a view depth. */
function setRayPoint(x: number, y: number, depth: number, out: Vec3): void {
    setRay(x, y);

    let { origin, direction } = _ray;

    out.set(origin.x + direction.x * depth, origin.y + direction.y * depth, origin.z + direction.z * depth);
}

const _capStart = new Vec3();
const _capEnd = new Vec3();
const _capRoots = [0.0, 0.0];

/** Whether a point lies between the ellipsoids raised by minHeight and maxHeight. */
function isInShell(ellipsoid: Ellipsoid, minHeight: number, maxHeight: number, p: Vec3): boolean {
    let xy = p.x * p.x + p.y * p.y;
    let z = p.z * p.z;
    let ua = ellipsoid.equatorialSize + maxHeight;
    let ub = ellipsoid.polarSize + maxHeight;
    let la = ellipsoid.equatorialSize + minHeight;
    let lb = ellipsoid.polarSize + minHeight;

    return xy / (ua * ua) + z / (ub * ub) <= 1.0 && xy / (la * la) + z / (lb * lb) >= 1.0;
}

/** Shares of the way from p0 to p1 where the segment crosses the ellipsoid raised by height, into _capRoots. */
function getSegmentShellHits(ellipsoid: Ellipsoid, height: number, p0: Vec3, p1: Vec3): number {
    let a = ellipsoid.equatorialSize + height;
    let b = ellipsoid.polarSize + height;
    let ox = p0.x / a;
    let oy = p0.y / a;
    let oz = p0.z / b;
    let dx = (p1.x - p0.x) / a;
    let dy = (p1.y - p0.y) / a;
    let dz = (p1.z - p0.z) / b;
    let qa = dx * dx + dy * dy + dz * dz;
    let qb = ox * dx + oy * dy + oz * dz;
    let qc = ox * ox + oy * oy + oz * oz - 1.0;
    let disc = qb * qb - qa * qc;
    let count = 0;

    if (qa > 0.0 && disc >= 0.0) {
        let s = Math.sqrt(disc);
        let r0 = (-qb - s) / qa;
        let r1 = (-qb + s) / qa;

        if (r0 >= 0.0 && r0 <= 1.0) {
            _capRoots[count++] = r0;
        }

        if (r1 >= 0.0 && r1 <= 1.0 && r1 !== r0) {
            _capRoots[count++] = r1;
        }
    }

    return count;
}

/**
 * Adds the part, between the shells, of the line from screen point (x0, y0) to (x1, y1) on the plane at a view
 * depth: its ends inside the shells and where it crosses them.
 */
function addCapLine(
    ellipsoid: Ellipsoid,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    depth: number,
    minHeight: number,
    maxHeight: number,
    points: Vec3[]
): void {
    setRayPoint(x0, y0, depth, _capStart);
    setRayPoint(x1, y1, depth, _capEnd);

    if (isInShell(ellipsoid, minHeight, maxHeight, _capStart)) {
        addPoint(_capStart.x, _capStart.y, _capStart.z, depth, points);
    }

    if (isInShell(ellipsoid, minHeight, maxHeight, _capEnd)) {
        addPoint(_capEnd.x, _capEnd.y, _capEnd.z, depth, points);
    }

    for (let i = 0; i < 2; i++) {
        let count = getSegmentShellHits(ellipsoid, i === 0 ? minHeight : maxHeight, _capStart, _capEnd);

        for (let j = 0; j < count; j++) {
            let r = _capRoots[j];

            addPoint(
                _capStart.x + (_capEnd.x - _capStart.x) * r,
                _capStart.y + (_capEnd.y - _capStart.y) * r,
                _capStart.z + (_capEnd.z - _capStart.z) * r,
                depth,
                points
            );
        }
    }
}

/** Rays along each side of the screen rectangle. */
const EDGE_RAYS = 4;

/** Lines across each cap of the slice, each way. */
const CAP_LINES = 5;

/**
 * Points whose light space box holds all the terrain in the slice of the view between two view depths, given its
 * height range: the view rays along the screen sides cut to where they run between the two height shells inside
 * the slice, and the lines across the slice caps cut to the shells. The nearest view depth among them goes to
 * _nearestReceiverDepth.
 */
function getSliceReceiverPoints(
    camera: PlanetCamera,
    screenLeft: number,
    screenRight: number,
    screenTop: number,
    screenBottom: number,
    minHeight: number,
    maxHeight: number,
    nearDepth: number,
    farDepth: number
): Vec3[] {
    let ellipsoid = camera.planet.ellipsoid;
    let points = _receiverPoints;
    let xs = [screenLeft, screenRight, screenRight, screenLeft];
    let ys = [screenTop, screenTop, screenBottom, screenBottom];

    points.length = 0;
    _nearDepth = nearDepth;
    _farDepth = farDepth;
    _nearestReceiverDepth = Infinity;
    setRayCamera(camera);

    for (let i = 0; i < 4; i++) {
        let x0 = xs[i];
        let y0 = ys[i];
        let x1 = xs[(i + 1) % 4];
        let y1 = ys[(i + 1) % 4];

        for (let j = 0; j < EDGE_RAYS; j++) {
            let r = j / EDGE_RAYS;
            addShellSpan(ellipsoid, x0 + (x1 - x0) * r, y0 + (y1 - y0) * r, minHeight, maxHeight, points);
        }

        addShellTangents(ellipsoid, x0, y0, x1, y1, minHeight, maxHeight, points);
    }

    addShellSpan(
        ellipsoid,
        (screenLeft + screenRight) * 0.5,
        (screenTop + screenBottom) * 0.5,
        minHeight,
        maxHeight,
        points
    );

    for (let i = 0; i < 2; i++) {
        let depth = i === 0 ? nearDepth : farDepth;

        if (!(depth > 0.0) || !Number.isFinite(depth)) {
            continue;
        }

        for (let j = 0; j < CAP_LINES; j++) {
            let r = j / (CAP_LINES - 1);
            let x = screenLeft + (screenRight - screenLeft) * r;
            let y = screenTop + (screenBottom - screenTop) * r;

            addCapLine(ellipsoid, x, screenTop, x, screenBottom, depth, minHeight, maxHeight, points);
            addCapLine(ellipsoid, screenLeft, y, screenRight, y, depth, minHeight, maxHeight, points);
        }
    }

    return points;
}

function getLightSpaceBounds(origin: Vec3, right: Vec3, up: Vec3, forward: Vec3, points: Vec3[]): ILightSpaceBounds {
    let bounds: ILightSpaceBounds = {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity
    };

    for (let i = 0; i < points.length; i++) {
        let px = points[i].x - origin.x;
        let py = points[i].y - origin.y;
        let pz = points[i].z - origin.z;
        let x = px * right.x + py * right.y + pz * right.z;
        let y = px * up.x + py * up.y + pz * up.z;
        let z = px * forward.x + py * forward.y + pz * forward.z;

        bounds.minX = Math.min(bounds.minX, x);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxY = Math.max(bounds.maxY, y);
        bounds.minZ = Math.min(bounds.minZ, z);
        bounds.maxZ = Math.max(bounds.maxZ, z);
    }

    return bounds;
}

function getCentroid(points: Vec3[]): Vec3 {
    let center = new Vec3();

    for (let i = 0; i < points.length; i++) {
        center.addA(points[i]);
    }

    return center.scale(1.0 / points.length);
}

function isFittableBounds(bounds: IOrthoBounds): boolean {
    return (
        Number.isFinite(bounds.left) &&
        Number.isFinite(bounds.right) &&
        Number.isFinite(bounds.bottom) &&
        Number.isFinite(bounds.top) &&
        bounds.right > bounds.left &&
        bounds.top > bounds.bottom
    );
}

function quantizeUp(value: number, stepsPerOctave: number): number {
    if (!(value > 0.0)) {
        return 0.0;
    }

    return Math.pow(2.0, Math.ceil(Math.log2(value) * stepsPerOctave) / stepsPerOctave);
}

/**
 * Places and sizes an orthographic depth camera over a camera footprint, so that the shadow map covers the
 * ground the main camera sees, and everything that casts onto it, at the tightest texel the footprint allows.
 *
 * The fit holds state between frames - the texel grid step and the camera displacement - so one instance
 * belongs to one depth camera.
 */
export class ShadowCameraFit {
    public orthoMarginFactor: number;
    public minCasterHeight: number;
    public snapToTexelGrid: boolean;
    public horizonAlignedLightUp: boolean;
    public viewAlignedLightUp: boolean;
    public useDepthRange: boolean;
    public motionMarginFrames: number;
    public depthBiasTexels: number;
    public depthBiasOffset: number;

    public readonly stats: IShadowCameraFitStats;

    /** Nearest view depth of the terrain getTexelSize() measured, Infinity when it found none. */
    public nearestReceiverDepth: number;

    protected _lastCameraEye: Vec3;
    protected _cameraStep: number;

    protected _orthoTexelSizeX: number;
    protected _orthoTexelSizeY: number;

    constructor(params: IShadowCameraFitParams = {}) {
        this.orthoMarginFactor = params.orthoMarginFactor ?? 0.01;
        this.minCasterHeight = params.minCasterHeight ?? 20000;
        this.snapToTexelGrid = params.snapToTexelGrid ?? true;
        this.horizonAlignedLightUp = params.horizonAlignedLightUp ?? false;
        this.viewAlignedLightUp = params.viewAlignedLightUp ?? false;
        this.useDepthRange = params.useDepthRange ?? true;
        this.motionMarginFrames = params.motionMarginFrames ?? 0.0;
        this.depthBiasTexels = params.depthBiasTexels ?? 1.0;
        this.depthBiasOffset = params.depthBiasOffset ?? 0;

        this.stats = {
            texelWorldSize: 0.0,
            footprintRadius: 0.0,
            minHeight: 0.0,
            maxHeight: 0.0,
            casterHeight: 0.0,
            cameraStep: 0.0,
            orthoWidth: 0.0,
            orthoHeight: 0.0,
            orthoBounds: { left: 0.0, right: 0.0, bottom: 0.0, top: 0.0 },
            near: 0.0,
            far: 0.0,
            nearDepth: 0.0,
            farDepth: 0.0
        };

        this.nearestReceiverDepth = Infinity;

        this._lastCameraEye = new Vec3();
        this._cameraStep = 0.0;
        this._orthoTexelSizeX = 0.0;
        this._orthoTexelSizeY = 0.0;
    }

    /** Drops the state carried between frames, for a camera that has been teleported. */
    public reset(): void {
        this._lastCameraEye.set(0.0, 0.0, 0.0);
        this._cameraStep = 0.0;
        this._orthoTexelSizeX = 0.0;
        this._orthoTexelSizeY = 0.0;
    }

    /**
     * Places the depth camera over the terrain the view sees between two view depths, and sets its orthographic
     * projection and depth biases.
     *
     * @param {DepthCamera} depthCamera - Orthographic depth camera to fit.
     * @param {CameraFootprint} footprint - Footprint of the main camera this frame; its screen rectangle is covered.
     * @param {Vec3} sunPos - Sun position.
     * @param {number} [nearDepth=0] - Nearest view depth to cover.
     * @param {number} [farDepth=Infinity] - Farthest view depth to cover.
     * @returns {boolean} - False when the footprint is incomplete or no terrain is seen between the depths.
     */
    public fit(
        depthCamera: DepthCamera,
        footprint: CameraFootprint,
        sunPos: Vec3,
        nearDepth: number = 0.0,
        farDepth: number = Infinity
    ): boolean {
        let camera = footprint.camera;

        if (!footprint.isValid || !camera || !depthCamera.initialized) {
            return false;
        }

        let receivers = this._getReceivers(footprint, nearDepth, farDepth);

        if (!receivers.points.length) {
            return false;
        }

        let shadowCamera = depthCamera.camera;
        let textureWidth = depthCamera.framebuffer.width;
        let textureHeight = depthCamera.framebuffer.height;

        this._cameraStep = this._lastCameraEye.isZero() ? 0.0 : camera.eye.distance(this._lastCameraEye);
        this._lastCameraEye.copy(camera.eye);

        let center = getCentroid(receivers.points);
        let lightDirection = sunPos.normal().scale(-1.0);
        let lightUp = this._getLightUp(footprint, lightDirection);

        // 1. Aim the camera along the sunlight. Only the roll is a choice here, the eye is placed in step 4.
        shadowCamera.set(center.sub(lightDirection), center, lightUp);

        let forward = shadowCamera.getForward();
        let right = shadowCamera.getRight();
        let up = shadowCamera.getUp();

        // 2. Box the terrain the view sees, along the camera axes.
        let bounds = getLightSpaceBounds(center, right, up, forward, receivers.points);

        // 3. Pad that box and round it onto the world texel grid.
        let orthoBounds = this._snapOrthographicBounds(
            this._expandOrthographicBounds(bounds, textureWidth, textureHeight),
            right,
            up,
            center,
            textureWidth,
            textureHeight
        );

        if (!isFittableBounds(orthoBounds)) {
            return false;
        }

        // 4. Move the eye sunward, until the whole caster volume stands in front of the near plane. Along
        // forward only, so the box stays exactly as it was fitted.
        let casterHeight = Math.max(
            this._getCasterHeight(camera.planet, footprint.radius, receivers.maxHeight - receivers.minHeight),
            this.minCasterHeight
        );
        let sinElevation = Math.max(
            -camera.planet.ellipsoid.getSurfaceNormal3v(center).dot(forward),
            MIN_SUN_ELEVATION_SIN
        );
        let near = depthCamera.near;
        let eyeOffset = bounds.minZ - casterHeight / sinElevation - near;
        let eye = center.add(forward.scaleTo(eyeOffset));

        // 5. Push the far plane past the deepest receiver.
        let far = Math.max(near + MIN_SHADOW_ORTHO_SIZE, bounds.maxZ + SHADOW_RECEIVER_DEPTH_PADDING - eyeOffset);

        // 6. Apply, then hand the depth pass its biases.
        shadowCamera.set(eye, eye.add(forward), lightUp);
        shadowCamera.frustum.setOrthoProjection(
            orthoBounds.left,
            orthoBounds.right,
            orthoBounds.bottom,
            orthoBounds.top,
            near,
            far
        );
        shadowCamera.update();

        this._updateDepthBiases(depthCamera, orthoBounds, textureWidth);

        let stats = this.stats;

        stats.footprintRadius = footprint.radius;
        stats.minHeight = receivers.minHeight;
        stats.maxHeight = receivers.maxHeight;
        stats.casterHeight = casterHeight;
        stats.cameraStep = this._cameraStep;
        stats.orthoWidth = orthoBounds.right - orthoBounds.left;
        stats.orthoHeight = orthoBounds.top - orthoBounds.bottom;
        stats.orthoBounds = orthoBounds;
        stats.near = near;
        stats.far = far;
        stats.nearDepth = receivers.nearDepth;
        stats.farDepth = receivers.farDepth;

        return true;
    }

    /**
     * Shadow texel size, in world units, fit() would give the terrain between two view depths, before the texel grid
     * rounding, and 0 when there is none. Leaves the nearest view depth of that terrain in nearestReceiverDepth.
     * Changes nothing else.
     */
    public getTexelSize(
        footprint: CameraFootprint,
        sunPos: Vec3,
        resolution: number,
        nearDepth: number = 0.0,
        farDepth: number = Infinity
    ): number {
        let receivers = this._getReceivers(footprint, nearDepth, farDepth);

        this.nearestReceiverDepth = receivers.nearestDepth;

        if (!receivers.points.length) {
            return 0.0;
        }

        let forward = sunPos.normal().scale(-1.0);
        let up = this._getLightUp(footprint, forward);
        let bounds = this._expandOrthographicBounds(
            getLightSpaceBounds(footprint.center, forward.cross(up), up, forward, receivers.points),
            resolution,
            resolution
        );

        return Math.max(bounds.right - bounds.left, bounds.top - bounds.bottom) / resolution;
    }

    /**
     * View depths the terrain of the view can be at: those of the rendered tiles in view, cut to the depths the
     * renderer saw the geometry at in the last frame. Into out as [near, far]; false when none are known.
     */
    public getViewDepthRange(camera: PlanetCamera, out: number[]): boolean {
        let table = getDepthHeights(camera);
        let near = table.near;
        let far = table.far;
        let known = near <= far;

        if (this._getSeenDepthRange(camera, _seenRange)) {
            if (!known || (_seenRange[0] < far && _seenRange[1] > near)) {
                near = known ? Math.max(near, _seenRange[0]) : _seenRange[0];
                far = known ? Math.min(far, _seenRange[1]) : _seenRange[1];
                known = true;
            }
        }

        if (!known) {
            return false;
        }

        out[0] = Math.max(near, 0.0);
        out[1] = far;

        return far > out[0];
    }

    /**
     * Up axis of the shadow rectangle. Turned with the view, it runs along the view depth, so that a slice of the
     * view lies along the rectangle whatever the camera roll, or along the screen up when the view looks along the
     * sunlight.
     */
    protected _getLightUp(footprint: CameraFootprint, lightDirection: Vec3): Vec3 {
        let camera = footprint.camera;

        if (this.viewAlignedLightUp && camera) {
            let along = projPerp(camera.getForward(), lightDirection);

            if (along.length2() <= MIN_VIEW_ALIGNED_LENGTH2) {
                along = projPerp(camera.getUp(), lightDirection);
            }

            if (along.length2() > MIN_VIEW_ALIGNED_LENGTH2) {
                return along.normalize();
            }
        }

        return getStableLightUp(footprint.center, footprint.ellipsoid!, lightDirection, this.horizonAlignedLightUp);
    }

    /**
     * Nearest and farthest view depth the geometry was drawn at in the last frame, widened by how much the camera
     * moved since. False when the renderer did not read them, or the camera turned too much.
     */
    protected _getSeenDepthRange(camera: PlanetCamera, out: number[]): boolean {
        let renderer = camera.planet.renderer;

        if (!this.useDepthRange || !renderer) {
            return false;
        }

        if (renderer.depthRangeForward.dot(camera.getForward()) < MAX_DEPTH_RANGE_TURN_COS) {
            return false;
        }

        if (!renderer.getDepthRange(out)) {
            return false;
        }

        let step = renderer.depthRangeEye.distance(camera.eye);
        out[0] = Math.max(out[0] * (1.0 - DEPTH_RANGE_MARGIN) - step, 0.0);
        out[1] = out[1] * (1.0 + DEPTH_RANGE_MARGIN) + step;

        return true;
    }

    /** The terrain seen between two view depths: its height range, and the points the bounds are fitted to. */
    protected _getReceivers(footprint: CameraFootprint, nearDepth: number, farDepth: number): IReceivers {
        let camera = footprint.camera!;
        let near = nearDepth;
        let far = farDepth;

        if (this.getViewDepthRange(camera, _depthRange)) {
            near = Math.max(near, _depthRange[0]);
            far = Math.min(far, _depthRange[1]);
        }

        if (!(far > near)) {
            _receiverPoints.length = 0;
            return {
                points: _receiverPoints,
                minHeight: 0.0,
                maxHeight: 0.0,
                nearDepth,
                farDepth,
                nearestDepth: Infinity
            };
        }

        if (!getSliceHeightRange(camera, near, far, _heightRange)) {
            _heightRange[0] = _heightRange[1] = 0.0;
        }

        let minHeight = _heightRange[0];
        let maxHeight = _heightRange[1];
        let points = getSliceReceiverPoints(
            camera,
            footprint.screenMargin,
            camera.width - footprint.screenMargin,
            footprint.screenTop,
            footprint.screenBottom,
            minHeight - SHELL_HEIGHT_PADDING,
            maxHeight + SHELL_HEIGHT_PADDING,
            near,
            far
        );

        return { points, minHeight, maxHeight, nearDepth: near, farDepth: far, nearestDepth: _nearestReceiverDepth };
    }

    /**
     * Returns the caster height, rounded to a coarse step. It decides where the shadow camera stands, and a
     * camera that jumps every time the terrain range is revised makes the whole map blink.
     */
    protected _getCasterHeight(planet: Planet, footprintRadius: number, terrainRelief: number): number {
        let height = Math.max(
            footprintRadius * SHADOW_CASTER_HEIGHT_FACTOR * (planet._heightFactor || 1.0),
            terrainRelief * SHADOW_CASTER_RELIEF_FACTOR
        );
        let clamped = Math.min(MAX_SHADOW_CASTER_HEIGHT, Math.max(MIN_SHADOW_CASTER_HEIGHT, height));

        return Math.min(MAX_SHADOW_CASTER_HEIGHT, quantizeUp(clamped, SHADOW_CASTER_HEIGHT_STEPS));
    }

    protected _expandOrthographicBounds(
        bounds: ILightSpaceBounds,
        textureWidth: number,
        textureHeight: number
    ): IOrthoBounds {
        let width = bounds.maxX - bounds.minX;
        let height = bounds.maxY - bounds.minY;
        let motionPadding = this._cameraStep * this.motionMarginFrames;
        let paddingX = Math.max(
            width * this.orthoMarginFactor + (width / textureWidth) * SHADOW_ORTHO_TEXEL_PADDING + motionPadding,
            MIN_SHADOW_ORTHO_SIZE
        );
        let paddingY = Math.max(
            height * this.orthoMarginFactor + (height / textureHeight) * SHADOW_ORTHO_TEXEL_PADDING + motionPadding,
            MIN_SHADOW_ORTHO_SIZE
        );

        return {
            left: bounds.minX - paddingX,
            right: bounds.maxX + paddingX,
            bottom: bounds.minY - paddingY,
            top: bounds.maxY + paddingY
        };
    }

    /**
     * Returns the texel size to fit the extent onto, keeping the previous one while it is still large enough.
     */
    protected _quantizeOrthoTexelSize(extent: number, resolution: number, prevTexelSize: number): number {
        let texelSize = extent / resolution;

        if (!Number.isFinite(texelSize) || texelSize <= 0.0) {
            return 0.0;
        }

        let releaseBelow = prevTexelSize / (ORTHO_TEXEL_QUANTIZATION_RATIO * (1.0 + ORTHO_TEXEL_RELEASE_SLACK));

        if (prevTexelSize > 0.0 && texelSize <= prevTexelSize && texelSize > releaseBelow) {
            return prevTexelSize;
        }

        return quantizeUp(texelSize, ORTHO_TEXEL_QUANTIZATION_STEPS);
    }

    protected _snapOrthographicBounds(
        bounds: IOrthoBounds,
        right: Vec3,
        up: Vec3,
        anchor: Vec3,
        resolutionX: number,
        resolutionY: number
    ): IOrthoBounds {
        if (!this.snapToTexelGrid) {
            return bounds;
        }

        let texelSizeX = this._quantizeOrthoTexelSize(bounds.right - bounds.left, resolutionX, this._orthoTexelSizeX);
        let texelSizeY = this._quantizeOrthoTexelSize(bounds.top - bounds.bottom, resolutionY, this._orthoTexelSizeY);

        if (texelSizeX <= 0.0 || texelSizeY <= 0.0) {
            return bounds;
        }

        this._orthoTexelSizeX = texelSizeX;
        this._orthoTexelSizeY = texelSizeY;

        let width = texelSizeX * resolutionX;
        let height = texelSizeY * resolutionY;
        let anchorX = anchor.dot(right);
        let anchorY = anchor.dot(up);
        let centerX = (bounds.left + bounds.right) * 0.5;
        let centerY = (bounds.bottom + bounds.top) * 0.5;
        let left = Math.floor((anchorX + centerX - width * 0.5) / texelSizeX) * texelSizeX - anchorX;
        let bottom = Math.floor((anchorY + centerY - height * 0.5) / texelSizeY) * texelSizeY - anchorY;

        return {
            left,
            right: left + width,
            bottom,
            top: bottom + height
        };
    }

    protected _updateDepthBiases(depthCamera: DepthCamera, orthoBounds: IOrthoBounds, textureWidth: number): void {
        let texelWorldSize =
            Math.max(orthoBounds.right - orthoBounds.left, orthoBounds.top - orthoBounds.bottom) / textureWidth;

        this.stats.texelWorldSize = texelWorldSize;

        depthCamera.depthBiasWorld = texelWorldSize * this.depthBiasTexels + this.depthBiasOffset;
    }
}
