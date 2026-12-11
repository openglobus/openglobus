import { Extent } from "../../Extent";
import { LonLat } from "../../LonLat";
import * as mercator from "../../mercator";
import { getFastNoDataChecker, parseNoDataValue } from "./ColorScale";
import { warpRasters } from "./warp";
import type { IWarpParams } from "./warp";
import { getProjectionHelper, type IProjectionHelper } from "./utm";
import type { Segment } from "../../segment/Segment";
import { defineProjection } from "../../proj/epsgIo";
import { getRasterWorker } from "../../utils/RasterWorker";
import type { TypedArray } from "../../utils/shared";
import type {
    DecodedTileData,
    IGeoTIFFMetadata,
    IGeoTIFFRenderOptions,
    IRasterReader,
    IRasterReaderParams,
    ProjFunc
} from "./types";

/**
 * Sampling grid of a tile, source pixel positions are interpolated between its nodes.
 */
export interface TileGrid {
    gridU: Float64Array;
    gridV: Float64Array;
    gridSize: number;
    uMin: number;
    uMax: number;
    vMin: number;
    vMax: number;
}

/**
 * Window rasters of a level, one by sample, and the valid pixels of the window if the source has a mask.
 */
export interface IRasterWindow {
    rasters: TypedArray[];
    mask?: TypedArray;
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

const OVERVIEW_RESOLUTION_TOLERANCE = 1.4;

// The most source pixels a tile reads, in tiles, a coarser overview is taken for a larger window
const READ_BUDGET_TILES = 16;

/**
 * Reading optimization in source pixels. The projected tile edge on a pixel edge lands a bit off it, so
 * the window takes the next pixel row or column, and the next source tiles are read and decoded too.
 * The tolerance keeps the window on the tile pixels, the heights and colors are the same without it.
 */
const WINDOW_TOLERANCE = 1e-3;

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

/**
 * Whether a bounding box [minX, minY, maxX, maxY] fits into the lon/lat range.
 */
export function isLonLatBBox(bbox: [number, number, number, number]): boolean {
    const [minX, minY, maxX, maxY] = bbox;
    return minX >= -180.5 && maxX <= 180.5 && minY >= -90.5 && maxY <= 90.5;
}

/**
 * Reads a georeferenced raster pyramid into map tiles.
 *
 * The base class projects the tile into the raster, selects the pyramid level and the source window, and
 * resamples the window into the tile. A subclass opens the source and reads the window of a level.
 */
export abstract class RasterReader<P extends IRasterReaderParams = IRasterReaderParams> implements IRasterReader<P> {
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

    protected _projHelper: IProjectionHelper | null = null;
    protected _activeReads: number = 0;
    protected _destroyed: boolean = false;
    protected _warnedLargeWindow: boolean = false;

    /**
     * Largest source window side in tile sizes, a tile with a larger window is left empty. No limit by default.
     * A source without coarse enough levels would otherwise read and decode a window much larger than the tile.
     * The window is the tile footprint in the level before it is clamped to the image, so all tiles of a zoom
     * are left empty or shown alike, and a level that fits the limit as a whole is always read.
     */
    protected _maxWindowTiles: number = Infinity;

    /**
     * Whether the raster wraps around in x, as a global lon/lat raster of 360 degrees. Its windows then go past the
     * image sides, and _readWindow reads the columns there from the other side.
     */
    protected _wrapX: boolean = false;

    /** Reader name in the log messages */
    protected _logName: string = "RasterReader";

    constructor(public options: P = {} as P) {
        this.projFunc = options.projFunc;
    }

    /**
     * Opens the source and reads its metadata.
     */
    public abstract init(src?: unknown): Promise<IGeoTIFFMetadata>;

    /**
     * Number of the pyramid levels, 0 when the source is not open.
     */
    protected abstract _levelCount(): number;

    /**
     * Width and height of a pyramid level, level 0 has the full resolution, next levels are coarser.
     */
    protected abstract _levelSize(level: number): [number, number];

    /**
     * Reads the window [x0, y0, x1, y1] of a pyramid level, one raster by sample.
     *
     * @param level - Pyramid level.
     * @param window - Window in the level pixels.
     * @param samples - Sample indexes to read, all samples when not set.
     */
    protected abstract _readWindow(
        level: number,
        window: [number, number, number, number],
        samples?: number[]
    ): Promise<IRasterWindow>;

    /**
     * Releases the decoding resources once the reader is destroyed and the last read is over.
     */
    protected _release(): void {}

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
                this._release();
            }
        }
    }

    private async _readTileRasters(
        segment: Segment,
        tileSize: number = 256,
        readSamples?: number[]
    ): Promise<DecodedTileData | null> {
        if (!this.isReady || this._levelCount() === 0) {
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

        if (overviewIndex >= this._levelCount()) return null;

        const [imgWidth, imgHeight] = this._levelSize(overviewIndex);

        // 4. Source window covers the whole projected tile boundary. Bilinear takes the next pixels too, with
        // a one pixel margin, nearest takes the tile pixels only, so a raster aligned to the tiles is read
        // tile by tile. A tile may be larger than the raster itself, so the window is clamped to the image.
        const margin = this.options.renderOptions?.resampleMethod === "bilinear" ? 1 : 0;
        const winX0 = this._wrapX
            ? Math.floor(uMin * imgWidth + WINDOW_TOLERANCE) - margin
            : Math.max(0, Math.floor(Math.max(0, uMin) * imgWidth + WINDOW_TOLERANCE) - margin);
        const winY0 = Math.max(0, Math.floor(Math.max(0, vMin) * imgHeight + WINDOW_TOLERANCE) - margin);
        const winX1 = this._wrapX
            ? Math.ceil(uMax * imgWidth - WINDOW_TOLERANCE) + margin
            : Math.min(imgWidth, Math.ceil(Math.min(1, uMax) * imgWidth - WINDOW_TOLERANCE) + margin);
        const winY1 = Math.min(imgHeight, Math.ceil(Math.min(1, vMax) * imgHeight - WINDOW_TOLERANCE) + margin);

        if (winX1 <= winX0 || winY1 <= winY0) {
            return null;
        }

        // The footprint is not clamped to the image: a tile on the image edge has the same limit as an inner one
        const maxWindowArea = (tileSize * this._maxWindowTiles) ** 2;
        // This condition is true when the coarsest level is too fine for the tile, so its tiles are shown closer.
        // It will never be tru for GeoTIFFs with overviews, but could be for a single level raster with a very high resolution,
        // such as GeoZarrs.
        if (
            imgWidth * imgHeight > maxWindowArea &&
            (uMax - uMin) * imgWidth * (vMax - vMin) * imgHeight > maxWindowArea
        ) {
            if (!this._warnedLargeWindow) {
                this._warnedLargeWindow = true;
                console.warn(
                    `[${this._logName}] The coarsest level ${overviewIndex} (${imgWidth}x${imgHeight}) is too fine for ` +
                        `the view, its tiles are shown closer.`
                );
            }
            return null;
        }

        const win: [number, number, number, number] = [winX0, winY0, winX1, winY1];

        const { rasters, mask: maskRaster } = await this._readWindow(
            overviewIndex,
            win,
            readSamples && readSamples.length > 0 ? readSamples : undefined
        );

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
                maskRaster,
                wrapX: this._wrapX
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
     * Sets the native bounding box and the CRS, and calculates the WGS84 extent of the raster.
     *
     * @param bbox - Bounding box in the native coordinates [minX, minY, maxX, maxY].
     * @param crsCode - EPSG code of the native coordinates, 0 when they are given by a definition.
     * @param helper - Projection helper of a proj4 or WKT definition, it takes the place of the code.
     */
    protected async _setGeoreference(
        bbox: [number, number, number, number],
        crsCode: number,
        helper?: IProjectionHelper | null
    ): Promise<void> {
        this.nativeBBox = bbox;
        const [minX, minY, maxX, maxY] = bbox;

        this.crsCode = crsCode;
        this._projHelper = helper || (await this._resolveProjection(crsCode));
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
                `[${this._logName}] Unrecognized CRS: EPSG:${crsCode}, define it with proj4.defs("EPSG:${crsCode}", "...") ` +
                    `or projFunc. Assuming bounds are lon/lat.`
            );
            this.extentWgs84 = new Extent(new LonLat(minX, minY), new LonLat(maxX, maxY));
            this.crsResolved = false;
        }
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
        const [baseWidth, baseHeight] = this._levelSize(0);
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
     * lon/lat tile keeps its own, a cube tile corner takes the one of its side. Then the whole tile is moved by
     * _tileLonShift.
     */
    protected _createSegmentPointFunc(segment: Segment): TilePointFunc {
        const e = segment.getExtent(),
            west = e.southWest.lon,
            north = e.northEast.lat,
            width = e.getWidth(),
            height = e.getHeight(),
            centerLon = segment.getLonLat(west + width * 0.5, north - height * 0.5).lon,
            lonLat = segment.getExtentLonLat(),
            shift = this._tileLonShift(lonLat.southWest.lon, lonLat.northEast.lon);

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

            out[0] = lon + shift;
            out[1] = p.lat;
        };
    }

    /**
     * Degrees added to the longitudes of the whole tile before they are projected into the raster, so a raster of
     * 0..360 longitudes takes a western tile without a cut at its edges.
     */
    protected _tileLonShift(_west: number, _east: number): number {
        return 0;
    }

    private _selectOverviewIndex(grid: TileGrid, tileSize: number): number {
        const levelCount = this._levelCount();

        if (levelCount <= 1) {
            return 0;
        }

        const { gridU, gridV, gridSize, uMin, uMax, vMin, vMax } = grid;
        const [baseWidth, baseHeight] = this._levelSize(0);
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

            for (let i = levelCount - 1; i > 0; i--) {
                if (baseWidth / this._levelSize(i)[0] <= maxFactor) {
                    index = i;
                    break;
                }
            }
        }

        const windowWidth = Math.min(uMax, 1) - Math.max(uMin, 0);
        const windowHeight = Math.min(vMax, 1) - Math.max(vMin, 0);
        const budget = READ_BUDGET_TILES * tileSize * tileSize;

        while (
            index < levelCount - 1 &&
            windowWidth * this._levelSize(index)[0] * windowHeight * this._levelSize(index)[1] > budget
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
     * NoData value set in the options, null when masking is turned off, undefined when it is not set.
     */
    protected _getUserNoData(): number | null | undefined {
        if (this.options.renderOptions?.nodata !== undefined) {
            return parseNoDataValue(this.options.renderOptions.nodata);
        } else if (this.options.renderOptions?.noData !== undefined) {
            return parseNoDataValue(this.options.renderOptions.noData);
        } else if (this.options.nodata !== undefined) {
            return parseNoDataValue(this.options.nodata);
        } else if (this.options.noData !== undefined) {
            return parseNoDataValue(this.options.noData);
        }
        return undefined;
    }

    /**
     * NoData value that masks pixels, or null when masking is turned off.
     * Layer options take precedence over the file metadata.
     */
    protected _getEffectiveNoData(): number | null {
        const userNoData = this._getUserNoData();

        if (userNoData !== undefined) {
            return userNoData !== null && !Number.isNaN(userNoData) ? userNoData : null;
        }

        const metaNoData = this.metadata?.noData;
        return metaNoData !== null && metaNoData !== undefined && !Number.isNaN(metaNoData) ? metaNoData : null;
    }

    protected _getFillValue(): number | undefined {
        return this._getEffectiveNoData() ?? undefined;
    }

    /**
     * Stops reading, the decoding resources are released once the last read is over.
     */
    public destroy(): void {
        this._destroyed = true;
        this.isReady = false;

        if (this._activeReads === 0) {
            this._release();
        }
    }
}
