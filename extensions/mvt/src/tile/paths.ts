import { MVT_LINESTRING } from "./VectorTile";
import type { MVTValue, VectorTileFeature, VectorTileLayer } from "./VectorTile";

/**
 * Line features of a source layer as lines of points, for the labels that go along them: street names.
 *
 * Features with the same properties make a class, as in a geometry layer: a street is cut into features
 * where its ways meet, the lines of a class that share an end are joined back, so a name has a line
 * long enough to lie on. Class c has tags[classTagOffsets[c] .. classTagOffsets[c + 1]] as
 * [key, value, ...] indexes into keys and values, and the lines classLineOffsets[c] .. classLineOffsets[c + 1].
 * Line l has the points lineOffsets[l] .. lineOffsets[l + 1], each as x, y in points: across the tile,
 * 0..1 inside it. A line goes on into the tile buffer, out of that range.
 */
export interface IMVTDecodedPathLayer {
    name: string;
    keys: string[];
    /** Only the values the classes refer to. */
    values: MVTValue[];
    classTagOffsets: Uint32Array;
    classTags: Uint32Array;
    classLineOffsets: Uint32Array;
    lineOffsets: Uint32Array;
    points: Float32Array;
}

// Without the points that repeat the one before them
function cleanLine(line: number[]): number[] | null {
    const res: number[] = [];
    for (let i = 0; i + 1 < line.length; i += 2) {
        const n = res.length;
        if (!n || res[n - 2] !== line[i] || res[n - 1] !== line[i + 1]) {
            res.push(line[i], line[i + 1]);
        }
    }
    return res.length >= 4 ? res : null;
}

/**
 * Joins the lines that share an end point into longer ones. A line is turned around when it meets
 * the other one with the same end.
 * @param {number[][]} lines - Lines as x, y, x, y ...
 * @returns {number[][]} -
 */
export function mergeLines(lines: number[][]): number[][] {
    if (lines.length < 2) {
        return lines;
    }

    // Lines by their end points
    const ends = new Map<number, number[]>();
    const key = (x: number, y: number) => (x + 32768) * 65536 + (y + 32768);

    const add = (k: number, i: number) => {
        const list = ends.get(k);
        if (list) {
            list.push(i);
        } else {
            ends.set(k, [i]);
        }
    };

    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        add(key(l[0], l[1]), i);
        add(key(l[l.length - 2], l[l.length - 1]), i);
    }

    const used = new Uint8Array(lines.length);
    const res: number[][] = [];

    for (let i = 0; i < lines.length; i++) {
        if (used[i]) {
            continue;
        }

        used[i] = 1;

        let line = lines[i].slice();

        // Grows at its end, then at its start
        for (let side = 0; side < 2; side++) {
            for (;;) {
                const n = line.length;
                const x = side ? line[0] : line[n - 2],
                    y = side ? line[1] : line[n - 1];

                const list = ends.get(key(x, y));

                let next = -1;
                if (list) {
                    for (let j = 0; j < list.length; j++) {
                        if (!used[list[j]]) {
                            next = list[j];
                            break;
                        }
                    }
                }

                if (next === -1) {
                    break;
                }

                used[next] = 1;

                const l = lines[next];
                const m = l.length;
                const startsHere = l[0] === x && l[1] === y;

                if (side === 0) {
                    // After the end, without the common point
                    if (startsHere) {
                        for (let k = 2; k < m; k++) {
                            line.push(l[k]);
                        }
                    } else {
                        for (let k = m - 4; k >= 0; k -= 2) {
                            line.push(l[k], l[k + 1]);
                        }
                    }
                } else {
                    // Before the start
                    const head: number[] = [];
                    if (startsHere) {
                        for (let k = m - 2; k >= 2; k -= 2) {
                            head.push(l[k], l[k + 1]);
                        }
                    } else {
                        for (let k = 0; k < m - 2; k++) {
                            head.push(l[k]);
                        }
                    }
                    line = head.concat(line);
                }
            }
        }

        res.push(line);
    }

    return res;
}

/**
 * Reads the line features of the layer.
 * @param {VectorTileLayer} layer - Source layer.
 * @param {number[] | null} sameValue - Index of the first equal value for every value of the layer, if some repeat.
 * @returns {IMVTDecodedPathLayer | null} - Null when the layer has no lines.
 */
export function decodePathLayer(layer: VectorTileLayer, sameValue: number[] | null): IMVTDecodedPathLayer | null {
    // Features by their properties
    const classes = new Map<string, VectorTileFeature[]>();

    for (let i = 0; i < layer.length; i++) {
        const feature = layer.feature(i);
        if (feature.type === MVT_LINESTRING) {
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

    const scale = 1 / layer.extent;

    const valueIndexes = new Map<number, number>();
    const values: MVTValue[] = [];
    const classTagOffsets: number[] = [0];
    const classLineOffsets: number[] = [0];
    const lineOffsets: number[] = [0];
    const tags: number[] = [];
    const points: number[] = [];

    classes.forEach((features) => {
        let lines: number[][] = [];

        for (let i = 0; i < features.length; i++) {
            const parts = features[i].loadGeometry();
            for (let j = 0; j < parts.length; j++) {
                const line = cleanLine(parts[j]);
                if (line) {
                    lines.push(line);
                }
            }
        }

        if (!lines.length) {
            return;
        }

        lines = mergeLines(lines);

        const t = features[0]._tags;
        for (let j = 0; j < t.length; j += 2) {
            let v = valueIndexes.get(t[j + 1]);
            if (v === undefined) {
                v = values.push(layer._values[t[j + 1]]) - 1;
                valueIndexes.set(t[j + 1], v);
            }
            tags.push(t[j], v);
        }

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            for (let j = 0; j < line.length; j++) {
                points.push(line[j] * scale);
            }
            lineOffsets.push(points.length / 2);
        }

        classTagOffsets.push(tags.length);
        classLineOffsets.push(lineOffsets.length - 1);
    });

    if (lineOffsets.length < 2) {
        return null;
    }

    return {
        name: layer.name,
        keys: layer._keys,
        values,
        classTagOffsets: new Uint32Array(classTagOffsets),
        classTags: new Uint32Array(tags),
        classLineOffsets: new Uint32Array(classLineOffsets),
        lineOffsets: new Uint32Array(lineOffsets),
        points: new Float32Array(points)
    };
}
