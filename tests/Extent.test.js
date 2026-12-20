import { Extent } from "../src/Extent";
import { LonLat } from "../src/LonLat";
import { wgs84 } from "../src/ellipsoid/wgs84";
import * as mercator from "../src/mercator";

test("Testing Extent", () => {
    const extent = new Extent();
    Extent.createByCoordinates([]);
    Extent.FULL_MERC;
    Extent.NORTH_POLE_DEG;
    Extent.SOUTH_POLE_DEG;
    expect(extent).toBeTruthy();

});

test("Testing Extent fromTile", () => {

    function getTileX(extent) {
        return Math.round(
            Math.abs(-mercator.POLE - extent.southWest.lon) / (extent.northEast.lon - extent.southWest.lon)
        );
    }

    function getTileY(extent) {
        return Math.round(
            Math.abs(mercator.POLE - extent.northEast.lat) / (extent.northEast.lat - extent.southWest.lat)
        );
    }

    function doTest(x, y, z) {

        let srcX = x,
            srcY = y,
            srcZ = z;

        let ext = Extent.fromTile(srcX, srcY, srcZ);

        let resX = getTileX(ext),
            resY = getTileY(ext);

        expect(resX).toStrictEqual(srcX);
        expect(resY).toStrictEqual(srcY);
    }


    for (let z = 0; z < 5; z++) {
        let size = Math.pow(2, z);
        for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
                doTest(x, y, z);
            }
        }
    }
});

describe("Extent.getCartesianBounds", () => {
    const corners = (e) => [
        [e.southWest.lon, e.southWest.lat],
        [e.southWest.lon, e.northEast.lat],
        [e.northEast.lon, e.northEast.lat],
        [e.northEast.lon, e.southWest.lat]
    ];

    test("contains every point of the extent, not only its corners", () => {
        for (const [w, s, e, n] of [
            [-45, -10, 45, 10],
            [-180, -90, 180, 90],
            [100, -30, 170, 30],
            [60, 20, 120, 40],
            [10, 20, 30, 40]
        ]) {
            const extent = new Extent(new LonLat(w, s), new LonLat(e, n));
            const [xmin, ymin, zmin, xmax, ymax, zmax] = extent.getCartesianBounds(wgs84);
            for (let i = 0; i <= 40; i++) {
                for (let j = 0; j <= 40; j++) {
                    const p = wgs84.lonLatToCartesian(new LonLat(w + ((e - w) * i) / 40, s + ((n - s) * j) / 40));
                    expect(p.x).toBeGreaterThanOrEqual(xmin - 1e-6);
                    expect(p.x).toBeLessThanOrEqual(xmax + 1e-6);
                    expect(p.y).toBeGreaterThanOrEqual(ymin - 1e-6);
                    expect(p.y).toBeLessThanOrEqual(ymax + 1e-6);
                    expect(p.z).toBeGreaterThanOrEqual(zmin - 1e-6);
                    expect(p.z).toBeLessThanOrEqual(zmax + 1e-6);
                }
            }
        }
    });

    test("reaches the equator at longitude 0 inside the extent", () => {
        const extent = new Extent(new LonLat(-45, -10), new LonLat(45, 10));
        const b = extent.getCartesianBounds(wgs84);
        expect(b[3]).toBeCloseTo(wgs84.lonLatToCartesian(new LonLat(0, 0)).x, 6);
    });

    test("matches the corners when the extent crosses neither the equator nor a quarter meridian", () => {
        const extent = new Extent(new LonLat(10, 20), new LonLat(30, 40));
        const pts = corners(extent).map(([lon, lat]) => wgs84.lonLatToCartesian(new LonLat(lon, lat)));
        const b = extent.getCartesianBounds(wgs84);
        expect(b).toEqual([
            Math.min(...pts.map((p) => p.x)),
            Math.min(...pts.map((p) => p.y)),
            Math.min(...pts.map((p) => p.z)),
            Math.max(...pts.map((p) => p.x)),
            Math.max(...pts.map((p) => p.y)),
            Math.max(...pts.map((p) => p.z))
        ]);
    });
});
