import { ScaleControl } from "../../src/control/ScaleControl";
import { MapterhornTerrain } from "../../src/terrain/MapterhornTerrain";
import { Renderer } from "../../src/renderer/Renderer";
import { Handler } from "../../src/webgl/Handler";
import { createEvents } from "../../src/Events";

let frames;

beforeEach(() => {
    frames = new Map();
    let id = 0;
    vi.stubGlobal("requestAnimationFrame", (cb) => {
        frames.set(++id, cb);
        return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (i) => frames.delete(i));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

function runFrames(n) {
    for (let i = 0; i < n; i++) {
        const callbacks = [...frames.values()];
        frames.clear();
        callbacks.forEach((cb) => cb());
    }
}

/** Renderer, planet and terrain as far as ScaleControl and the terrain loader reach them. */
function createGlobe() {
    const container = document.createElement("div");
    const renderer = Object.setPrototypeOf(
        {
            controls: {},
            isInitialized: () => true,
            bottomRightContainer: () => container,
            handler: { canvas: document.createElement("canvas"), getCenter: Handler.prototype.getCenter },
            events: Object.assign(createEvents(["mousemove"]), { mouseState: {} }),
            activeCamera: {}
        },
        Renderer.prototype
    );
    const planet = {
        renderer,
        camera: { events: createEvents(["moveend"]) },
        terrain: new MapterhornTerrain(null),
        getDistanceFromPixel: (px) => renderer.getDistanceFromPixel(px) || 0
    };
    planet.terrain._bindPlanet(planet);
    return { container, renderer, planet };
}

/** Globe.destroy: the planet unbinds its terrain, the renderer removes the controls and the handler drops the canvas. */
function destroy({ renderer, planet }) {
    planet.terrain._unbindPlanet();
    Object.values(renderer.controls).forEach((c) => c.remove());
    renderer.handler.canvas = null;
}

test("a tile that arrives after the globe is destroyed does not reach the removed scale control", async () => {
    let respond;
    vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise((resolve) => (respond = resolve)))
    );

    const globe = createGlobe();
    const control = new ScaleControl();
    control.planet = globe.planet;
    control.addTo(globe.renderer);
    const drawScreen = vi.spyOn(control, "_drawScreen");

    const terrain = globe.planet.terrain;
    terrain.loader.load({ sender: terrain, src: "tile", type: "arrayBuffer" }, () => {});

    destroy(globe);
    respond({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)) });
    await vi.waitFor(() => expect(terrain.loader.loading).toBe(0));

    expect(() => runFrames(3)).not.toThrow();
    expect(drawScreen).not.toHaveBeenCalled();
});

test.each([true, false])("remove detaches the listeners and the element, isCenter: %s", (isCenter) => {
    const globe = createGlobe();
    const control = new ScaleControl({ isCenter });
    control.planet = globe.planet;
    control.addTo(globe.renderer);
    expect(globe.container.children.length).toBe(1);

    control.remove();

    expect(globe.planet.camera.events.moveend.handlers.length).toBe(0);
    expect(globe.planet.terrain.events.loadend.handlers.length).toBe(0);
    expect(globe.renderer.events.mousemove.handlers.length).toBe(0);
    expect(globe.container.children.length).toBe(0);
});
