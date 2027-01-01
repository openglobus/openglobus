import { decodeMVTFeatures, getMVTClassProperties, getMVTDecodedTransferables } from "../src/tile/decodeMVTFeatures";
import { mergeLines } from "../src/tile/paths";
import { MVT_LINESTRING, MVT_POINT } from "../src/tile/VectorTile";
import { command, encodeTile, zigzag } from "./pbfWriter";

// A line of the points, as the geometry of a feature
const line = (...points) => {
    const g = [command(1, 1), zigzag(points[0][0]), zigzag(points[0][1]), command(2, points.length - 1)];
    for (let i = 1; i < points.length; i++) {
        g.push(zigzag(points[i][0] - points[i - 1][0]), zigzag(points[i][1] - points[i - 1][1]));
    }
    return g;
};

const street = (name, cls, ...points) => ({
    type: MVT_LINESTRING,
    properties: { name, class: cls },
    geometry: line(...points)
});

const request = { z: 14, x: 0, y: 0, pointLayers: [], pathLayers: ["transportation_name"] };

const linesOf = (layer, c) => {
    const res = [];
    for (let l = layer.classLineOffsets[c]; l < layer.classLineOffsets[c + 1]; l++) {
        res.push(Array.from(layer.points.slice(layer.lineOffsets[l] * 2, layer.lineOffsets[l + 1] * 2)));
    }
    return res;
};

describe("mergeLines", () => {
    test("joins the lines that share an end", () => {
        expect(
            mergeLines([
                [0, 0, 10, 0],
                [10, 0, 20, 5]
            ])
        ).toEqual([[0, 0, 10, 0, 20, 5]]);
        // Whatever the order of the lines and of their points is
        expect(
            mergeLines([
                [10, 0, 20, 5],
                [0, 0, 10, 0]
            ])
        ).toEqual([[0, 0, 10, 0, 20, 5]]);
        expect(
            mergeLines([
                [0, 0, 10, 0],
                [20, 5, 10, 0]
            ])
        ).toEqual([[0, 0, 10, 0, 20, 5]]);
        expect(
            mergeLines([
                [10, 0, 20, 5],
                [10, 0, 0, 0]
            ])
        ).toEqual([[0, 0, 10, 0, 20, 5]]);
    });

    test("joins a chain of lines", () => {
        expect(
            mergeLines([
                [20, 0, 30, 0, 40, 0],
                [0, 0, 10, 0],
                [20, 0, 10, 0]
            ])
        ).toEqual([[0, 0, 10, 0, 20, 0, 30, 0, 40, 0]]);
    });

    test("leaves the lines that don't meet", () => {
        const lines = [
            [0, 0, 10, 0],
            [11, 0, 20, 0]
        ];
        expect(mergeLines(lines)).toEqual(lines);
        expect(mergeLines([[0, 0, 10, 0]])).toEqual([[0, 0, 10, 0]]);
        expect(mergeLines([])).toEqual([]);
    });
});

describe("decodeMVTFeatures paths", () => {
    const data = encodeTile([
        {
            name: "transportation_name",
            extent: 4096,
            features: [
                // A street in two pieces, as the ways of it are in the map
                street("Main", "minor", [1024, 2048], [2048, 2048]),
                street("Side", "minor", [0, 0], [0, 1024], [1024, 1024]),
                street("Main", "minor", [2048, 2048], [3072, 1024]),
                // Another street of the same name
                street("Main", "primary", [100, 100], [200, 100]),
                // It goes on into the tile buffer
                street("Edge", "minor", [4000, 4000], [4160, 4000]),
                { type: MVT_POINT, properties: { name: "Point" }, geometry: [command(1, 1), zigzag(5), zigzag(5)] }
            ]
        }
    ]);

    test("gives the lines of the features with the same properties, joined", () => {
        const tile = decodeMVTFeatures(data.slice(0), request);

        expect(tile.pathLayers.length).toBe(1);

        const layer = tile.pathLayers[0];
        expect(layer.name).toBe("transportation_name");
        expect(layer.classLineOffsets.length - 1).toBe(4);

        expect(getMVTClassProperties(layer, 0)).toEqual({ name: "Main", class: "minor" });
        // Across the tile: 0..1
        expect(linesOf(layer, 0)).toEqual([[0.25, 0.5, 0.5, 0.5, 0.75, 0.25]]);

        expect(getMVTClassProperties(layer, 1)).toEqual({ name: "Side", class: "minor" });
        expect(linesOf(layer, 1)).toEqual([[0, 0, 0, 0.25, 0.25, 0.25]]);

        expect(getMVTClassProperties(layer, 2)).toEqual({ name: "Main", class: "primary" });
        expect(linesOf(layer, 2).length).toBe(1);

        // The part in the tile buffer is kept
        expect(linesOf(layer, 3)[0][2]).toBeGreaterThan(1);
    });

    test("only the requested layers are read", () => {
        expect(decodeMVTFeatures(data.slice(0), { ...request, pathLayers: [] }).pathLayers).toEqual([]);
        expect(decodeMVTFeatures(data.slice(0), { ...request, pathLayers: ["waterway"] }).pathLayers).toEqual([]);
        // A layer without lines
        const points = encodeTile([
            {
                name: "transportation_name",
                extent: 4096,
                features: [{ type: MVT_POINT, properties: {}, geometry: [command(1, 1), zigzag(5), zigzag(5)] }]
            }
        ]);
        expect(decodeMVTFeatures(points, request).pathLayers).toEqual([]);
    });

    test("the lines move between threads without copying", () => {
        const tile = decodeMVTFeatures(data.slice(0), request);
        const buffers = getMVTDecodedTransferables(tile);
        expect(buffers.length).toBe(5);
        expect(buffers).toContain(tile.pathLayers[0].points.buffer);
    });
});
