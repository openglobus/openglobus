import { buildRuleDraws } from "../src/drape/ruleDraws";
import { decodeMVTFeatures } from "../src/tile/decodeMVTFeatures";
import { MVT_LINESTRING, MVT_POLYGON } from "../src/tile/VectorTile";
import { command, encodeTile, zigzag } from "./pbfWriter";

const lineTo = (x, y, dx, dy) => [command(1, 1), zigzag(x), zigzag(y), command(2, 1), zigzag(dx), zigzag(dy)];

const square = (x, y, size) => [
    command(1, 1),
    zigzag(x),
    zigzag(y),
    command(2, 3),
    zigzag(size),
    0,
    0,
    zigzag(size),
    zigzag(-size),
    0,
    command(7, 1)
];

/**
 * Vector tile with a motorway and a street in its north-west quarter, a border in its south-east one,
 * a lake in the north-west and a park in the south-east.
 */
export function encodeDrapeTile() {
    return encodeTile([
        {
            name: "transportation",
            extent: 4096,
            features: [
                { type: MVT_LINESTRING, properties: { class: "motorway" }, geometry: lineTo(200, 300, 600, 0) },
                { type: MVT_LINESTRING, properties: { class: "minor" }, geometry: lineTo(200, 500, 200, 100) }
            ]
        },
        {
            name: "boundary",
            extent: 4096,
            features: [
                {
                    type: MVT_LINESTRING,
                    properties: { admin_level: { uint: 2 } },
                    geometry: lineTo(3000, 3000, 400, 300)
                }
            ]
        },
        {
            name: "water",
            extent: 4096,
            features: [{ type: MVT_POLYGON, properties: { class: "lake" }, geometry: square(500, 500, 400) }]
        },
        {
            name: "park",
            extent: 4096,
            features: [
                { type: MVT_POLYGON, properties: { class: "nature_reserve" }, geometry: square(3000, 3000, 300) }
            ]
        }
    ]).buffer;
}

export const LINE_RULES = [
    {
        id: "road",
        layer: "transportation",
        color: "#ffffff",
        opacity: 0.5,
        width: {
            stops: [
                [8, 1],
                [10, 3]
            ]
        }
    },
    { id: "border", layer: "boundary", minZoom: 4, color: "#ff0000", width: 2, dash: [3, 2] }
];

export const FILL_RULES = [
    { id: "water", layer: "water", color: "#0000ff", opacity: 0.5 },
    { id: "park", layer: "park", maxZoom: 12, color: "#00ff00" }
];

/**
 * What the rules draw of the tile, as the layer makes it.
 */
export function createDrape(lineRules = LINE_RULES, fillRules = FILL_RULES, tileZoom = 8) {
    const decoded = decodeMVTFeatures(encodeDrapeTile(), {
        z: tileZoom,
        x: 0,
        y: 0,
        pointLayers: [],
        lineLayers: ["transportation", "boundary"],
        fillLayers: ["water", "park"]
    });

    return {
        fills: buildRuleDraws(fillRules, decoded.fillLayers, tileZoom),
        lines: buildRuleDraws(lineRules, decoded.lineLayers, tileZoom),
        vertexBuffers: null,
        indexBuffers: null,
        usedFrame: 0
    };
}

/**
 * Terrain tile with a flat grid: the points are their column, their row and zero, from the tile center.
 */
export function createSegment(z, x, y, gridSize = 4) {
    const side = gridSize + 1;
    const vertices = new Float64Array(side * side * 3);
    for (let row = 0; row < side; row++) {
        for (let col = 0; col < side; col++) {
            const i = (row * side + col) * 3;
            vertices[i] = col;
            vertices[i + 1] = row;
            vertices[i + 2] = 0;
        }
    }
    return {
        tileZoom: z,
        tileX: x,
        tileY: y,
        gridSize,
        renderVertices: vertices,
        _relativeCenter: { x: 1000, y: 2000, z: 3000 }
    };
}
