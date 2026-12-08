import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/utils/RasterWorker", () => ({ getRasterWorker: () => null }));

import { writeArrayBuffer } from "geotiff";
import { GeoTIFFReader } from "../../src/layer/geotiff/GeoTIFFReader";
import { Extent } from "../../src/Extent";
import { LonLat } from "../../src/LonLat";
import { tileSegment } from "./tileSegment";

// A GeoTIFF of one image, so with no overviews, in degrees
function createTiff(width, height) {
    return writeArrayBuffer(new Uint8Array(width * height), {
        width,
        height,
        ModelPixelScale: [360 / width, 180 / height, 0],
        ModelTiepoint: [0, 0, 0, -180, 90, 0],
        GeographicTypeGeoKey: 4326
    });
}

async function initWarnings(width, height) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reader = new GeoTIFFReader({ workerPoolSize: 0 });
    await reader.init(createTiff(width, height));
    const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("overviews"));
    warn.mockRestore();
    reader.destroy();
    return messages;
}

test("a large GeoTIFF with no overviews is reported", async () => {
    const messages = await initWarnings(4096, 2);

    expect(messages.length).toBe(1);
    expect(messages[0]).toContain("gdal_translate -of COG");
});

test("the warning gives GDAL as one of the ways to make a COG", async () => {
    const [message] = await initWarnings(4096, 2);

    expect(message).toBe(
        "[GeoTIFFReader] The GeoTIFF has no overviews, a zoomed out tile reads its whole area in the full resolution. " +
            "Make it a COG with overviews, e.g. with GDAL: gdal_translate -of COG in.tif out.tif"
    );
});

test("a small GeoTIFF needs no overviews", async () => {
    expect(await initWarnings(256, 128)).toEqual([]);
});

describe("window limit", () => {
    // 512x512 GeoTIFF with no overviews over 0..40 degrees of lon and 20..60 of lat, read in 32 pixel tiles, so the
    // limit of 8 tiles is a 256x256 window
    const TILE_SIZE = 32;

    function createLargeTiff() {
        const size = 512;
        return writeArrayBuffer(new Uint8Array(size * size).fill(1), {
            width: size,
            height: size,
            ModelPixelScale: [40 / size, 40 / size, 0],
            ModelTiepoint: [0, 0, 0, 0, 60, 0],
            GeographicTypeGeoKey: 4326
        });
    }

    const extent = (w, s, e, n) => new Extent(new LonLat(w, s), new LonLat(e, n));
    // A tile inside the image, with a window larger than 256x256 of the full resolution
    const inner = extent(5, 25, 30, 50);
    // A tile of the same size on the image edge, its window is clamped to the image
    const edge = extent(30, 25, 55, 50);
    // A closer tile with a small window
    const near = extent(10, 35, 15, 40);

    class LimitedReader extends GeoTIFFReader {
        _maxWindowTiles = 8;
    }

    async function readTiles(reader) {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await reader.init(createLargeTiff());
        const tiles = [];
        for (const e of [inner, edge, near]) {
            tiles.push(await reader.readTileRasters(tileSegment(e), TILE_SIZE));
        }
        const warnings = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("too fine"));
        warn.mockRestore();
        reader.destroy();
        return { tiles, warnings };
    }

    test("a GeoTIFF with no overviews reads zoomed out tiles in the full resolution", async () => {
        const { tiles, warnings } = await readTiles(new GeoTIFFReader({ workerPoolSize: 0 }));

        expect(tiles.every((t) => t && t.rasters.length === 1)).toBe(true);
        expect(warnings).toEqual([]);
    });

    test("a reader with a window limit leaves the inner and edge tiles of a zoom alike empty", async () => {
        const { tiles, warnings } = await readTiles(new LimitedReader({ workerPoolSize: 0 }));

        expect(tiles[0]).toBeNull();
        expect(tiles[1]).toBeNull();
        expect(tiles[2].rasters.length).toBe(1);
        expect(warnings.length).toBe(1);
    });
});
