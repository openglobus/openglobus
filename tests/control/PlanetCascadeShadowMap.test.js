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
    return { planet: { renderer }, renderer, added };
}

function addControl(planet, params) {
    const control = new PlanetCascadeShadowMap(params);
    control.planet = planet;
    control.addTo(planet.renderer);
    return control;
}

test("adds its shadow maps to the renderer and takes them away when it is turned off", () => {
    const { planet, renderer, added } = createPlanet();
    const control = addControl(planet, { footprintCascadeCount: 3, size: 16 });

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
    const control = addControl(planet, { size: 16 });

    expect(control.maxFootprintCascades).toBe(4);
    expect(added.length).toBe(4);

    control.maxFootprintCascades = 6;
    expect(added.length).toBe(6);
    expect(added).toEqual(control.shadowMaps);

    control.maxFootprintCascades = 2;
    control.maxFootprintCascades = 9;
    expect(control.maxFootprintCascades).toBe(6);
    expect(added.length).toBe(6);

    control.deactivate();
    control.maxFootprintCascades = 5;
    expect(added.length).toBe(0);

    control.activate();
    expect(added.length).toBe(5);
});
