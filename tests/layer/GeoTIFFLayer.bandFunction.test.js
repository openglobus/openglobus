import { describe, it, expect, vi, afterEach } from "vitest";
import { GeoTIFFLayer } from "../../src/layer/GeoTIFFLayer";
import { BAND_FUNCTIONS } from "../../src/layer/geotiff/BandFunctions";

const createLayer = (single) =>
    new GeoTIFFLayer("bands", { src: "https://example.com/a.tif", renderOptions: { single } });

const evaluate = (single, rasters, nodata = null) => {
    const layer = createLayer(single);
    const result = layer._evaluateBandFunction(
        rasters.map((r) => new Float32Array(r)),
        rasters[0].length,
        1,
        single.bandFunction,
        nodata
    );
    return result && Array.from(result);
};

describe("GeoTIFFLayer band functions", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        delete BAND_FUNCTIONS.custom;
        delete globalThis.__executed;
    });

    it("reads the bands in the order of the function arguments", () => {
        expect(createLayer({ bandFunction: "normalizedDifference", bands: [4, 3] })._readSamples).toEqual([3, 2]);
        expect(createLayer({ bandFunction: () => {}, band: 2 })._readSamples).toEqual([1]);
    });

    it("calculates the built-in functions", () => {
        const rasters = [
            [3000, 0, 6],
            [1000, 0, 3]
        ];
        const bands = [4, 3];
        expect(evaluate({ bandFunction: "normalizedDifference", bands }, rasters)).toEqual([
            0.5,
            0,
            Math.fround(1 / 3)
        ]);
        expect(evaluate({ bandFunction: "ratio", bands }, rasters)).toEqual([3, 0, 2]);
        expect(evaluate({ bandFunction: "difference", bands }, rasters)).toEqual([2000, 0, 3]);
    });

    it("accepts a callback and a function added to the table", () => {
        const fn = ([a, b, c], result) => {
            for (let i = 0; i < result.length; i++) {
                result[i] = a[i] + 10 * b[i] + 100 * c[i];
            }
        };
        const rasters = [[1], [2], [3]];
        BAND_FUNCTIONS.custom = fn;
        expect(evaluate({ bandFunction: fn, bands: [1, 2, 3] }, rasters)).toEqual([321]);
        expect(evaluate({ bandFunction: "custom", bands: [1, 2, 3] }, rasters)).toEqual([321]);
    });

    it("makes nodata pixels NaN and a division by zero 0", () => {
        const rasters = [
            [-9999, 4, NaN, 1],
            [2, -9999, 2, 0]
        ];
        for (const bandFunction of ["ratio", "difference", "normalizedDifference"]) {
            const result = evaluate({ bandFunction, bands: [1, 2] }, rasters, -9999);
            expect(result.slice(0, 3)).toEqual([NaN, NaN, NaN]);
            expect(result[3]).toBe(bandFunction === "ratio" ? 0 : 1);
        }
    });

    it("lets a callback handle nodata itself", () => {
        const bandFunction = ([a, b], result, isNoData) => {
            for (let i = 0; i < result.length; i++) {
                result[i] = isNoData(a[i]) ? b[i] : a[i];
            }
        };
        const rasters = [
            [-9999, 4],
            [2, 5]
        ];
        expect(evaluate({ bandFunction, bands: [1, 2] }, rasters, -9999)).toEqual([2, 4]);
    });

    it("passes params to the function", () => {
        BAND_FUNCTIONS.custom = ([a], result, isNoData, params) => result.fill(a[0] * (params.k ?? 2));
        const draw = (params) => {
            const single = { bandFunction: "custom", bands: [1], domain: [0, 255], colors: ["#000", "#fff"], params };
            const layer = createLayer(single);
            layer.reader.metadata = { noData: null };
            return layer._renderToImageData({
                rasters: [new Float32Array([10])],
                width: 1,
                height: 1,
                dstX: 0,
                dstY: 0,
                tileSize: 1,
                window: [0, 0, 1, 1],
                isRGB: false
            }).data[0];
        };
        expect(draw({ k: 5 })).toBe(50);
        expect(draw(undefined)).toBe(20);
    });

    it("draws a result equal to the nodata value of the raster", () => {
        const single = { bandFunction: "difference", bands: [1, 2], domain: [-1, 1] };
        const layer = createLayer(single);
        layer.reader.metadata = { noData: 0 };
        const { data } = layer._renderToImageData({
            rasters: [new Float32Array([7, 0]), new Float32Array([7, 3])],
            width: 2,
            height: 1,
            dstX: 0,
            dstY: 0,
            tileSize: 2,
            window: [0, 0, 2, 1],
            isRGB: false
        });
        expect(data[3]).toBe(255);
        expect(data[7]).toBe(0);
    });

    it("does not execute an unknown name", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const bandFunction = "globalThis.__executed = 1";
        expect(evaluate({ bandFunction, bands: [1, 2] }, [[1], [2]])).toBeNull();
        expect(globalThis.__executed).toBeUndefined();
        expect(error).toHaveBeenCalledTimes(1);
    });

    it("shows the first band when a callback throws", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        const bandFunction = () => {
            throw new Error("test");
        };
        expect(evaluate({ bandFunction, bands: [1] }, [[1]])).toBeNull();
        expect(error).toHaveBeenCalledTimes(1);
    });
});
