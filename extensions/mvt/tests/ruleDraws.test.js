import { buildRuleDraws, isDrapeRuleTile } from "../src/drape/ruleDraws";
import { decodeMVTFeatures } from "../src/tile/decodeMVTFeatures";
import { MASK_WORDS, maskHasBox } from "../src/tile/geometry";
import { MVT_LINESTRING } from "../src/tile/VectorTile";
import { command, encodeTile, zigzag } from "./pbfWriter";

const lineTo = (x, y, dx, dy) => [command(1, 1), zigzag(x), zigzag(y), command(2, 1), zigzag(dx), zigzag(dy)];

const road = (cls, y, extra = {}) => ({
    type: MVT_LINESTRING,
    properties: { class: cls, ...extra },
    geometry: lineTo(100, y, 30, 0)
});

// Roads in the north-west of the tile, a border in its south-east
const tile = () =>
    decodeMVTFeatures(
        encodeTile([
            {
                name: "transportation",
                extent: 4096,
                features: [
                    road("motorway", 100),
                    road("minor", 200),
                    road("motorway", 300),
                    road("primary", 400),
                    road("motorway", 500, { brunnel: "tunnel" })
                ]
            },
            {
                name: "boundary",
                extent: 4096,
                features: [
                    {
                        type: MVT_LINESTRING,
                        properties: { admin_level: { uint: 2 } },
                        geometry: lineTo(3000, 3000, 30, 30)
                    }
                ]
            }
        ]).buffer,
        { z: 8, x: 0, y: 0, pointLayers: [], lineLayers: ["transportation", "boundary"] }
    ).lineLayers;

describe("buildRuleDraws", () => {
    test("a rule draws the triangles of the features it takes", () => {
        const layers = tile();
        const draws = buildRuleDraws(
            [
                { layer: "transportation", filter: (p) => p.class === "motorway" },
                { layer: "boundary", filter: (p) => p.admin_level === 2 }
            ],
            layers,
            8
        );

        expect(draws.map((d) => [d.rule, d.layer.name])).toEqual([
            [0, "transportation"],
            [1, "boundary"]
        ]);

        // Three motorways, a quad each: two of a class and the one in the tunnel
        expect(draws[0].indexes.length).toBe(3 * 6);
        expect(draws[0].indexes).not.toBe(layers[0].indexes);
        expect(draws[0].mask.length).toBe(MASK_WORDS);
    });

    test("a filter is asked once for the features with the same properties", () => {
        const filter = vi.fn((p) => p.class !== "minor");
        buildRuleDraws([{ layer: "transportation", filter }], tile(), 8);

        // motorway, minor, primary, motorway in a tunnel
        expect(filter).toHaveBeenCalledTimes(4);
        expect(filter.mock.calls.map((c) => c[0].class).sort()).toEqual(["minor", "motorway", "motorway", "primary"]);
        expect(filter.mock.calls[0][1]).toBe(8);
    });

    test("a rule without a filter draws the whole mesh, without copying it", () => {
        const layers = tile();
        const [draw] = buildRuleDraws([{ layer: "transportation" }], layers, 8);
        expect(draw.indexes).toBe(layers[0].indexes);
    });

    test("rules that take the same features share the triangles", () => {
        const major = (p) => p.class === "motorway" && p.brunnel !== "tunnel";
        const draws = buildRuleDraws(
            [
                // A casing and its line
                { layer: "transportation", filter: major },
                { layer: "transportation", filter: (p) => major(p) },
                { layer: "transportation", filter: (p) => p.class === "primary" }
            ],
            tile(),
            8
        );

        expect(draws.map((d) => d.rule)).toEqual([0, 1, 2]);
        expect(draws[1].indexes).toBe(draws[0].indexes);
        expect(draws[1].mask).toBe(draws[0].mask);
        expect(draws[2].indexes).not.toBe(draws[0].indexes);
        expect(draws[0].indexes.length).toBe(12);
    });

    test("keeps the order of the rules and skips the ones that draw nothing", () => {
        const draws = buildRuleDraws(
            [
                { layer: "boundary" },
                { layer: "water" },
                { layer: "transportation", filter: (p) => p.class === "rail" },
                { layer: "transportation", filter: (p) => p.class === "minor" }
            ],
            tile(),
            8
        );
        expect(draws.map((d) => d.rule)).toEqual([0, 3]);
        expect(buildRuleDraws([{ layer: "boundary" }], [], 8)).toEqual([]);
    });

    test("a rule knows the cells of the tile it has geometry in", () => {
        const draws = buildRuleDraws([{ layer: "transportation" }, { layer: "boundary" }], tile(), 8);

        // Roads in the north-west, the border in the south-east
        expect(maskHasBox(draws[0].mask, 0, 0, 1000, 1500)).toBe(true);
        expect(maskHasBox(draws[0].mask, 5000, 5000, 8000, 8000)).toBe(false);
        expect(maskHasBox(draws[1].mask, 5500, 5500, 6500, 6500)).toBe(true);
        expect(maskHasBox(draws[1].mask, 0, 0, 2000, 2000)).toBe(false);
    });

    test("skips the rules that aren't drawn around the tile zoom", () => {
        const layers = tile();
        const rules = [
            { layer: "transportation", minZoom: 12 },
            { layer: "boundary", maxZoom: 5 }
        ];
        expect(buildRuleDraws(rules, layers, 8).length).toBe(0);
        // The deepest tiles of the source are drawn at all the zooms above theirs
        expect(buildRuleDraws(rules, layers, 8, 8).map((d) => d.rule)).toEqual([0]);
    });
});

describe("isDrapeRuleTile", () => {
    test("a tile is drawn around its zoom", () => {
        const rule = { layer: "l", minZoom: 6.5, maxZoom: 9 };
        expect(isDrapeRuleTile(rule, 4, 14)).toBe(false);
        expect(isDrapeRuleTile(rule, 5, 14)).toBe(true);
        expect(isDrapeRuleTile(rule, 9, 14)).toBe(true);
        expect(isDrapeRuleTile(rule, 10, 14)).toBe(false);
        expect(isDrapeRuleTile({ layer: "l" }, 0, 14)).toBe(true);
    });

    test("the deepest tiles are drawn above their zoom", () => {
        expect(isDrapeRuleTile({ layer: "l", minZoom: 16 }, 13, 14)).toBe(false);
        expect(isDrapeRuleTile({ layer: "l", minZoom: 16 }, 14, 14)).toBe(true);
    });
});
