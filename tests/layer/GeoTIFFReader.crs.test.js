import { vi } from "vitest";

vi.mock("../../src/utils/RasterWorker", () => ({ getRasterWorker: () => null }));

import { writeArrayBuffer } from "geotiff";
import { GeoTIFFReader, parseCrsCode } from "../../src/layer/geotiff/GeoTIFFReader";
import { MultiGeoTIFFReader } from "../../src/layer/geotiff/MultiGeoTIFFReader";

const NZTM_PROJ4 =
    "+proj=tmerc +lat_0=0 +lon_0=173 +k=0.9996 +x_0=1600000 +y_0=10000000 +ellps=GRS80 +units=m +no_defs";

const NZTM_WKT1 =
    'PROJCS["NZGD2000 / New Zealand Transverse Mercator 2000",GEOGCS["NZGD2000",' +
    'DATUM["New_Zealand_Geodetic_Datum_2000",SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],' +
    'UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],' +
    'PARAMETER["central_meridian",173],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",1600000],' +
    'PARAMETER["false_northing",10000000],UNIT["metre",1],AUTHORITY["EPSG","2193"]]';

const NZTM_WKT2 =
    'PROJCRS["NZGD2000 / New Zealand Transverse Mercator 2000",BASEGEOGCRS["NZGD2000",' +
    'DATUM["New Zealand Geodetic Datum 2000",ELLIPSOID["GRS 1980",6378137,298.257222101,LENGTHUNIT["metre",1]]],' +
    'PRIMEM["Greenwich",0,ANGLEUNIT["degree",0.0174532925199433]]],' +
    'CONVERSION["New Zealand Transverse Mercator 2000",METHOD["Transverse Mercator",ID["EPSG",9807]],' +
    'PARAMETER["Latitude of natural origin",0,ANGLEUNIT["degree",0.0174532925199433]],' +
    'PARAMETER["Longitude of natural origin",173,ANGLEUNIT["degree",0.0174532925199433]],' +
    'PARAMETER["Scale factor at natural origin",0.9996,SCALEUNIT["unity",1]],' +
    'PARAMETER["False easting",1600000,LENGTHUNIT["metre",1]],' +
    'PARAMETER["False northing",10000000,LENGTHUNIT["metre",1]]],CS[Cartesian,2],' +
    'AXIS["northing (N)",north,ORDER[1],LENGTHUNIT["metre",1]],AXIS["easting (E)",east,ORDER[2],' +
    'LENGTHUNIT["metre",1]],ID["EPSG",2193]]';

function createTiff(west, north, pixel, geoKeys) {
    return writeArrayBuffer(new Float32Array(16 * 16), {
        width: 16,
        height: 16,
        BitsPerSample: [32],
        SampleFormat: [3],
        ModelPixelScale: [pixel, pixel, 0],
        ModelTiepoint: [0, 0, 0, west, north, 0],
        ...geoKeys
    });
}

// 1.6 km of NZTM meters in Auckland, its lon/lat bounds are of the four corners, and 0.16 degrees in Europe
const nztmTiff = () => createTiff(1757000, 5921000, 100, { ProjectedCSTypeGeoKey: 2193 });
const degreesTiff = () => createTiff(10, 46, 0.01, { GeographicTypeGeoKey: 4326 });

async function initReader(src, crs) {
    const reader = new GeoTIFFReader({ workerPoolSize: 0, crs });
    const metadata = await reader.init(src);
    return { reader, metadata };
}

const extentOf = ({ extentWgs84: e }) => [e.southWest.lon, e.southWest.lat, e.northEast.lon, e.northEast.lat];

let fetchSpy, warn;

beforeEach(() => {
    fetchSpy = vi.fn(() => Promise.reject(new Error("no network in tests")));
    vi.stubGlobal("fetch", fetchSpy);
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    warn.mockRestore();
});

test.each([
    [2193, 2193],
    ["2193", 2193],
    ["EPSG:2193", 2193],
    [" epsg:2193 ", 2193],
    ["EPSG::2193", 2193],
    ["urn:ogc:def:crs:EPSG::2193", 2193],
    ["urn:ogc:def:crs:EPSG:9.9.1:2193", 2193],
    [NZTM_PROJ4, undefined],
    [NZTM_WKT1, undefined],
    ["+proj=longlat +datum=WGS84 +no_defs", undefined],
    ["CRS:84", undefined],
    ["", undefined],
    [0, undefined],
    [undefined, undefined]
])("the EPSG code of crs %j is %j", (crs, code) => {
    expect(parseCrsCode(crs)).toBe(code);
});

test.each([
    ["proj4", NZTM_PROJ4],
    ["WKT1", NZTM_WKT1],
    ["WKT2", NZTM_WKT2]
])("a %s definition is the CRS of the GeoTIFF", async (_, crs) => {
    const { reader, metadata } = await initReader(nztmTiff(), crs);

    expect(metadata.crsCode).toBe(0);
    expect(metadata.crsResolved).toBe(true);

    const [west, south, east, north] = extentOf(reader);
    expect(west).toBeCloseTo(174.760847, 5);
    expect(south).toBeCloseTo(-36.858291, 5);
    expect(east).toBeCloseTo(174.779118, 5);
    expect(north).toBeCloseTo(-36.843608, 5);

    // Tiles project their points into the raster with it
    const [u, v] = reader._projectToRaster(174.769982, -36.85095);
    expect(u).toBeCloseTo(0.5, 4);
    expect(v).toBeCloseTo(0.5, 4);

    expect(warn).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
});

test("a lon/lat definition is not read as EPSG:84", async () => {
    const { reader, metadata } = await initReader(degreesTiff(), "+proj=longlat +datum=WGS84 +no_defs");

    expect(metadata.crsCode).toBe(0);
    expect(metadata.crsResolved).toBe(true);
    extentOf(reader).forEach((value, i) => expect(value).toBeCloseTo([10, 45.84, 10.16, 46][i], 9));
    expect(warn).not.toHaveBeenCalled();
});

test.each(["CRS:84", "foo", "+proj=nonsense"])("crs %j that is not understood is reported and the GeoTIFF CRS is taken", async (crs) => {
    const { metadata } = await initReader(degreesTiff(), crs);

    expect(metadata.crsCode).toBe(4326);
    expect(metadata.crsResolved).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(`crs "${crs}" is neither an EPSG code nor a proj4 or WKT definition`);
});

describe("MultiGeoTIFFReader sources with definitions", () => {
    async function initMosaic(sources) {
        const reader = new MultiGeoTIFFReader({ workerPoolSize: 0, mosaic: true });
        return reader.init(sources);
    }

    test("share the CRS of one definition", async () => {
        const metadata = await initMosaic([
            { src: nztmTiff(), crs: NZTM_PROJ4 },
            { src: createTiff(1758600, 5921000, 100, { ProjectedCSTypeGeoKey: 2193 }), crs: NZTM_PROJ4 }
        ]);

        expect(metadata.crsCode).toBe(0);
        expect(metadata.bbox).toEqual([1757000, 5919400, 1760200, 5921000]);
    });

    test("of other definitions have the lon/lat bounds", async () => {
        const metadata = await initMosaic([
            { src: nztmTiff(), crs: NZTM_PROJ4 },
            { src: degreesTiff(), crs: "+proj=longlat +datum=WGS84 +no_defs" }
        ]);

        expect(metadata.crsCode).toBe(4326);
        expect(metadata.bbox[0]).toBeCloseTo(10, 9);
        expect(metadata.bbox[2]).toBeCloseTo(174.779118, 5);
    });
});
