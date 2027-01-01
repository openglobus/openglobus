import { getMVTClassProperties } from "../tile/decodeMVTFeatures";
import type { IMVTDecodedGeometryLayer } from "../tile/decodeMVTFeatures";
import { MASK_WORDS } from "../tile/geometry";
import type { MVTProperties } from "../tile/VectorTile";
import type { MVTDrapeRule } from "./types";

/**
 * What a rule draws of a tile: the triangles of the features the rule takes.
 */
export interface IRuleDraw {
    /** Rule index in the rules of its kind. */
    rule: number;
    /** Mesh of the source layer, the indexes point into its vertices. */
    layer: IMVTDecodedGeometryLayer;
    /**
     * Triangles of the rule. Rules that take the same features share the array, so its GL buffer too:
     * a line and its casing are two rules with one filter.
     */
    indexes: Uint32Array;
    /** Cells of the tile the rule has geometry in, MASK_WORDS words. */
    mask: Uint32Array;
}

/**
 * Whether the rule may draw something of a tile of the zoom. A tile is drawn at its zoom and a bit
 * above it, the deepest tile of the source at all the zooms above.
 * @param {MVTDrapeRule} rule - Rule.
 * @param {number} tileZoom - Tile zoom.
 * @param {number} maxNativeZoom - Zoom of the deepest tiles of the source.
 * @returns {boolean} -
 */
export function isDrapeRuleTile(rule: MVTDrapeRule, tileZoom: number, maxNativeZoom: number): boolean {
    const min = rule.minZoom ?? -Infinity,
        max = rule.maxZoom ?? Infinity;
    return tileZoom <= Math.ceil(max) && (tileZoom >= Math.floor(min) - 1 || tileZoom >= maxNativeZoom);
}

/**
 * Makes the draws of the rules for the meshes of a tile. A rule filter is called once for a class
 * of features, that is for the features with the same properties.
 * @param {MVTDrapeRule[]} rules - Line or fill rules.
 * @param {IMVTDecodedGeometryLayer[]} layers - Line or polygon meshes of the tile.
 * @param {number} tileZoom - Tile zoom, given to the filters.
 * @param {number} maxNativeZoom - Zoom of the deepest tiles of the source.
 * @returns {IRuleDraw[]} - Draws in the rules order, without the rules that draw nothing of the tile.
 */
export function buildRuleDraws(
    rules: MVTDrapeRule[],
    layers: IMVTDecodedGeometryLayer[],
    tileZoom: number,
    maxNativeZoom: number = Infinity
): IRuleDraw[] {
    const res: IRuleDraw[] = [];

    if (!layers.length) {
        return res;
    }

    // Properties of the classes of a layer, shared by its rules
    const properties = new Map<IMVTDecodedGeometryLayer, MVTProperties[]>();

    // Draws by the layer and the classes taken
    const shared = new Map<string, IRuleDraw>();

    for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];

        if (!isDrapeRuleTile(rule, tileZoom, maxNativeZoom)) {
            continue;
        }

        let layer: IMVTDecodedGeometryLayer | null = null,
            layerIndex = 0;

        for (let i = 0; i < layers.length; i++) {
            if (layers[i].name === rule.layer) {
                layer = layers[i];
                layerIndex = i;
                break;
            }
        }

        if (!layer) {
            continue;
        }

        const classCount = layer.classIndexOffsets.length - 1;
        const offsets = layer.classIndexOffsets;

        let props = properties.get(layer);
        if (!props) {
            props = [];
            properties.set(layer, props);
        }

        const taken: number[] = [];
        let count = 0;

        for (let c = 0; c < classCount; c++) {
            if (rule.filter) {
                const p = props[c] || (props[c] = getMVTClassProperties(layer, c));
                if (!rule.filter(p, tileZoom)) {
                    continue;
                }
            }
            taken.push(c);
            count += offsets[c + 1] - offsets[c];
        }

        if (!count) {
            continue;
        }

        const key = layerIndex + ":" + (taken.length === classCount ? "*" : taken.join(","));

        let draw = shared.get(key);

        if (!draw) {
            let indexes: Uint32Array;
            const mask = new Uint32Array(MASK_WORDS);

            if (taken.length === classCount) {
                indexes = layer.indexes;
            } else {
                indexes = new Uint32Array(count);
                let k = 0;
                for (let i = 0; i < taken.length; i++) {
                    const c = taken[i];
                    indexes.set(layer.indexes.subarray(offsets[c], offsets[c + 1]), k);
                    k += offsets[c + 1] - offsets[c];
                }
            }

            for (let i = 0; i < taken.length; i++) {
                const m = taken[i] * MASK_WORDS;
                for (let w = 0; w < MASK_WORDS; w++) {
                    mask[w] |= layer.classMasks[m + w];
                }
            }

            draw = { rule: r, layer, indexes, mask };
            shared.set(key, draw);
        }

        res.push(draw.rule === r ? draw : { rule: r, layer, indexes: draw.indexes, mask: draw.mask });
    }

    return res;
}
