import { EmptyTerrain } from "../../src/terrain/EmptyTerrain";
import { GeoTiffTerrain } from "../../src/terrain/GeoTiffTerrain";
import { GeoTIFFReader } from "../../src/layer/geotiff/GeoTIFFReader";
import { MultiGeoTIFFReader } from "../../src/layer/geotiff/MultiGeoTIFFReader";
import { CubeQuadTreeStrategy, EquiangularCubeQuadTreeStrategy } from "../../src/quadTree/cube/CubeQuadTreeStrategy";
import { STRATEGIES, createStrategy } from "../quadTree/quadTreeScene";
import { Extent } from "../../src/Extent";
import { LonLat } from "../../src/LonLat";
import { Planet } from "../../src/scene/Planet";
import { NetworkMonitor } from "../../src/utils/NetworkMonitor";

// The reader opens a GeoTIFF of the width pixels over the lon degrees
function stubSource(width, lon) {
    return vi.spyOn(GeoTIFFReader.prototype, "init").mockImplementation(function () {
        this.extentWgs84 = new Extent(new LonLat(0, 40), new LonLat(lon, 43));
        this.metadata = { width: width };
        this.isReady = true;
        return Promise.resolve({ crsResolved: true, width: width });
    });
}

afterEach(() => {
    vi.restoreAllMocks();
});

test("GeoTiffTerrain native zoom is the first zoom which pixels are not larger than the GeoTIFF ones", async () => {
    // Web Mercator z16 pixels of the 256 tiles, 640 tiles by the side
    stubSource(163840, 3.515625);

    let terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(16);

    terrain = new GeoTiffTerrain(null, { src: "dem.tif", sampleSize: 512 });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(15);

    // A bit finer than z16 pixels
    stubSource(163841, 3.515625);
    terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(17);

    terrain = new GeoTiffTerrain(null, { src: "dem.tif", maxZoom: 16 });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(16);

    terrain = new GeoTiffTerrain(null, { src: "dem.tif", maxNativeZoom: 14 });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(14);
});

test("GeoTiffTerrain segments wait for the source", async () => {
    stubSource(163840, 3.515625);
    const read = vi.spyOn(GeoTIFFReader.prototype, "readTileRasters").mockResolvedValue(null);

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" }),
        segment = { terrainIsLoading: true };

    terrain.loadTerrain(segment);

    expect(segment.terrainIsLoading).toBe(false);
    expect(read).not.toHaveBeenCalled();

    await terrain.whenReady();
    expect(terrain._sourceReady).toBe(true);
});

test("GeoTiffTerrain without the source has no heights", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(GeoTIFFReader.prototype, "init").mockRejectedValue(new Error("not a GeoTIFF"));

    const terrain = new GeoTiffTerrain(null, { src: "broken.tif" });
    await expect(terrain.whenReady()).rejects.toThrow("not a GeoTIFF");

    expect(terrain._sourceReady).toBe(true);
    expect(error).toHaveBeenCalled();
    expect(await terrain._readHeights({ getExtentLonLat: () => new Extent(), tileZoom: 3 })).toBe(null);
});

function stubBands(bands) {
    return vi.spyOn(GeoTIFFReader.prototype, "init").mockImplementation(function () {
        this.extentWgs84 = new Extent(new LonLat(10, 40), new LonLat(11, 41));
        this.isReady = true;
        this.metadata = { crsResolved: true, width: 256, bands };
        return Promise.resolve(this.metadata);
    });
}

test("GeoTiffTerrain extent is the GeoTIFF one", async () => {
    stubBands({});

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    await terrain.whenReady();

    expect(terrain.getExtent()).toBe(terrain.reader.extentWgs84);
});

test("GeoTiffTerrain flies over the highest point of its band", async () => {
    stubBands({ 1: { min: 0, max: 100 }, 2: { min: 1208, max: 2378 } });

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif", band: 2 });
    const flyExtent = vi.fn();
    terrain._planet = { flyExtent, quadTreeStrategy: { rootTileWidth: 360 } };

    terrain.flyExtent();
    await terrain.whenReady();
    await Promise.resolve();

    expect(flyExtent).toHaveBeenCalledTimes(1);
    expect(flyExtent).toHaveBeenCalledWith(terrain.reader.extentWgs84, 2378);
});

test("GeoTiffTerrain without band statistics leaves the height to the camera", async () => {
    stubBands({});

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    const flyExtent = vi.fn();
    terrain._planet = { flyExtent, quadTreeStrategy: { rootTileWidth: 360 } };

    terrain.flyExtent();
    await terrain.whenReady();
    await Promise.resolve();

    expect(flyExtent).toHaveBeenCalledWith(terrain.reader.extentWgs84, undefined);
});

test("GeoTiffTerrain flies once the source is read", async () => {
    let openSource;
    vi.spyOn(GeoTIFFReader.prototype, "init").mockImplementation(function () {
        return new Promise((resolve) => {
            openSource = () => {
                this.extentWgs84 = new Extent(new LonLat(10, 40), new LonLat(11, 41));
                this.isReady = true;
                this.metadata = { crsResolved: true, width: 256, bands: { 1: { min: 0, max: 100 } } };
                resolve(this.metadata);
            };
        });
    });

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    const flyExtent = vi.fn();
    terrain._planet = { flyExtent, quadTreeStrategy: { rootTileWidth: 360 } };

    terrain.flyExtent();
    await Promise.resolve();
    expect(flyExtent).not.toHaveBeenCalled();

    openSource();
    await terrain.whenReady();
    await Promise.resolve();

    expect(flyExtent).toHaveBeenCalledWith(terrain.reader.extentWgs84, 100);
});

test("GeoTiffTerrain without the source does not fly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(GeoTIFFReader.prototype, "init").mockRejectedValue(new Error("not a GeoTIFF"));

    const terrain = new GeoTiffTerrain(null, { src: "broken.tif" });
    const flyExtent = vi.fn();
    terrain._planet = { flyExtent, quadTreeStrategy: { rootTileWidth: 360 } };

    terrain.flyExtent();
    await expect(terrain.whenReady()).rejects.toThrow("not a GeoTIFF");
    await Promise.resolve();

    expect(flyExtent).not.toHaveBeenCalled();
});

test("GeoTiffTerrain reads sampleSize pixels of the band in the segment projection", async () => {
    stubSource(163840, 3.515625);
    const pixels = new Float32Array(64 * 64),
        read = vi
            .spyOn(GeoTIFFReader.prototype, "readTileRasters")
            .mockResolvedValueOnce({ rasters: [pixels] })
            .mockResolvedValueOnce(null);

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif", sampleSize: 64, plainGridSize: 32, band: 2 }),
        extent = new Extent(new LonLat(1, 41), new LonLat(2, 42)),
        projection = {},
        segment = { getExtentLonLat: () => extent, tileZoom: 9, _projection: projection };

    await terrain.whenReady();

    expect(await terrain._readHeights(segment)).toBe(pixels);
    expect(read).toHaveBeenCalledWith(segment, 64, [1]);

    // Out of the GeoTIFF
    expect(await terrain._readHeights(segment)).toBe(null);
});

// Web Mercator z16 pixels of the 256 tiles, as in the test above
const onPlanet = (terrain, rootTileWidth) => {
    terrain._planet = { quadTreeStrategy: { rootTileWidth } };
    terrain._updateNativeZoom();
    return terrain.maxNativeZoom;
};

test("GeoTiffTerrain native zoom takes the root tile of the planet strategy", async () => {
    stubSource(163840, 3.515625);

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    await terrain.whenReady();
    expect(terrain.maxNativeZoom).toBe(16);

    // A cube face is a quarter of the Mercator world, an equi root tile is a half of it
    expect(onPlanet(terrain, 90)).toBe(14);
    expect(onPlanet(terrain, 180)).toBe(15);
    expect(onPlanet(terrain, 360)).toBe(16);
});

test("GeoTiffTerrain keeps the native zoom it is given", async () => {
    stubSource(163840, 3.515625);

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif", maxNativeZoom: 12 });
    await terrain.whenReady();

    expect(onPlanet(terrain, 90)).toBe(12);
});

test("GeoTiffTerrain finds the native zoom when it gets the first segment", async () => {
    stubSource(163840, 3.515625);

    const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
    await terrain.whenReady();

    terrain._planet = { quadTreeStrategy: { rootTileWidth: 90 }, terrainLock: { isFree: () => false } };
    terrain.loadTerrain({ tileZoom: 1, terrainIsLoading: false });

    expect(terrain.maxNativeZoom).toBe(14);
});

test.each([
    ...STRATEGIES.map(({ name, Strategy }) => [name, Strategy, name === "Equi" || name === "EPSG4326" ? 180 : 360]),
    ["cube", CubeQuadTreeStrategy, 90],
    ["equiangular cube", EquiangularCubeQuadTreeStrategy, 90]
])("the root tile of the %s strategy is its width", (_, Strategy, width) => {
    const qts = createStrategy(Strategy);
    expect(qts.rootTileWidth).toBe(width);

    const root = qts.quadTreeList[0].segment;
    if (!(qts instanceof CubeQuadTreeStrategy)) {
        expect(root.getExtentLonLat().getWidth()).toBe(width);
    }
});

describe("GeoTiffTerrain mosaic", () => {
    // Two sources: a coarse one over all the area and a detailed one in its corner
    function stubMosaic() {
        return vi.spyOn(MultiGeoTIFFReader.prototype, "init").mockImplementation(function (sources) {
            this.sources = sources;
            this.childReaders = [163840, 10240].map((width) =>
                Object.assign(Object.create(GeoTIFFReader.prototype), {
                    isReady: true,
                    metadata: { width },
                    extentWgs84: new Extent(new LonLat(0, 40), new LonLat(3.515625, 43))
                })
            );
            this.extentWgs84 = new Extent(new LonLat(0, 40), new LonLat(3.515625, 43));
            this.isReady = true;
            return Promise.resolve({ crsResolved: true, width: 163840 });
        });
    }

    test("reads the sources as one mosaic", async () => {
        const init = stubMosaic();
        const sources = [{ src: "fine.tif" }, { src: "coarse.tif" }];

        const terrain = new GeoTiffTerrain(null, { sources });
        await terrain.whenReady();

        expect(terrain.reader).toBeInstanceOf(MultiGeoTIFFReader);
        expect(terrain.reader.options.mosaic).toBe(true);
        expect(init).toHaveBeenCalledWith(sources);
    });

    test("the most detailed source gives the native zoom", async () => {
        stubMosaic();

        const terrain = new GeoTiffTerrain(null, { sources: [{ src: "coarse.tif" }, { src: "fine.tif" }] });
        await terrain.whenReady();

        expect(terrain.maxNativeZoom).toBe(16);
        expect(onPlanet(terrain, 90)).toBe(14);
    });

    test("a segment reads the heights through the mosaic reader", async () => {
        stubMosaic();
        const pixels = new Float32Array(64 * 64),
            read = vi.spyOn(MultiGeoTIFFReader.prototype, "readTileRasters").mockResolvedValue({ rasters: [pixels] });

        const terrain = new GeoTiffTerrain(null, { sources: [{ src: "a.tif" }], sampleSize: 64, plainGridSize: 32 }),
            segment = { getExtentLonLat: () => new Extent(new LonLat(1, 41), new LonLat(2, 42)), tileZoom: 9 };

        await terrain.whenReady();

        expect(await terrain._readHeights(segment)).toBe(pixels);
        expect(read).toHaveBeenCalledWith(segment, 64, [0]);
    });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("GeoTiffTerrain reader while another terrain is active", () => {
    const planet = { quadTreeStrategy: { rootTileWidth: 360 } };

    test("is closed and opened again with the terrain", async () => {
        const init = stubSource(163840, 3.515625);
        const destroy = vi.spyOn(GeoTIFFReader.prototype, "destroy");
        const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });

        terrain._bindPlanet(planet);
        await terrain.whenReady();

        terrain._unbindPlanet();
        await flush();
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(terrain.reader.isReady).toBe(false);

        terrain._bindPlanet(planet);
        expect(terrain._sourceReady).toBe(false);
        await terrain.whenReady();

        expect(init).toHaveBeenCalledTimes(2);
        expect(terrain._sourceReady).toBe(true);
        expect(terrain.reader.isReady).toBe(true);
    });

    test("stays open when the terrain is active again at once", async () => {
        const init = stubSource(163840, 3.515625);
        const destroy = vi.spyOn(GeoTIFFReader.prototype, "destroy");
        const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });

        terrain._bindPlanet(planet);
        await terrain.whenReady();

        terrain._unbindPlanet();
        terrain._bindPlanet(planet);
        await flush();

        expect(destroy).not.toHaveBeenCalled();
        expect(init).toHaveBeenCalledTimes(1);
    });

    test("is closed after its open, not during it", async () => {
        let openSource;
        const init = vi.spyOn(GeoTIFFReader.prototype, "init").mockImplementation(function () {
            return new Promise((resolve) => {
                openSource = () => {
                    this.extentWgs84 = new Extent(new LonLat(10, 40), new LonLat(11, 41));
                    this.isReady = true;
                    resolve({ crsResolved: true, width: 256 });
                };
            });
        });
        const destroy = vi.spyOn(GeoTIFFReader.prototype, "destroy");
        const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });

        terrain._bindPlanet(planet);
        terrain._unbindPlanet();
        await flush();
        expect(destroy).not.toHaveBeenCalled();

        openSource();
        await terrain.whenReady();
        await flush();
        expect(destroy).toHaveBeenCalledTimes(1);

        // Two opens of one reader never overlap
        terrain._bindPlanet(planet);
        terrain._unbindPlanet();
        terrain._bindPlanet(planet);
        openSource();
        await terrain.whenReady();
        await flush();

        expect(init).toHaveBeenCalledTimes(2);
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(terrain.reader.isReady).toBe(true);
    });

    test("is closed with the planet destroyed", async () => {
        stubSource(163840, 3.515625);
        const destroy = vi.spyOn(GeoTIFFReader.prototype, "destroy");
        const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });
        const planet = new Planet();
        // The test Worker has no terminate
        vi.spyOn(planet._terrainWorker, "destroy").mockImplementation(() => {});
        vi.spyOn(planet._plainSegmentWorker, "destroy").mockImplementation(() => {});

        planet.terrain = terrain;
        terrain._bindPlanet(planet);
        await terrain.whenReady();

        planet.destroy();
        await flush();

        expect(terrain._planet).toBe(null);
        expect(destroy).toHaveBeenCalledTimes(1);
    });

    test("answers a deferred height request after the terrain is replaced", async () => {
        let openSource;
        const opening = new Promise((resolve) => {
            openSource = resolve;
        });
        const init = stubSource(163840, 3.515625);
        const initSource = init.getMockImplementation();
        init.mockImplementation(function () {
            return opening.then(() => initSource.call(this));
        });

        const terrain = new GeoTiffTerrain(null, { src: "dem.tif", geoidSrc: null });
        const planet = new Planet();
        const callback = vi.fn();

        // The test workers echo geoid messages as if they were segment results.
        vi.spyOn(planet._plainSegmentWorker, "setGeoid").mockImplementation(() => {});
        vi.spyOn(planet._terrainWorker, "setGeoid").mockImplementation(() => {});

        planet.setTerrain(terrain);
        expect(terrain.getHeightAsync(new LonLat(1, 41), callback, 10)).toBe(false);
        expect(callback).not.toHaveBeenCalled();

        planet.setTerrain(new EmptyTerrain());
        expect(terrain._planet).toBe(null);

        const unhandledRejection = vi.fn();
        process.on("unhandledRejection", unhandledRejection);
        try {
            openSource();
            await terrain.whenReady();
            await flush();
        } finally {
            process.off("unhandledRejection", unhandledRejection);
        }

        expect.soft(unhandledRejection).not.toHaveBeenCalled();
        expect(callback.mock.calls).toEqual([[0]]);
    });

    test("of a failed source is opened again with the terrain", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const init = vi.spyOn(GeoTIFFReader.prototype, "init").mockRejectedValueOnce(new Error("offline"));
        const terrain = new GeoTiffTerrain(null, { src: "dem.tif" });

        terrain._bindPlanet(planet);
        await expect(terrain.whenReady()).rejects.toThrow("offline");

        terrain._unbindPlanet();
        await flush();

        stubSource(163840, 3.515625);
        terrain._bindPlanet(planet);
        await terrain.whenReady();

        expect(terrain.reader.isReady).toBe(true);
        expect(init).toHaveBeenCalled();
    });
});

test("GeoTiffTerrain opens the source again once when the connection is restored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const monitor = NetworkMonitor.getDefault();
    vi.spyOn(monitor, "reportNetworkError").mockResolvedValue(true);
    const init = vi.spyOn(GeoTIFFReader.prototype, "init").mockRejectedValue(new TypeError("Failed to fetch"));

    const terrain = new GeoTiffTerrain(null, { src: "https://example.com/dem.tif" });
    await expect(terrain.whenReady()).rejects.toThrow("Failed to fetch");
    await flush();

    init.mockImplementation(function () {
        this.extentWgs84 = new Extent(new LonLat(0, 40), new LonLat(3.515625, 43));
        this.metadata = { width: 163840 };
        this.isReady = true;
        return Promise.resolve({ crsResolved: true, width: 163840 });
    });
    monitor.events.dispatch(monitor.events.connectionrestored);
    await terrain.whenReady();

    expect(init).toHaveBeenCalledTimes(2);
    expect(terrain.reader.isReady).toBe(true);

    monitor.events.dispatch(monitor.events.connectionrestored);
    expect(init).toHaveBeenCalledTimes(2);
});
