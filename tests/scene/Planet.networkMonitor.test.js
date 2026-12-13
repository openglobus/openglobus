import { Planet } from "../../src/scene/Planet";
import { GlobusTerrain } from "../../src/terrain/GlobusTerrain";
import { NetworkMonitor } from "../../src/utils/NetworkMonitor";

test("Planet tiles and terrain use the shared network monitor", () => {
    const planet = new Planet();
    const terrain = new GlobusTerrain();

    expect(planet._tileLoader._networkMonitor).toBe(NetworkMonitor.getDefault());
    expect(terrain._loader._networkMonitor).toBe(NetworkMonitor.getDefault());
});
