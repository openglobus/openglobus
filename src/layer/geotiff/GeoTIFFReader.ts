import { fromArrayBuffer, fromBlob, fromUrl, GeoTIFF, GeoTIFFImage, Pool } from "geotiff";
import type { ReadRastersOptions, TypedArray } from "geotiff";
import { Extent } from "../../Extent";
import { LonLat } from "../../LonLat";
import * as mercator from "../../mercator";
import { getFastNoDataChecker, getRasterMinMax, parseNoDataValue } from "./ColorScale";
import { warpRasters } from "./warp";
import type { IWarpParams } from "./warp";
import { getDefinitionProjectionHelper, getProjectionHelper, type IProjectionHelper } from "./utm";
import { acquireWorkerPool, type IWorkerPoolHandle } from "./workerPool";
import type { Segment } from "../../segment/Segment";
import { defineProjection } from "../../proj/epsgIo";
import { getRasterWorker } from "../../utils/RasterWorker";
import type {
    DecodedTileData,
    GeoTIFFSource,
    IBandStats,
    IGeoTIFFMetadata,
    IGeoTIFFReader,
    IGeoTIFFReaderParams,
    IGeoTIFFRenderOptions,
    IGeoTIFFRequestOptions,
    IGeoTIFFSourceItem,
    ProjFunc
} from "./types";

/**
 * Sampling grid of a tile, source pixel positions are interpolated between its nodes.
 */
interface TileGrid {
    gridU: Float64Array;
    gridV: Float64Array;
    gridSize: number;
    uMin: number;
    uMax: number;
    vMin: number;
    vMax: number;
}

const GRID_MIN_SIZE = 4;

/**
 * Finest grid, reached only by tiles that span a large part of the globe.
 */
const GRID_MAX_SIZE = 64;

/**
 * Allowed interpolation error between the grid nodes, in tile pixels.
 */
const GRID_MAX_ERROR = 0.25;

/**
 * Size of a cached byte range of a remote file.
 */
const BLOCK_SIZE = 65536 * 4;

/**
 * Memory taken by cached byte ranges, the default cacheSize is derived from it.
 */
const BLOCK_CACHE_BYTES = 64 * Math.pow(1024, 2);

/**
 * Finds why a url failed to open, geotiff tells only "Request failed".
 */
async function getUrlFailureReason(url: string, requestOptions: IGeoTIFFRequestOptions = {}): Promise<string | null> {
    if (typeof fetch !== "function") {
        return null;
    }

    const controller = new AbortController();

    try {
        const response = await fetch(url, {
            headers: { ...requestOptions.headers, Range: "bytes=0-0" },
            credentials: requestOptions.credentials as RequestCredentials | undefined,
            signal: controller.signal
        });

        if (!response.ok) {
            return `HTTP ${response.status} ${response.statusText}`.trim();
        }

        if (response.headers.get("content-type")?.includes("text/html")) {
            return "the server returned an HTML page, not a GeoTIFF";
        }

        if (response.status !== 206 && !requestOptions.allowFullFile) {
            return "the server ignores HTTP Range requests, set requestOptions.allowFullFile to read the whole file";
        }

        return null;
    } catch (err: any) {
        return `no response (${err?.message}), a network or CORS failure`;
    } finally {
        controller.abort();
    }
}

const OVERVIEW_RESOLUTION_TOLERANCE = 1.4;

// The most source pixels a tile reads, in tiles, a coarser overview is taken for a larger window
const READ_BUDGET_TILES = 16;

/**
 * Reading optimization in source pixels. The projected tile edge on a pixel edge lands a bit off it, so
 * the window takes the next pixel row or column, and the next TIFF tiles are read and decoded too.
 * The tolerance keeps the window on the tile pixels, the heights and colors are the same without it.
 */
const WINDOW_TOLERANCE = 1e-3;

// A raster larger than this by a side and with no overviews is reported, a smaller one needs none
const OVERVIEW_WARNING_SIZE = 2048;

/**
 * Writes the lon/lat of the tile point to out: x goes from the west side to the east one, y from the north side to
 * the south one, both from 0 to 1.
 */
type TilePointFunc = (x: number, y: number, out: number[]) => void;

const _point = [0, 0];

// Latitude from which a point is taken for a pole, its longitude means nothing there
const POLE_LAT = 90 - 1e-9;

// How far inside the tile, along the tile column, the longitude of a pole is taken
const POLE_STEP = 1e-6;

/**
 * Photometric interpretations that do not store RGB in the samples: CMYK, YCbCr and CIELab.
 * JPEG compressed imagery is usually YCbCr.
 */
const CONVERTED_PHOTOMETRICS = [5, 6, 8];

const PALETTE_PHOTOMETRIC = 3;

const EPSG_CODE = /^(?:urn:ogc:def:crs:)?(?:EPSG:(?:[\d.]*:)?)?(\d+)$/i;

/**
 * Returns the EPSG code of the crs option: a number, "2193", "EPSG:2193" or "urn:ogc:def:crs:EPSG::2193".
 * Another string is a proj4 or WKT definition, it has no code.
 */
export function parseCrsCode(crs?: number | string): number | undefined {
    if (typeof crs === "number") {
        return crs || undefined;
    }

    const match = typeof crs === "string" ? crs.trim().match(EPSG_CODE) : null;

    return match ? parseInt(match[1], 10) : undefined;
}

export class GeoTIFFReader implements IGeoTIFFReader {
    public source: GeoTIFF | null = null;
    public images: GeoTIFFImage[] = [];

    /** Internal transparency mask of every entry of images, null when the file has none */
    public masks: (GeoTIFFImage | null)[] = [];

    public workerPool: Pool | null = null;
    public metadata: IGeoTIFFMetadata | null = null;
    public extentWgs84: Extent = new Extent();
    public nativeBBox: [number, number, number, number] = [0, 0, 0, 0];
    public crsCode: number = 4326;
    /** Whether `crsCode` could be georeferenced, see {@link IGeoTIFFMetadata.crsResolved} */
    public crsResolved: boolean = true;
    public projFunc?: ProjFunc;
    public reverseY: boolean = false;
    public requestLevels: number[] = [];
    public isReady: boolean = false;

    private _poolHandle: IWorkerPoolHandle | null = null;
    private _projHelper: IProjectionHelper | null = null;
    private _convertPhotometric: boolean = false;
    private _activeReads: number = 0;
    private _destroyed: boolean = false;

    constructor(public options: IGeoTIFFReaderParams = {}) {
        this.projFunc = options.projFunc;
    }

    /**
     * Initializes and parses the GeoTIFF source and its overview pyramid.
     */
    public async init(src: GeoTIFFSource): Promise<IGeoTIFFMetadata> {
        let source: GeoTIFF;

        if (typeof src === "string") {
            try {
                source = await fromUrl(src, {
                    blockSize: BLOCK_SIZE,
                    cacheSize: Math.max(
                        1,
                        Math.round(BLOCK_CACHE_BYTES / (this.options.requestOptions?.blockSize || BLOCK_SIZE))
                    ),
                    ...this.options.requestOptions
                });
            } catch (err: any) {
                const reason = await getUrlFailureReason(src, this.options.requestOptions);
                throw Object.assign(new Error(`[GeoTIFFReader] Failed to open ${src}: ${reason || err?.message}`), {
                    cause: err
                });
            }
        } else if (
            src instanceof ArrayBuffer ||
            (typeof ArrayBuffer !== "undefined" && Object.prototype.toString.call(src) === "[object ArrayBuffer]")
        ) {
            source = await fromArrayBuffer(src as ArrayBuffer);
        } else if (ArrayBuffer.isView(src)) {
            const view = src as ArrayBufferView;
            const buf = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
            source = await fromArrayBuffer(buf as ArrayBuffer);
        } else if (
            (typeof Blob !== "undefined" && src instanceof Blob) ||
            (typeof File !== "undefined" && (src as any) instanceof File) ||
            (src && typeof (src as any).slice === "function" && typeof (src as any).size === "number")
        ) {
            source = await fromBlob(src as any);
        } else {
            throw new Error("Invalid GeoTIFF source provided.");
        }

        this.source = source;
        this._destroyed = false;

        // Initialize Web Worker Pool for decoding if supported, releasing a lease
        // a previous init() may have taken
        this._releasePool();
        this._poolHandle = acquireWorkerPool(this.options);
        this.workerPool = this._poolHandle.pool;

        const imageCount = await source.getImageCount();
        this.images = [];

        const maskImages: GeoTIFFImage[] = [];

        for (let i = 0; i < imageCount; i++) {
            const img = await source.getImage(i);

            // In NewSubfileType bit 0 is an overview and bit 2 is a transparency mask
            const subfileType = Number(img.getFileDirectory().getValue("NewSubfileType") ?? 0);
            const isMask = (subfileType & 4) === 4;

            if (isMask) {
                maskImages.push(img);
            } else if (i === 0 || (subfileType & 1) === 1) {
                this.images.push(img);
            }
        }

        // A mask has the size of the level it belongs to
        this.masks = this.images.map(
            (img) =>
                maskImages.find((m) => m.getWidth() === img.getWidth() && m.getHeight() === img.getHeight()) ?? null
        );

        const baseImage = this.images[0];

        if (this.images.length === 1 && Math.max(baseImage.getWidth(), baseImage.getHeight()) > OVERVIEW_WARNING_SIZE) {
            console.warn(
                `[GeoTIFFReader] ${typeof src === "string" ? src : "The GeoTIFF"} has no overviews, a zoomed out tile ` +
                    `reads its whole area in the full resolution. Make it a COG with overviews, e.g. with GDAL: ` +
                    `gdal_translate -of COG in.tif out.tif`
            );
        }

        this.reverseY = this._checkIfReversed(baseImage);

        // Bounding box in native coordinates [minX, minY, maxX, maxY]
        this.nativeBBox = baseImage.getBoundingBox() as [number, number, number, number];
        const [minX, minY, maxX, maxY] = this.nativeBBox;

        // Determine CRS
        const geoKeys = baseImage.getGeoKeys() || {};
        let crsCode = +(geoKeys.ProjectedCSTypeGeoKey || geoKeys.GeographicTypeGeoKey || 0);

        const crs = this.options.crs;
        const forcedCrs = parseCrsCode(crs);
        const definition = !forcedCrs && typeof crs === "string" ? crs.trim() : "";
        const definitionHelper = definition ? getDefinitionProjectionHelper(definition) : null;

        if (definition && !definitionHelper) {
            console.warn(
                `[GeoTIFFReader] crs "${definition}" is neither an EPSG code nor a proj4 or WKT definition, ` +
                    `the GeoTIFF CRS is taken.`
            );
        }

        if (forcedCrs) {
            crsCode = forcedCrs;
        } else if (definitionHelper) {
            crsCode = 0;
        } else if (crsCode === 32767 || crsCode === 65535 || !crsCode) {
            if (minX >= -180.5 && maxX <= 180.5 && minY >= -90.5 && maxY <= 90.5) {
                crsCode = 4326;
            } else {
                crsCode = 3857;
            }
        }
        this.crsCode = crsCode;
        this._projHelper = definitionHelper || (await this._resolveProjection(crsCode));
        this.crsResolved = true;

        // Calculate WGS84 Extent
        if (crsCode === 4326) {
            this.extentWgs84 = new Extent(new LonLat(minX, minY), new LonLat(maxX, maxY));
        } else if (crsCode === 3857 || crsCode === 900913) {
            const swLon = mercator.inverse_lon(minX);
            const swLat = mercator.inverse_lat(minY);
            const neLon = mercator.inverse_lon(maxX);
            const neLat = mercator.inverse_lat(maxY);
            this.extentWgs84 = new Extent(new LonLat(swLon, swLat), new LonLat(neLon, neLat));
        } else if (this._projHelper) {
            const sw = this._projHelper.unproject([minX, minY]);
            const se = this._projHelper.unproject([maxX, minY]);
            const nw = this._projHelper.unproject([minX, maxY]);
            const ne = this._projHelper.unproject([maxX, maxY]);
            const lons = [sw[0], se[0], nw[0], ne[0]];
            const lats = [sw[1], se[1], nw[1], ne[1]];
            this.extentWgs84 = new Extent(
                new LonLat(Math.min(...lons), Math.min(...lats)),
                new LonLat(Math.max(...lons), Math.max(...lats))
            );
        } else {
            console.warn(
                `[GeoTIFFReader] Unrecognized CRS: EPSG:${crsCode}, define it with proj4.defs("EPSG:${crsCode}", "...") ` +
                    `or projFunc. Assuming bounds are lon/lat.`
            );
            this.extentWgs84 = new Extent(new LonLat(minX, minY), new LonLat(maxX, maxY));
            this.crsResolved = false;
        }

        const samplesPerPixel = baseImage.getSamplesPerPixel();

        // GeoTIFF is a color image in another color space, readRGB() returns it as RGB
        const photometric = Number(baseImage.getFileDirectory().getValue("PhotometricInterpretation") ?? 2);
        this._convertPhotometric = CONVERTED_PHOTOMETRICS.indexOf(photometric) !== -1;

        const gdalNoData = parseNoDataValue(baseImage.getGDALNoData());
        let userNoData: number | null | undefined = undefined;
        if (this.options.renderOptions?.nodata !== undefined) {
            userNoData = parseNoDataValue(this.options.renderOptions.nodata);
        } else if (this.options.renderOptions?.noData !== undefined) {
            userNoData = parseNoDataValue(this.options.renderOptions.noData);
        } else if (this.options.nodata !== undefined) {
            userNoData = parseNoDataValue(this.options.nodata);
        } else if (this.options.noData !== undefined) {
            userNoData = parseNoDataValue(this.options.noData);
        }
        const noData = userNoData !== undefined ? userNoData : (gdalNoData ?? null);

        // Sample band min/max statistics from metadata or thumbnail overview
        const bands: Record<number, IBandStats> = {};
        const previewImage = this.images[this.images.length - 1];

        if (samplesPerPixel >= 3) {
            for (let i = 0; i < samplesPerPixel; i++) {
                const bandNum = i + 1;
                const meta = await baseImage.getGDALMetadata(i);
                if (meta?.STATISTICS_MINIMUM && meta?.STATISTICS_MAXIMUM) {
                    bands[bandNum] = {
                        min: parseFloat(String(meta.STATISTICS_MINIMUM)),
                        max: parseFloat(String(meta.STATISTICS_MAXIMUM))
                    };
                } else {
                    bands[bandNum] = { min: 0, max: 255 };
                }
            }
        } else {
            let needsSampling = false;
            for (let i = 0; i < samplesPerPixel; i++) {
                const bandNum = i + 1;
                const meta = await baseImage.getGDALMetadata(i);
                if (meta?.STATISTICS_MINIMUM && meta?.STATISTICS_MAXIMUM) {
                    bands[bandNum] = {
                        min: parseFloat(String(meta.STATISTICS_MINIMUM)),
                        max: parseFloat(String(meta.STATISTICS_MAXIMUM))
                    };
                } else {
                    needsSampling = true;
                }
            }

            if (needsSampling && previewImage) {
                try {
                    const sampleRasters = await previewImage.readRasters({
                        interleave: false,
                        pool: this.workerPool || undefined
                    });
                    for (let i = 0; i < samplesPerPixel; i++) {
                        const bandNum = i + 1;
                        if (!bands[bandNum]) {
                            bands[bandNum] = getRasterMinMax(sampleRasters[i], noData);
                        }
                    }
                } catch {
                    for (let i = 0; i < samplesPerPixel; i++) {
                        const bandNum = i + 1;
                        if (!bands[bandNum]) {
                            bands[bandNum] = { min: 0, max: 255 };
                        }
                    }
                }
            }
        }

        this.metadata = {
            bbox: this.nativeBBox,
            crsCode: this.crsCode,
            crsResolved: this.crsResolved,
            width: baseImage.getWidth(),
            height: baseImage.getHeight(),
            samplesPerPixel,
            noData,
            isTiled: baseImage.isTiled,
            overviewCount: this.images.length,
            bands,
            isImagery: samplesPerPixel >= 3 || photometric === PALETTE_PHOTOMETRIC || baseImage.getBitsPerSample(0) <= 8
        };

        this.isReady = true;
        return this.metadata;
    }

    /**
     * Applies rendering options that affect decoding: nodata masking and the resampling method.
     */
    public setRenderOptions(renderOptions: IGeoTIFFRenderOptions): void {
        this.options.renderOptions = renderOptions;
    }

    public getNativeZoom(rootTileWidth: number, tileSize: number): number {
        if (!this.isReady || !this.metadata) {
            return 0;
        }

        const pixel = this.extentWgs84.getWidth() / this.metadata.width;

        return Math.max(Math.ceil(Math.log2(rootTileWidth / (tileSize * pixel)) - 1e-6), 0);
    }

    /**
     * Reads raster data for a tile and warps it into the tile grid.
     *
     * Source pixel coordinates are calculated in the nodes of a coarse grid and interpolated in between,
     * so rotated grids (UTM and other projected systems) land on the tile without seams.
     *
     * @param segment - The segment of the tile, its extent, projection and points.
     * @param tileSize - Output tile size in pixels.
     * @param readSamples - Band indexes to read.
     * @returns Tile rasters, null for a tile out of the raster. A failed read rejects.
     */
    public async readTileRasters(
        segment: Segment,
        tileSize: number = 256,
        readSamples?: number[]
    ): Promise<DecodedTileData | null> {
        if (this._destroyed) {
            return null;
        }

        this._activeReads++;

        try {
            return await this._readTileRasters(segment, tileSize, readSamples);
        } finally {
            this._activeReads--;
            if (this._destroyed && this._activeReads === 0) {
                this._releasePool();
            }
        }
    }

    private async _readTileRasters(
        segment: Segment,
        tileSize: number = 256,
        readSamples?: number[]
    ): Promise<DecodedTileData | null> {
        if (!this.isReady || !this.source || this.images.length === 0) {
            return null;
        }

        // 1. Check spatial intersection with WGS84 extent
        if (!this.extentWgs84.overlaps(segment.getExtentLonLat())) {
            return null;
        }

        const [nativeWest, nativeSouth, nativeEast, nativeNorth] = this.nativeBBox;
        const nativeWidth = nativeEast - nativeWest;
        const nativeHeight = nativeNorth - nativeSouth;
        if (nativeWidth <= 0 || nativeHeight <= 0) return null;

        // 2. Sample the tile with a coarse grid: every node gets its position inside the raster,
        // normalized to 0..1, where u grows to the east and v grows down the raster rows.
        const grid = this._createTileGrid(segment, tileSize);
        if (!grid) return null;

        const { uMin, uMax, vMin, vMax } = grid;

        if (uMax < 0 || uMin > 1 || vMax < 0 || vMin > 1) {
            return null;
        }

        // 3. Select the overview whose resolution matches the tile resolution
        const overviewIndex = this._selectOverviewIndex(grid, tileSize);
        const image = this.images[overviewIndex];

        if (!image) return null;

        const mask = this.masks[overviewIndex];

        const imgWidth = image.getWidth();
        const imgHeight = image.getHeight();

        // 4. Source window covers the whole projected tile boundary. Bilinear takes the next pixels too, with
        // a one pixel margin, nearest takes the tile pixels only, so a raster aligned to the tiles is read
        // tile by tile. A tile may be larger than the raster itself, so the window is clamped to the image.
        const margin = this.options.renderOptions?.resampleMethod === "bilinear" ? 1 : 0;
        const winX0 = Math.max(0, Math.floor(Math.max(0, uMin) * imgWidth + WINDOW_TOLERANCE) - margin);
        const winY0 = Math.max(0, Math.floor(Math.max(0, vMin) * imgHeight + WINDOW_TOLERANCE) - margin);
        const winX1 = Math.min(imgWidth, Math.ceil(Math.min(1, uMax) * imgWidth - WINDOW_TOLERANCE) + margin);
        const winY1 = Math.min(imgHeight, Math.ceil(Math.min(1, vMax) * imgHeight - WINDOW_TOLERANCE) + margin);

        if (winX1 <= winX0 || winY1 <= winY0) {
            return null;
        }

        const options: ReadRastersOptions & { interleave: false } = {
            window: [winX0, winY0, winX1, winY1],
            pool: this.workerPool || undefined,
            fillValue: this._getFillValue(),
            interleave: false
        };

        if (readSamples && readSamples.length > 0) {
            options.samples = readSamples;
        }

        const read = () =>
            Promise.all([
                // readRGB() converts the samples of a non RGB color space and returns R, G and B
                this._convertPhotometric
                    ? image.readRGB({
                          window: options.window,
                          pool: options.pool,
                          interleave: false
                      })
                    : image.readRasters(options),
                // The mask covers the same window as the image and marks the valid pixels of the file
                mask
                    ? mask.readRasters({
                          window: options.window,
                          pool: options.pool,
                          samples: [0],
                          interleave: false
                      })
                    : undefined
            ]);

        // Concurrent reads may lose their blocks when the block cache is full, geotiff throws AggregateError then,
        // the second read loads them again. Other errors go to the caller, a failed tile is not taken as empty.
        const [rasters, maskRasters] = await read().catch((err) => {
            if (err instanceof AggregateError) {
                return read();
            }
            throw err;
        });
        const maskRaster = maskRasters?.[0];

        const win: [number, number, number, number] = [winX0, winY0, winX1, winY1];

        // Tile pixels of a raster on the tile grid are the image ones, nearest takes them as they are
        const origin = margin === 0 ? this._getAlignedOrigin(grid, imgWidth, imgHeight, tileSize) : null;

        let tileRasters: Float32Array[] | null;

        if (origin) {
            tileRasters = this._copyRasters(rasters, origin, win, tileSize, maskRaster);
        } else {
            const p: IWarpParams = {
                rasters,
                gridU: grid.gridU,
                gridV: grid.gridV,
                gridSize: grid.gridSize,
                imgWidth,
                imgHeight,
                window: win,
                tileSize,
                bilinear: margin === 1,
                nodata: this._getEffectiveNoData(),
                maskRaster
            };
            const worker = getRasterWorker();
            tileRasters = worker ? await worker.warp(p) : warpRasters(p);
        }

        if (!tileRasters) {
            return null;
        }

        return {
            rasters: tileRasters,
            width: tileSize,
            height: tileSize,
            dstX: 0,
            dstY: 0,
            tileSize,
            window: [winX0, winY0, winX1, winY1],
            isRGB: false
        };
    }

    /**
     * Returns the projection helper of the CRS, null if there is none. A projection that proj4 does not know is
     * taken from the EPSG registry first, so the source is read once. Lon/lat and Web Mercator need no helper.
     */
    protected async _resolveProjection(crsCode: number): Promise<IProjectionHelper | null> {
        let helper = getProjectionHelper(crsCode, this.projFunc),
            lonLatOrMercator = crsCode === 4326 || crsCode === 3857 || crsCode === 900913;

        if (!helper && !lonLatOrMercator && (await defineProjection(crsCode))) {
            helper = getProjectionHelper(crsCode, this.projFunc);
        }

        return helper;
    }

    /**
     * Projects a lon/lat point into the raster coordinates, normalized to 0..1.
     */
    protected _projectToRaster(lon: number, lat: number): [number, number] {
        const [nativeWest, nativeSouth, nativeEast, nativeNorth] = this.nativeBBox;

        let x: number, y: number;

        if (this.crsCode === 4326) {
            x = lon;
            y = lat;
        } else if (this.crsCode === 3857 || this.crsCode === 900913) {
            x = mercator.forward_lon(lon);
            y = mercator.forward_lat(lat);
        } else if (this._projHelper) {
            const p = this._projHelper.project([lon, lat]);
            x = p[0];
            y = p[1];
        } else {
            x = lon;
            y = lat;
        }

        const u = (x - nativeWest) / (nativeEast - nativeWest);
        const v = this.reverseY
            ? (y - nativeSouth) / (nativeNorth - nativeSouth)
            : (nativeNorth - y) / (nativeNorth - nativeSouth);

        return [u, v];
    }

    private _buildGrid(point: TilePointFunc, gridSize: number): TileGrid {
        const side = gridSize + 1;
        const gridU = new Float64Array(side * side);
        const gridV = new Float64Array(side * side);

        let uMin = Infinity,
            uMax = -Infinity,
            vMin = Infinity,
            vMax = -Infinity;

        for (let j = 0; j < side; j++) {
            for (let i = 0; i < side; i++) {
                point(i / gridSize, j / gridSize, _point);
                const [u, v] = this._projectToRaster(_point[0], _point[1]);
                const n = j * side + i;

                gridU[n] = u;
                gridV[n] = v;

                if (u < uMin) uMin = u;
                if (u > uMax) uMax = u;
                if (v < vMin) vMin = v;
                if (v > vMax) vMax = v;
            }
        }

        return { gridU, gridV, gridSize, uMin, uMax, vMin, vMax };
    }

    /**
     * Interpolation error of the grid, measured in tile pixels.
     * In every cell the interpolated center is compared with the exact projection of that center.
     */
    private _gridError(grid: TileGrid, point: TilePointFunc, tileSize: number): number {
        const baseWidth = this.images[0].getWidth();
        const baseHeight = this.images[0].getHeight();
        const { gridU, gridV, gridSize } = grid;
        const side = gridSize + 1;
        const cellSize = tileSize / gridSize;

        let maxError = 0;

        for (let j = 0; j < gridSize; j++) {
            for (let i = 0; i < gridSize; i++) {
                point((i + 0.5) / gridSize, (j + 0.5) / gridSize, _point);
                const [u, v] = this._projectToRaster(_point[0], _point[1]);

                const n00 = j * side + i;
                const n10 = n00 + 1;
                const n01 = n00 + side;
                const n11 = n01 + 1;

                const du = ((gridU[n00] + gridU[n10] + gridU[n01] + gridU[n11]) / 4 - u) * baseWidth;
                const dv = ((gridV[n00] + gridV[n10] + gridV[n01] + gridV[n11]) / 4 - v) * baseHeight;

                const dx = Math.hypot((gridU[n10] - gridU[n00]) * baseWidth, (gridV[n10] - gridV[n00]) * baseHeight);
                const dy = Math.hypot((gridU[n01] - gridU[n00]) * baseWidth, (gridV[n01] - gridV[n00]) * baseHeight);

                const density = Math.min(dx, dy) / cellSize;

                if (density > 0) {
                    maxError = Math.max(maxError, Math.hypot(du, dv) / density);
                }
            }
        }

        return maxError;
    }

    /**
     * Builds the sampling grid, refining it until the interpolation error becomes small enough.
     * Almost affine cases, such as a UTM raster on a zoomed in tile, stay on the coarsest grid.
     */
    private _createTileGrid(segment: Segment, tileSize: number): TileGrid | null {
        const point = this._createSegmentPointFunc(segment);

        let grid = this._buildGrid(point, GRID_MIN_SIZE);

        while (grid.gridSize < GRID_MAX_SIZE && this._gridError(grid, point, tileSize) > GRID_MAX_ERROR) {
            grid = this._buildGrid(point, grid.gridSize * 2);
        }

        if (!Number.isFinite(grid.uMin) || !Number.isFinite(grid.vMin)) {
            return null;
        }

        return grid;
    }

    /**
     * Tile points from the segment itself, so any segment projection goes, a cube tile is not a lon/lat rectangle.
     * The longitudes stay next to the one of the tile center, so a tile on the antimeridian doesn't jump across the
     * raster. A point on a pole takes the longitude of the point next to it down its tile column: a column of a
     * lon/lat tile keeps its own, a cube tile corner takes the one of its side.
     */
    protected _createSegmentPointFunc(segment: Segment): TilePointFunc {
        const e = segment.getExtent(),
            west = e.southWest.lon,
            north = e.northEast.lat,
            width = e.getWidth(),
            height = e.getHeight(),
            centerLon = segment.getLonLat(west + width * 0.5, north - height * 0.5).lon;

        return (x, y, out) => {
            const p = segment.getLonLat(west + width * x, north - height * y);

            let lon = p.lon;

            if (Math.abs(p.lat) > POLE_LAT) {
                lon = segment.getLonLat(
                    west + width * x,
                    north - height * (y + (y < 0.5 ? POLE_STEP : -POLE_STEP))
                ).lon;
            }

            if (lon - centerLon > 180) {
                lon -= 360;
            } else if (lon - centerLon < -180) {
                lon += 360;
            }

            out[0] = lon;
            out[1] = p.lat;
        };
    }

    private _selectOverviewIndex(grid: TileGrid, tileSize: number): number {
        if (this.images.length <= 1) {
            return 0;
        }

        const { gridU, gridV, gridSize, uMin, uMax, vMin, vMax } = grid;
        const baseWidth = this.images[0].getWidth();
        const baseHeight = this.images[0].getHeight();
        const side = gridSize + 1;
        const cellSize = tileSize / gridSize;

        // How many full resolution source pixels fall into one tile pixel by the shorter axis of its footprint.
        // Near a pole of a lon/lat raster the columns converge and a tile pixel crosses many of them, the rows
        // keep the resolution of the data there.
        let density = 0;
        for (let j = 0; j < gridSize; j++) {
            for (let i = 0; i < gridSize; i++) {
                const n = j * side + i;
                const au = (gridU[n + 1] - gridU[n]) * baseWidth;
                const av = (gridV[n + 1] - gridV[n]) * baseHeight;
                const bu = (gridU[n + side] - gridU[n]) * baseWidth;
                const bv = (gridV[n + side] - gridV[n]) * baseHeight;
                const p = au * au + av * av + bu * bu + bv * bv;
                const d = 2 * Math.abs(au * bv - av * bu);
                density = Math.max(density, (Math.sqrt(p + d) - Math.sqrt(Math.max(p - d, 0))) / (2 * cellSize));
            }
        }

        let index = 0;

        if (density > 1) {
            const maxFactor = density * OVERVIEW_RESOLUTION_TOLERANCE;

            for (let i = this.images.length - 1; i > 0; i--) {
                if (baseWidth / this.images[i].getWidth() <= maxFactor) {
                    index = i;
                    break;
                }
            }
        }

        const windowWidth = Math.min(uMax, 1) - Math.max(uMin, 0);
        const windowHeight = Math.min(vMax, 1) - Math.max(vMin, 0);
        const budget = READ_BUDGET_TILES * tileSize * tileSize;

        while (
            index < this.images.length - 1 &&
            windowWidth * this.images[index].getWidth() * windowHeight * this.images[index].getHeight() > budget
        ) {
            index++;
        }

        return index;
    }

    /**
     * Returns the image column and row of the tile when tile pixels match the source grid, so its rows are copied
     * without resampling; otherwise null.
     */
    private _getAlignedOrigin(
        grid: TileGrid,
        imgWidth: number,
        imgHeight: number,
        tileSize: number
    ): [number, number] | null {
        const { gridU, gridV, gridSize } = grid;
        const side = gridSize + 1;
        const cellSize = tileSize / gridSize;
        const col0 = Math.round(gridU[0] * imgWidth);
        const row0 = Math.round(gridV[0] * imgHeight);

        for (let j = 0; j < side; j++) {
            for (let i = 0; i < side; i++) {
                const n = j * side + i;
                if (
                    Math.abs(gridU[n] * imgWidth - col0 - i * cellSize) > WINDOW_TOLERANCE ||
                    Math.abs(gridV[n] * imgHeight - row0 - j * cellSize) > WINDOW_TOLERANCE
                ) {
                    return null;
                }
            }
        }

        return [col0, row0];
    }

    /**
     * Returns the tile rasters copied from the window rows starting at the origin, the same as the nearest
     * resampling gives; tile pixels out of the image stay NaN.
     */
    private _copyRasters(
        rasters: TypedArray[],
        origin: [number, number],
        window: [number, number, number, number],
        tileSize: number,
        maskRaster?: TypedArray
    ): Float32Array[] {
        const [col0, row0] = origin;
        const [winX0, winY0, winX1, winY1] = window;
        const winWidth = winX1 - winX0;

        const nodata = this._getEffectiveNoData();
        const checkNoData = nodata !== null ? getFastNoDataChecker(nodata) : null;

        // Tile pixels inside the window, the window is the tile clamped to the image
        const x0 = Math.max(0, winX0 - col0);
        const x1 = Math.min(tileSize, winX1 - col0);
        const y0 = Math.max(0, winY0 - row0);
        const y1 = Math.min(tileSize, winY1 - row0);

        const out: Float32Array[] = [];

        for (let b = 0; b < rasters.length; b++) {
            const src = rasters[b];
            const dst = new Float32Array(tileSize * tileSize).fill(NaN);

            for (let y = y0; y < y1; y++) {
                let s = (row0 + y - winY0) * winWidth + col0 + x0 - winX0;
                for (let d = y * tileSize + x0, end = y * tileSize + x1; d < end; d++, s++) {
                    const val = src[s];
                    if ((maskRaster && !maskRaster[s]) || (checkNoData ? checkNoData(val) : Number.isNaN(val))) {
                        continue;
                    }
                    dst[d] = val;
                }
            }

            out.push(dst);
        }

        return out;
    }

    /**
     * NoData value that masks pixels, or null when masking is turned off.
     * Layer options take precedence over the file metadata.
     */
    private _getEffectiveNoData(): number | null {
        let userNoData: number | null | undefined = undefined;

        if (this.options.renderOptions?.nodata !== undefined) {
            userNoData = parseNoDataValue(this.options.renderOptions.nodata);
        } else if (this.options.renderOptions?.noData !== undefined) {
            userNoData = parseNoDataValue(this.options.renderOptions.noData);
        } else if (this.options.nodata !== undefined) {
            userNoData = parseNoDataValue(this.options.nodata);
        } else if (this.options.noData !== undefined) {
            userNoData = parseNoDataValue(this.options.noData);
        }

        if (userNoData !== undefined) {
            return userNoData !== null && !Number.isNaN(userNoData) ? userNoData : null;
        }

        const metaNoData = this.metadata?.noData;
        return metaNoData !== null && metaNoData !== undefined && !Number.isNaN(metaNoData) ? metaNoData : null;
    }

    private _getFillValue(): number | undefined {
        return this._getEffectiveNoData() ?? undefined;
    }

    private _checkIfReversed(image: GeoTIFFImage): boolean {
        const fileDirectory = image.getFileDirectory();

        const pixelScale = fileDirectory.getValue("ModelPixelScale");

        if (pixelScale && pixelScale[1] < 0) {
            return true;
        }

        const transform = fileDirectory.getValue("ModelTransformation");

        if (transform && transform[7] > transform[3]) {
            return true;
        }

        return false;
    }

    private _releasePool(): void {
        if (this._poolHandle) {
            this._poolHandle.release();
            this._poolHandle = null;
        }
        this.workerPool = null;
    }

    /**
     * Cleans up worker pool and cached images.
     */
    public destroy(): void {
        this._destroyed = true;
        this.images = [];
        this.masks = [];
        this.source = null;
        this.isReady = false;

        if (this._activeReads === 0) {
            this._releasePool();
        }
    }
}
