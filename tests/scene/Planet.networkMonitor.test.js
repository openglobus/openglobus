import { Planet } from "../../src/scene/Planet";
import { GlobusTerrain } from "../../src/terrain/GlobusTerrain";
import { NetworkMonitor } from "../../src/utils/NetworkMonitor";
import { Geoid } from "../../src/terrain/Geoid";

test("Planet tiles and terrain use the shared network monitor", () => {
    const planet = new Planet();
    const terrain = new GlobusTerrain();

    expect(planet._tileLoader._networkMonitor).toBe(NetworkMonitor.getDefault());
    expect(terrain._loader._networkMonitor).toBe(NetworkMonitor.getDefault());
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a terrain set while the connection is lost gets ready when the connection is restored", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const report = vi.spyOn(NetworkMonitor.getDefault(), "reportNetworkError").mockResolvedValue(true);
    const loadModel = vi.spyOn(Geoid, "loadModel").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const planet = new Planet();
    planet._plainSegmentWorker.setGeoid = vi.fn();
    planet._terrainWorker.setGeoid = vi.fn();
    const terrain = new GlobusTerrain();
    planet.terrain = terrain;

    planet._loadGeoid(terrain);
    await flush();
    expect(terrain.isReady()).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);

    loadModel.mockResolvedValueOnce(null);
    planet._onConnectionRestored();
    await flush();
    expect(loadModel).toHaveBeenCalledTimes(2);
    expect(terrain.isReady()).toBe(true);
    expect(planet._terrainWorker.setGeoid).toHaveBeenCalledTimes(1);

    // a ready terrain is not loaded again
    planet._onConnectionRestored();
    expect(loadModel).toHaveBeenCalledTimes(2);

    loadModel.mockRestore();
    report.mockRestore();
    warn.mockRestore();
});
