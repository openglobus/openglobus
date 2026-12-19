import {
    evaluateZoomValue,
    getItalicSkew,
    getStyleAnchors,
    getWeightBias,
    interpolateStops,
    isZoomDependent,
    transformText
} from "../src/labels/styleValue";
import {
    resolutionAtDistance,
    resolutionFromZoom,
    zoomFromResolution,
    EARTH_CIRCUMFERENCE
} from "../src/labels/styleZoom";

describe("interpolateStops", () => {
    const stops = [
        [2, 10],
        [4, 20],
        [8, 60]
    ];

    test("clamps out of the stops range", () => {
        expect(interpolateStops(0, stops)).toBe(10);
        expect(interpolateStops(2, stops)).toBe(10);
        expect(interpolateStops(8, stops)).toBe(60);
        expect(interpolateStops(20, stops)).toBe(60);
    });

    test("interpolates linearly between stops", () => {
        expect(interpolateStops(3, stops)).toBeCloseTo(15, 9);
        expect(interpolateStops(4, stops)).toBeCloseTo(20, 9);
        expect(interpolateStops(6, stops)).toBeCloseTo(40, 9);
    });

    test("interpolates exponentially with a base", () => {
        // (2^1 - 1) / (2^2 - 1) = 1/3 of the way
        expect(interpolateStops(3, stops, 2)).toBeCloseTo(10 + 10 / 3, 9);
        // Below 1 the value grows faster at the start
        expect(interpolateStops(3, stops, 0.5)).toBeGreaterThan(15);
    });

    test("handles empty and single stops", () => {
        expect(interpolateStops(3, [])).toBe(0);
        expect(interpolateStops(3, [[5, 7]])).toBe(7);
    });
});

describe("evaluateZoomValue", () => {
    test("returns constants, stops and function results", () => {
        expect(evaluateZoomValue(12, {}, 5, 1)).toBe(12);
        expect(evaluateZoomValue(undefined, {}, 5, 1)).toBe(1);
        expect(
            evaluateZoomValue(
                {
                    stops: [
                        [0, 10],
                        [10, 20]
                    ]
                },
                {},
                5,
                1
            )
        ).toBeCloseTo(15, 9);
        expect(evaluateZoomValue((p, z) => p.rank + z, { rank: 3 }, 5, 1)).toBe(8);
    });

    test("falls back to the default for not numeric results", () => {
        expect(evaluateZoomValue(() => undefined, {}, 5, 9)).toBe(9);
        expect(evaluateZoomValue(() => NaN, {}, 5, 9)).toBe(9);
    });

    test("tells zoom dependent values", () => {
        expect(isZoomDependent(12)).toBe(false);
        expect(isZoomDependent(undefined)).toBe(false);
        expect(isZoomDependent({ stops: [[0, 1]] })).toBe(true);
        expect(isZoomDependent(() => 1)).toBe(true);
    });
});

describe("style helpers", () => {
    test("weight and italic", () => {
        expect(getWeightBias(undefined)).toBe(0);
        expect(getWeightBias("regular")).toBe(0);
        expect(getWeightBias("bold")).toBeGreaterThan(getWeightBias("medium"));
        expect(getWeightBias(0.03)).toBe(0.03);
        expect(getItalicSkew(false)).toBe(0);
        expect(getItalicSkew(true)).toBeGreaterThan(0);
        expect(getItalicSkew(0.1)).toBe(0.1);
    });

    test("anchors", () => {
        expect(getStyleAnchors({})).toEqual(["center"]);
        expect(getStyleAnchors({ anchor: "top" })).toEqual(["top"]);
        expect(getStyleAnchors({ anchor: ["left", "right", "nowhere"] })).toEqual(["left", "right"]);
        expect(getStyleAnchors({ anchor: [] })).toEqual(["center"]);
        // Engine label alignment
        expect(getStyleAnchors({ align: "left" })).toEqual(["left"]);
        expect(getStyleAnchors({ align: "center" })).toEqual(["center"]);
    });

    test("text transform", () => {
        expect(transformText("North America", "uppercase")).toBe("NORTH AMERICA");
        expect(transformText("North America", "lowercase")).toBe("north america");
        expect(transformText("North America")).toBe("North America");
    });
});

describe("style zoom", () => {
    test("zoom 0 is a 512 px world on the equator", () => {
        expect(zoomFromResolution(EARTH_CIRCUMFERENCE / 512)).toBeCloseTo(0, 9);
        expect(zoomFromResolution(EARTH_CIRCUMFERENCE / 512 / 8)).toBeCloseTo(3, 9);
    });

    test("halving the resolution adds a zoom", () => {
        const z = zoomFromResolution(1000, 30);
        expect(zoomFromResolution(500, 30)).toBeCloseTo(z + 1, 9);
    });

    test("the same resolution is a lower zoom away from the equator", () => {
        expect(zoomFromResolution(1000, 60)).toBeCloseTo(zoomFromResolution(1000, 0) - 1, 6);
        // The scale stops growing near the poles
        expect(zoomFromResolution(1000, 89.9)).toBe(zoomFromResolution(1000, 90));
    });

    test("resolutionFromZoom is the inverse", () => {
        expect(zoomFromResolution(resolutionFromZoom(7.3, 48), 48)).toBeCloseTo(7.3, 9);
    });

    test("not positive resolution gives zoom 0", () => {
        expect(zoomFromResolution(0)).toBe(0);
        expect(zoomFromResolution(NaN)).toBe(0);
    });

    test("resolution at a distance", () => {
        // 90 degrees field of view: the screen is twice the distance high
        expect(resolutionAtDistance(1000, 90, 500)).toBeCloseTo(4, 9);
    });
});
