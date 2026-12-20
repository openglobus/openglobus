import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../../src/utils/RasterWorker", () => ({ getRasterWorker: () => null }));
import { GeoTIFFLayer } from "../../src/layer/GeoTIFFLayer";
import { Material } from "../../src/layer/Material";
import { GeoTIFFReader } from "../../src/layer/geotiff/GeoTIFFReader";
import { MultiGeoTIFFReader } from "../../src/layer/geotiff/MultiGeoTIFFReader";
import { RENDERING } from "../../src/quadTree/quadTree";
import { NetworkMonitor } from "../../src/utils/NetworkMonitor";
import { Extent } from "../../src/Extent";
import { LonLat } from "../../src/LonLat";
import { tileSegment } from "./tileSegment";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const monitor = NetworkMonitor.getDefault();

function connectionLost(lost) {
    return vi.spyOn(monitor, "reportNetworkError").mockResolvedValue(lost);
}

function restoreConnection() {
    const session = monitor.session;
    vi.spyOn(monitor, "session", "get").mockReturnValue(session + 1);
    monitor.events.dispatch(monitor.events.connectionrestored);
}

const EXTENT = new Extent(new LonLat(10, 40), new LonLat(20, 50));

const METADATA = {
    bbox: [10, 40, 20, 50],
    crsCode: 4326,
    width: 512,
    height: 512,
    samplesPerPixel: 1,
    noData: null,
    isTiled: true,
    overviewCount: 2,
    bands: { 1: { min: 0, max: 255 } }
};

const tileOf = (value) => async (_segment, size) => ({
    rasters: [new Float32Array(size * size).fill(value)],
    width: size,
    height: size,
    dstX: 0,
    dstY: 0,
    tileSize: size,
    window: [0, 0, size, size],
    isRGB: false
});

const failedRead = () => Promise.reject(new TypeError("Failed to fetch"));

// Every child reader opens with the next read function
function stubChildren(reads) {
    let i = 0;
    return vi.spyOn(GeoTIFFReader.prototype, "init").mockImplementation(async function () {
        this.extentWgs84 = EXTENT;
        this.crsCode = 4326;
        this.metadata = METADATA;
        this.isReady = true;
        this.readTileRasters = reads[i++];
        return this.metadata;
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("GeoTIFFLayer tiles lost with the connection", () => {
    function createLayer(readTileRasters) {
        const layer = new GeoTIFFLayer("test-tiff", {});
        layer._reader.isReady = true;
        layer._reader.readTileRasters = readTileRasters;
        layer._planet = {
            quadTreeStrategy: { _terrainCompletedActivated: true },
            renderer: { requestRedraw: () => {} }
        };
        return layer;
    }

    function createMaterial(layer) {
        const extent = new Extent(new LonLat(11, 45), new LonLat(12, 46));
        const segment = {
            initialized: true,
            tileZoom: 5,
            tileX: 1,
            tileY: 1,
            tileIndex: "5_1_1",
            materials: {},
            planet: { transparentTexture: { default: true }, renderer: { requestRedraw: () => {} } },
            getExtentLonLat: () => extent
        };
        segment.node = { segment, getState: () => RENDERING };
        const material = new Material(segment, layer);
        material.textureNotExists = vi.fn();
        return material;
    }

    it("keeps loading a tile lost with the connection and loads it again after the restore", async () => {
        connectionLost(true);
        const read = vi.fn(failedRead);
        const layer = createLayer(read);
        const material = createMaterial(layer);

        layer.loadMaterial(material);
        await flush();

        expect(material.textureNotExists).not.toHaveBeenCalled();
        expect(material.isLoading).toBe(true);

        restoreConnection();
        expect(material.isLoading).toBe(false);

        layer.loadMaterial(material);
        expect(read).toHaveBeenCalledTimes(2);
    });

    it("marks a failed tile as not existing when the connection is not lost", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        connectionLost(false);
        const layer = createLayer(vi.fn(failedRead));
        const material = createMaterial(layer);

        layer.loadMaterial(material);
        await flush();

        expect(material.textureNotExists).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalled();
    });
});

describe("GeoTIFFLayer source that failed to open", () => {
    function openFails() {
        return vi.spyOn(GeoTIFFReader.prototype, "init").mockRejectedValue(new TypeError("Failed to fetch"));
    }

    function openSucceeds(init) {
        init.mockImplementation(async function () {
            this.extentWgs84 = EXTENT;
            this.metadata = METADATA;
            this.isReady = true;
            return METADATA;
        });
    }

    it("opens again once when the connection is restored", async () => {
        connectionLost(true);
        const init = openFails();
        const layer = new GeoTIFFLayer("cog", { src: "https://example.com/cog.tif" });
        await expect(layer.whenReady()).rejects.toThrow("Failed to fetch");
        await flush();

        openSucceeds(init);
        restoreConnection();
        await layer.whenReady();

        expect(init).toHaveBeenCalledTimes(2);
        expect(layer.reader.isReady).toBe(true);

        restoreConnection();
        expect(init).toHaveBeenCalledTimes(2);
    });

    it("does not open again when the connection is not lost", async () => {
        connectionLost(false);
        const init = openFails();
        const layer = new GeoTIFFLayer("cog", { src: "https://example.com/cog.tif" });
        await expect(layer.whenReady()).rejects.toThrow("Failed to fetch");
        await flush();

        restoreConnection();
        expect(init).toHaveBeenCalledTimes(1);
    });

    it("does not open again after the layer is removed", async () => {
        connectionLost(true);
        const init = openFails();
        const layer = new GeoTIFFLayer("cog", { src: "https://example.com/cog.tif" });
        await expect(layer.whenReady()).rejects.toThrow("Failed to fetch");
        await flush();

        layer.remove();
        restoreConnection();
        expect(init).toHaveBeenCalledTimes(1);
    });
});

describe("MultiGeoTIFFReader source lost with the connection", () => {
    const tile = () => tileSegment(new Extent(new LonLat(12, 42), new LonLat(14, 44)));

    async function createReader(options) {
        stubChildren([tileOf(100), vi.fn(failedRead)]);
        const reader = new MultiGeoTIFFReader(options);
        await reader.init([{ src: "a.tif" }, { src: "b.tif" }]);
        return reader;
    }

    it("fails the stacked tile, so it is not kept without the source", async () => {
        connectionLost(true);
        const reader = await createReader();

        await expect(reader.readTileRasters(tile(), 16, [0, 1])).rejects.toThrow("Failed to fetch");
    });

    it("skips a failed source of the stacked tile when the connection is not lost", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        connectionLost(false);
        const reader = await createReader();

        const data = await reader.readTileRasters(tile(), 16, [0, 1]);
        expect(data.rasters[0][0]).toBe(100);
        expect(data.rasters[1][0]).toBeNaN();
    });

    it("fails the mosaic tile, so it is not kept without the source", async () => {
        connectionLost(true);
        const reader = await createReader({ mosaic: true });

        await expect(reader.readTileRasters(tile(), 16, [0])).rejects.toThrow("Failed to fetch");
    });

    it("skips a failed source of the mosaic tile when the connection is not lost", async () => {
        connectionLost(false);
        const reader = await createReader({ mosaic: true });

        const data = await reader.readTileRasters(tile(), 16, [0]);
        expect(data.rasters[0][0]).toBe(100);
    });
});
