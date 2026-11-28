import { vi } from "vitest";
import { EmptyTerrain } from "../../src/terrain/EmptyTerrain";
import { GlobusTerrain } from "../../src/terrain/GlobusTerrain";
import { RgbTerrain } from "../../src/terrain/RgbTerrain";
import { MapterhornTerrain } from "../../src/terrain/MapterhornTerrain";
import { ProceduralTerrain } from "../../src/terrain/ProceduralTerrain";
import { Extent } from "../../src/Extent";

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
