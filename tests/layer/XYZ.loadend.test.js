import { XYZ } from "../../src/layer/XYZ";
import { Loader } from "../../src/utils/Loader";
import { createEvents } from "../../src/Events";

afterEach(() => {
    vi.unstubAllGlobals();
});

test("an XYZ layer gets loadend from the tile loader, and the planet gets layerloadend once", async () => {
    const frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve("tile") }))
    );

    const loader = new Loader();
    const planet = {
        quadTreeStrategy: { _terrainCompletedActivated: true },
        events: createEvents(["layerloadend"]),
        _tileLoader: loader
    };
    const layer = new XYZ("xyz", { url: "tile" });
    layer._planet = planet;
    // as addTo does
    layer.events.on("loadend", layer._onLoadend, layer);

    const loadend = vi.fn(),
        layerloadend = vi.fn();
    layer.events.on("loadend", loadend);
    planet.events.on("layerloadend", layerloadend);

    loader.load({ sender: layer, src: "tile", type: "text" }, () => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (frames.length) frames.shift()();

    expect(loadend).toHaveBeenCalledTimes(1);
    expect(layerloadend).toHaveBeenCalledTimes(1);
    expect(layerloadend).toHaveBeenCalledWith(layer);
});
