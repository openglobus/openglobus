import { vi } from "vitest";
import { EmptyTerrain } from "../../src/terrain/EmptyTerrain";
import { GlobusTerrain } from "../../src/terrain/GlobusTerrain";
import { RgbTerrain } from "../../src/terrain/RgbTerrain";
import { MapterhornTerrain } from "../../src/terrain/MapterhornTerrain";
import { ProceduralTerrain } from "../../src/terrain/ProceduralTerrain";
import { GlobusRgbTerrain } from "../../src/terrain/GlobusRgbTerrain";
import { Extent } from "../../src/Extent";
import { LonLat } from "../../src/LonLat";

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each([
    ["EmptyTerrain", () => new EmptyTerrain()],
    ["GlobusTerrain", () => new GlobusTerrain("")],
    ["RgbTerrain", () => new RgbTerrain(null)],
    ["MapterhornTerrain", () => new MapterhornTerrain(null)],
    ["ProceduralTerrain", () => new ProceduralTerrain(null, { getHeights: () => null })]
])("%s on the planet", (_, create) => {
    test("is bound to it and unbound with the loading stopped and the cache cleared", () => {
        const terrain = create(),
            planet = {};

        terrain._bindPlanet(planet);
        expect(terrain._planet).toBe(planet);

        const abortLoading = vi.spyOn(terrain, "abortLoading"),
            clearCache = vi.spyOn(terrain, "clearCache");

        terrain._unbindPlanet();

        expect(abortLoading).toHaveBeenCalledTimes(1);
        expect(clearCache).toHaveBeenCalledTimes(1);
        expect(terrain._planet).toBe(null);
    });
});

test("GlobusTerrain unbound has no loads and no tiles", () => {
    const terrain = new GlobusTerrain("");
    const abortAll = vi.spyOn(terrain.loader, "abortAll");

    terrain._bindPlanet({});
    terrain.setElevationCache("0_0_0", { heights: new Float32Array(4), extent: new Extent() });
    expect(terrain.getCacheInfo().tiles).toBe(1);

    terrain._unbindPlanet();

    expect(abortAll).toHaveBeenCalled();
    expect(terrain.getCacheInfo().tiles).toBe(0);
});

describe.each([
    ["GlobusTerrain", () => new GlobusTerrain("")],
    ["GlobusRgbTerrain", () => new GlobusRgbTerrain()]
])("%s height request", (_, create) => {
    function bind() {
        const terrain = create();
        terrain._bindPlanet({
            quadTreeStrategy: {
                getTileXY: (lonLat, z) => [1, 1, z, 0],
                getLonLatTileOffset: () => [0, 0]
            }
        });
        let answer;
        terrain.loader.fetch = () => ({ then: (cb) => (answer = cb) });
        return { terrain, answer: (response) => answer(response) };
    }

    test.each(["error", "ready"])("answered with %s after the planet is destroyed calls nothing", (status) => {
        const { terrain, answer } = bind(),
            callback = vi.fn();

        terrain.getHeightAsync(new LonLat(10, 10), callback, 12);
        terrain._unbindPlanet();

        expect(() => answer({ status, data: null })).not.toThrow();
        expect(callback).not.toHaveBeenCalled();
    });

    test("made on the unbound terrain calls nothing", () => {
        const { terrain } = bind(),
            callback = vi.fn();

        terrain._unbindPlanet();

        expect(terrain.getHeightAsync(new LonLat(10, 10), callback, 12)).toBe(false);
        expect(callback).not.toHaveBeenCalled();
    });
});

test("ProceduralTerrain height request made on the unbound terrain calls nothing", () => {
    const terrain = new ProceduralTerrain(null, { getHeights: () => null }),
        callback = vi.fn();

    terrain._bindPlanet({});
    terrain._unbindPlanet();

    expect(terrain.getHeightAsync(new LonLat(10, 10), callback, 12)).toBe(false);
    expect(callback).not.toHaveBeenCalled();
});
