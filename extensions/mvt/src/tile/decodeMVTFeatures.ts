import {
    addLine,
    addPolygon,
    FILL_VERTEX_BYTES,
    GEOMETRY_EXTENT,
    LINE_VERTEX_BYTES,
    MASK_WORDS,
    MeshWriter
} from "./geometry";
import { decodePathLayer } from "./paths";
import type { IMVTDecodedPathLayer } from "./paths";
import { MVT_LINESTRING, MVT_POINT, MVT_POLYGON, tileCoordinatesToLonLat, VectorTile } from "./VectorTile";
import type { IMVTLonLat, MVTProperties, MVTValue, VectorTileFeature, VectorTileLayer } from "./VectorTile";

export interface IMVTDecodeRequest {
    z: number;
    x: number;
    y: number;
    /** Source layers to read point features from. */
    pointLayers: string[];
    /** Source layers to make line meshes of. */
    lineLayers?: string[];
    /** Source layers to make polygon meshes of. */
    fillLayers?: string[];
    /** Source layers to read line features from, as lines of points for the labels along them. */
    pathLayers?: string[];
}

/**
 * Point features of a source layer in typed arrays, so they move between threads without copying.
 * Feature i has tags[tagOffsets[i] .. tagOffsets[i + 1]] as [key, value, ...] indexes into keys and values,
 * and points [pointOffsets[i] .. pointOffsets[i + 1]], each point as [lon, lat, u, v] in points,
 * where u, v are the tile-relative position in [0, 1).
 */
export interface IMVTDecodedPointLayer {
    name: string;
    keys: string[];
    /** Only the values the features refer to. */
    values: MVTValue[];
    /** Feature index in the source layer. */
    order: Uint32Array;
    tagOffsets: Uint32Array;
    tags: Uint32Array;
    pointOffsets: Uint32Array;
    points: Float64Array;
}

/**
 * Mesh of the line or of the polygon features of a source layer, in typed arrays.
 *
 * Features with the same properties make a class: a rule filter is asked once for a class, and the triangles
 * of a class are in a row, so a rule draws the classes it takes. Class c has
 * tags[classTagOffsets[c] .. classTagOffsets[c + 1]] as [key, value, ...] indexes into keys and values,
 * the triangles indexes[classIndexOffsets[c] .. classIndexOffsets[c + 1]], and MASK_WORDS words
 * of classMasks from c * MASK_WORDS: the cells of the tile it has geometry in.
 */
export interface IMVTDecodedGeometryLayer {
    name: string;
    keys: string[];
    /** Only the values the classes refer to. */
    values: MVTValue[];
    classTagOffsets: Uint32Array;
    classTags: Uint32Array;
    classIndexOffsets: Uint32Array;
    classMasks: Uint32Array;
    /** Vertices, see LINE_VERTEX_BYTES and FILL_VERTEX_BYTES of the geometry module. */
    vertices: ArrayBuffer;
    vertexCount: number;
    indexes: Uint32Array;
}

export interface IMVTDecodedTile {
    pointLayers: IMVTDecodedPointLayer[];
    lineLayers: IMVTDecodedGeometryLayer[];
    fillLayers: IMVTDecodedGeometryLayer[];
    pathLayers: IMVTDecodedPathLayer[];
}

// Index of the first equal value for every value, null when all the values are different
function getFirstIndexes(values: MVTValue[]): number[] | null {
    const first = new Map<string, number>();
    let res: number[] | null = null;
    for (let i = 0; i < values.length; i++) {
        const key = typeof values[i] + values[i];
        const f = first.get(key);
        if (f === undefined) {
            first.set(key, i);
        } else {
            if (!res) {
                res = values.map((v, j) => j);
            }
            res[i] = f;
        }
    }
    return res;
}

function decodeGeometryLayer(layer: VectorTileLayer, isLine: boolean): IMVTDecodedGeometryLayer | null {
    const type = isLine ? MVT_LINESTRING : MVT_POLYGON;

    // An encoder may write the same value twice, features of a class then have different value indexes
    const sameValue = getFirstIndexes(layer._values);

    // Features by their properties
    const classes = new Map<string, VectorTileFeature[]>();

    for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (feature.type === type) {
            const t = feature._tags;
            if (sameValue) {
                for (let j = 1; j < t.length; j += 2) {
                    t[j] = sameValue[t[j]];
                }
            }
            const key = t.join(",");
            const list = classes.get(key);
            if (list) {
                list.push(feature);
            } else {
                classes.set(key, [feature]);
            }
        }
    }

    if (!classes.size) {
        return null;
    }

    const mesh = new MeshWriter(isLine ? LINE_VERTEX_BYTES : FILL_VERTEX_BYTES);
    const scale = GEOMETRY_EXTENT / layer.extent;

    const valueIndexes = new Map<number, number>();
    const values: MVTValue[] = [];
    const classTagOffsets = new Uint32Array(classes.size + 1);
    const classIndexOffsets = new Uint32Array(classes.size + 1);
    const classMasks = new Uint32Array(classes.size * MASK_WORDS);
    const tags: number[] = [];

    let c = 0;

    classes.forEach((features) => {
        const t = features[0]._tags;
        for (let j = 0; j < t.length; j += 2) {
            let v = valueIndexes.get(t[j + 1]);
            if (v === undefined) {
                v = values.push(layer._values[t[j + 1]]) - 1;
                valueIndexes.set(t[j + 1], v);
            }
            tags.push(t[j], v);
        }

        for (let i = 0; i < features.length; i++) {
            const parts = features[i].loadGeometry();
            if (isLine) {
                for (let j = 0; j < parts.length; j++) {
                    addLine(mesh, parts[j], scale, classMasks, c * MASK_WORDS);
                }
            } else {
                addPolygon(mesh, parts, scale, classMasks, c * MASK_WORDS);
            }
        }

        c++;
        classTagOffsets[c] = tags.length;
        classIndexOffsets[c] = mesh.indexCount;
    });

    if (!mesh.indexCount) {
        return null;
    }

    return {
        name: layer.name,
        keys: layer._keys,
        values,
        classTagOffsets,
        classTags: new Uint32Array(tags),
        classIndexOffsets,
        classMasks,
        vertices: mesh.getVertices(),
        vertexCount: mesh.vertexCount,
        indexes: mesh.getIndexes()
    };
}

/**
 * Decodes the point features of the requested layers. Only points inside the tile are kept,
 * the ones in the tile buffer belong to the neighbour tiles.
 * @param {ArrayBuffer} data - Tile data (pbf).
 * @param {IMVTDecodeRequest} request - Tile index and layers to read.
 * @returns {IMVTDecodedTile} -
 */
export function decodeMVTFeatures(data: ArrayBuffer, request: IMVTDecodeRequest): IMVTDecodedTile {
    const res: IMVTDecodedTile = { pointLayers: [], lineLayers: [], fillLayers: [], pathLayers: [] };

    const lineLayers = request.lineLayers || [],
        fillLayers = request.fillLayers || [],
        pathLayers = request.pathLayers || [];

    if (
        !data.byteLength ||
        !(request.pointLayers.length || lineLayers.length || fillLayers.length || pathLayers.length)
    ) {
        return res;
    }

    const vt = new VectorTile(data);
    const ll: IMVTLonLat = { lon: 0, lat: 0 };

    for (let l = 0; l < lineLayers.length; l++) {
        const layer = vt.layers.get(lineLayers[l]);
        const decoded = layer && decodeGeometryLayer(layer, true);
        if (decoded) {
            res.lineLayers.push(decoded);
        }
    }

    for (let l = 0; l < fillLayers.length; l++) {
        const layer = vt.layers.get(fillLayers[l]);
        const decoded = layer && decodeGeometryLayer(layer, false);
        if (decoded) {
            res.fillLayers.push(decoded);
        }
    }

    for (let l = 0; l < pathLayers.length; l++) {
        const layer = vt.layers.get(pathLayers[l]);
        const decoded = layer && decodePathLayer(layer, getFirstIndexes(layer._values));
        if (decoded) {
            res.pathLayers.push(decoded);
        }
    }

    for (let l = 0; l < request.pointLayers.length; l++) {
        const layer = vt.layers.get(request.pointLayers[l]);

        if (!layer) {
            continue;
        }

        const extent = layer.extent;
        const valueIndexes = new Map<number, number>();
        const values: MVTValue[] = [];
        const order: number[] = [];
        const tagOffsets: number[] = [0];
        const tags: number[] = [];
        const pointOffsets: number[] = [0];
        const points: number[] = [];

        for (let i = 0; i < layer.length; i++) {
            const feature = layer.feature(i);

            if (feature.type !== MVT_POINT) {
                continue;
            }

            const start = points.length;
            const parts = feature.loadGeometry();

            for (let j = 0; j < parts.length; j++) {
                const px = parts[j][0],
                    py = parts[j][1];
                if (px >= 0 && py >= 0 && px < extent && py < extent) {
                    tileCoordinatesToLonLat(px, py, extent, request.x, request.y, request.z, ll);
                    points.push(ll.lon, ll.lat, px / extent, py / extent);
                }
            }

            if (points.length === start) {
                continue;
            }

            const t = feature._tags;
            for (let j = 0; j < t.length; j += 2) {
                let v = valueIndexes.get(t[j + 1]);
                if (v === undefined) {
                    v = values.push(layer._values[t[j + 1]]) - 1;
                    valueIndexes.set(t[j + 1], v);
                }
                tags.push(t[j], v);
            }

            order.push(i);
            tagOffsets.push(tags.length);
            pointOffsets.push(points.length / 4);
        }

        if (order.length) {
            res.pointLayers.push({
                name: layer.name,
                keys: layer._keys,
                values,
                order: new Uint32Array(order),
                tagOffsets: new Uint32Array(tagOffsets),
                tags: new Uint32Array(tags),
                pointOffsets: new Uint32Array(pointOffsets),
                points: new Float64Array(points)
            });
        }
    }

    return res;
}

/**
 * Returns the buffers of the decoded tile to transfer between threads.
 * @param {IMVTDecodedTile} tile - Decoded tile.
 * @returns {ArrayBuffer[]} -
 */
export function getMVTDecodedTransferables(tile: IMVTDecodedTile): ArrayBuffer[] {
    const res: ArrayBuffer[] = [];
    for (let i = 0; i < tile.pointLayers.length; i++) {
        const l = tile.pointLayers[i];
        res.push(
            l.order.buffer as ArrayBuffer,
            l.tagOffsets.buffer as ArrayBuffer,
            l.tags.buffer as ArrayBuffer,
            l.pointOffsets.buffer as ArrayBuffer,
            l.points.buffer as ArrayBuffer
        );
    }
    const geometry = tile.lineLayers.concat(tile.fillLayers);
    for (let i = 0; i < geometry.length; i++) {
        const l = geometry[i];
        res.push(
            l.classTagOffsets.buffer as ArrayBuffer,
            l.classTags.buffer as ArrayBuffer,
            l.classIndexOffsets.buffer as ArrayBuffer,
            l.classMasks.buffer as ArrayBuffer,
            l.vertices,
            l.indexes.buffer as ArrayBuffer
        );
    }
    const paths = tile.pathLayers || [];
    for (let i = 0; i < paths.length; i++) {
        const l = paths[i];
        res.push(
            l.classTagOffsets.buffer as ArrayBuffer,
            l.classTags.buffer as ArrayBuffer,
            l.classLineOffsets.buffer as ArrayBuffer,
            l.lineOffsets.buffer as ArrayBuffer,
            l.points.buffer as ArrayBuffer
        );
    }
    return res;
}

/**
 * Makes the properties object of the features of a class.
 * @param {IMVTDecodedGeometryLayer | IMVTDecodedPathLayer} layer - Decoded layer.
 * @param {number} index - Class index.
 * @returns {MVTProperties} -
 */
export function getMVTClassProperties(
    layer: IMVTDecodedGeometryLayer | IMVTDecodedPathLayer,
    index: number
): MVTProperties {
    const props: MVTProperties = {};
    const { keys, values, classTags } = layer;
    for (let i = layer.classTagOffsets[index], end = layer.classTagOffsets[index + 1]; i < end; i += 2) {
        props[keys[classTags[i]]] = values[classTags[i + 1]];
    }
    return props;
}

/**
 * Makes the properties object of a decoded feature.
 * @param {IMVTDecodedPointLayer} layer - Decoded layer.
 * @param {number} index - Feature index in the decoded layer.
 * @returns {MVTProperties} -
 */
export function getMVTDecodedProperties(layer: IMVTDecodedPointLayer, index: number): MVTProperties {
    const props: MVTProperties = {};
    const { keys, values, tags } = layer;
    for (let i = layer.tagOffsets[index], end = layer.tagOffsets[index + 1]; i < end; i += 2) {
        props[keys[tags[i]]] = values[tags[i + 1]];
    }
    return props;
}
