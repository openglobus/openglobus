import { PlanetCascadeShadowMap } from "../../src/control/planetCascadeShadowMap/PlanetCascadeShadowMap";
import { createEvents } from "../../src/Events";

function createPlanet() {
    const added = [];
    const renderer = {
        controls: {},
        events: createEvents(["predraw", "depthrange"]),
        isInitialized: () => true,
        requestRedraw: () => {},
        shadows: {
            add: (shadowMap) => added.push(shadowMap),
            setSize: vi.fn(),
            remove: (shadowMap) => added.splice(added.indexOf(shadowMap), 1)
        }
    };
    const camera = { checkFly: vi.fn(), checkTerrainCollision: vi.fn(), update: vi.fn() };
    return { planet: { renderer, camera }, renderer, added };
}

function addControl(planet, params) {
    const control = new PlanetCascadeShadowMap(params);
    control.planet = planet;
    control.addTo(planet.renderer);
    return control;
}

test("adds its shadow maps to the renderer and takes them away when it is turned off", () => {
    const { planet, renderer, added } = createPlanet();
    const control = addControl(planet, { terrainCascadeCount: 1, nearCascadeCount: 2, size: 16 });

    expect(control.isActive()).toBe(true);
    expect(added).toEqual(control.shadowMaps);
    expect(added.length).toBe(3);
    expect(renderer.events.predraw.handlers.length).toBe(1);
    expect(renderer.events.depthrange.handlers.length).toBe(1);

    control.deactivate();

    expect(added.length).toBe(0);
    expect(control.shadowMaps.length).toBe(0);
    expect(renderer.events.predraw.handlers.length).toBe(0);
    expect(renderer.events.depthrange.handlers.length).toBe(0);

    control.activate();

    expect(added.length).toBe(3);

    control.remove();

    expect(added.length).toBe(0);
});

test("the shadow maps are fitted after all that moves the camera and the sun in the frame", () => {
    const { planet, renderer } = createPlanet();
    const control = addControl(planet, { size: 16 });
    const { events } = renderer;
    const order = [];
    planet.camera.checkFly.mockImplementation(() => order.push("flight"));
    planet.camera.checkTerrainCollision.mockImplementation(() => order.push("collision"));
    planet.camera.update.mockImplementation(() => order.push("update"));
    control.fit.fit = () => order.push("fit");
    events.on("predraw", () => order.push("sun"));
    events.on("predraw", () => order.push("navigation"), null, -10000);

    events.dispatch(events.predraw, renderer);

    expect(order).toEqual(["navigation", "sun", "flight", "collision", "update", "fit"]);
});

test("the shadow maps the renderer refuses are left out of the fit", () => {
    const { planet, renderer, added } = createPlanet();
    renderer.shadows.add = (shadowMap) => (added.length < 2 ? added.push(shadowMap) : -1);
    const control = addControl(planet, { size: 16 });
    control.fit.fit = vi.fn();

    renderer.events.dispatch(renderer.events.predraw, renderer);

    expect(control.shadowMaps.length).toBe(2);
    expect(control.fit.fit.mock.calls[0][0]).toEqual(control.shadowMaps);
});

test("setSize resizes the shadow maps, and the ones made later", () => {
    const { planet, renderer, added } = createPlanet();
    const control = addControl(planet, { size: 16 });

    control.setSize(32);

    expect(control.size).toBe(32);
    expect(renderer.shadows.setSize).toHaveBeenCalledWith(32);

    control.deactivate();
    control.setSize(64);
    control.activate();

    expect(renderer.shadows.setSize).toHaveBeenCalledTimes(1);
    expect(added[0].depthCamera.width).toBe(64);
});

test("the shadow maps over the default are made once they are asked for", () => {
    const { planet, added } = createPlanet();
    const control = addControl(planet, { size: 16, nearCascadeCount: 0 });

    expect(control.maxTerrainCascades).toBe(4);
    expect(added.length).toBe(4);

    control.maxTerrainCascades = 6;
    expect(added.length).toBe(6);
    expect(added).toEqual(control.shadowMaps);

    control.maxTerrainCascades = 2;
    control.maxTerrainCascades = 9;
    expect(control.maxTerrainCascades).toBe(8);
    expect(added.length).toBe(8);

    control.deactivate();
    control.maxTerrainCascades = 5;
    expect(added.length).toBe(0);

    control.activate();
    expect(added.length).toBe(5);
});

test("the near shadow maps are added to the terrain ones, 8 in all", () => {
    const { planet, added } = createPlanet();
    const control = addControl(planet, { size: 16 });

    expect(control.nearCascadeCount).toBe(3);
    expect(control.nearDistance).toBe(100);
    expect(added.length).toBe(7);

    control.nearCascadeCount = 4;
    expect(added.length).toBe(8);

    control.maxTerrainCascades = 6;
    expect(added.length).toBe(8);

    control.nearDistance = 10;
    expect(control.fit.nearDistance).toBe(10);
});
