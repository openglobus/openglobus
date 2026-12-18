import { PlanetCascadeShadowMap } from "../../src/control/planetCascadeShadowMap/PlanetCascadeShadowMap";
import { createEvents } from "../../src/Events";

function createPlanet() {
    const added = [];
    const container = document.createElement("div");
    const renderer = {
        controls: {},
        depthRangeEnabled: false,
        events: createEvents(["predraw"]),
        isInitialized: () => true,
        requestRedraw: () => {},
        getUIContainer: () => container,
        shadows: {
            add: (shadowMap) => added.push(shadowMap),
            setSize: vi.fn(),
            remove: (shadowMap) => added.splice(added.indexOf(shadowMap), 1)
        }
    };
    return { planet: { renderer }, renderer, added, container };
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

    control.deactivate();

    expect(added.length).toBe(0);
    expect(control.shadowMaps.length).toBe(0);
    expect(renderer.events.predraw.handlers.length).toBe(0);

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

test("panel edits the settings and goes away with the control", () => {
    const { planet, container } = createPlanet();
    const control = addControl(planet, { size: 16, panel: true, minTexelsPerPixel: 0.5 });
    const input = container.querySelector('[name="minTexels"]');

    expect(input.value).toBe("0.5");

    input.value = "0.9";
    input.dispatchEvent(new Event("change"));

    expect(control.fit.minTexelsPerPixel).toBe(0.9);

    const cascades = container.querySelector('[name="maxFootprintCascades"]');

    expect([...cascades.options].map((option) => option.value)).toEqual(["1", "2", "3", "4"]);
    expect(cascades.value).toBe("4");

    cascades.value = "2";
    cascades.dispatchEvent(new Event("change"));

    expect(control.maxFootprintCascades).toBe(2);

    const size = container.querySelector('[name="size"]');

    expect([...size.options].map((option) => option.value)).toEqual(["512", "1024", "2048", "4096"]);

    size.value = "512";
    size.dispatchEvent(new Event("change"));

    expect(control.size).toBe(512);

    control.remove();

    expect(container.children.length).toBe(0);
});
