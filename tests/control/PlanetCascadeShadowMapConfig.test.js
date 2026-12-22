import { PlanetCascadeShadowMap } from "../../src/control/planetCascadeShadowMap/PlanetCascadeShadowMap";
import { PlanetCascadeShadowMapConfig } from "../../src/control/planetCascadeShadowMap/PlanetCascadeShadowMapConfig";
import { createEvents } from "../../src/Events";

function createPlanet() {
    const container = document.createElement("div");
    const buttons = document.createElement("div");
    const renderer = {
        controls: {},
        events: createEvents(["predraw", "depthrange", "postdraw"]),
        isInitialized: () => true,
        requestRedraw: () => {},
        getUIContainer: () => container,
        topLeftContainer: () => buttons,
        shadows: { add: () => 0, remove: () => {}, setSize: () => {}, method: "PCF" },
        depthRange: { tileCount: 24 }
    };
    return { planet: { renderer }, renderer, container, buttons };
}

function addControl(planet, control) {
    control.planet = planet;
    control.addTo(planet.renderer);
    return control;
}

function field(container, label) {
    const el = [...container.querySelectorAll(".og-checkbox, .og-input")].find(
        (el) => el.querySelector(".og-input-label").textContent === label
    );
    return el.querySelector("input, select");
}

function change(input, value) {
    input.value = value;
    input.dispatchEvent(new Event("change"));
}

function open(buttons) {
    buttons.querySelector(".og-cascade-shadow_button").click();
}

test("edits the settings of the shadow control of the renderer", () => {
    const { planet, renderer, container, buttons } = createPlanet();
    const shadows = addControl(planet, new PlanetCascadeShadowMap({ size: 16, minTexelsPerPixel: 0.5 }));
    addControl(planet, new PlanetCascadeShadowMapConfig());

    expect(container.querySelector(".og-cascade-shadow")).toBe(null);

    open(buttons);

    const minTexels = field(container, "Min texels per pixel");
    expect(minTexels.value).toBe("0.5");
    change(minTexels, "0.9");
    expect(shadows.fit.minTexelsPerPixel).toBe(0.9);

    const cascades = field(container, "Max terrain cascades");
    expect([...cascades.options].map((option) => option.value)).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(cascades.value).toBe("4");
    change(cascades, "2");
    expect(shadows.maxTerrainCascades).toBe(2);

    const near = field(container, "Near cascades");
    expect([...near.options].map((option) => option.value)).toEqual(["0", "1", "2", "3", "4"]);
    expect(near.value).toBe("3");
    change(near, "4");
    expect(shadows.nearCascadeCount).toBe(4);

    const nearDistance = field(container, "Near distance, m");
    expect(nearDistance.value).toBe("100");
    change(nearDistance, "50");
    expect(shadows.nearDistance).toBe(50);

    const nearNormalBias = field(container, "Near normal bias, m");
    expect(nearNormalBias.value).toBe("0.03");
    change(nearNormalBias, "0.1");
    expect(shadows.nearNormalBias).toBe(0.1);

    const terrainNormalBias = field(container, "Terrain normal bias, m");
    expect(terrainNormalBias.value).toBe("0.03");
    change(terrainNormalBias, "0.2");
    expect(shadows.terrainNormalBias).toBe(0.2);

    const method = field(container, "Shadow method");
    expect([...method.options].map((option) => option.value)).toEqual(["HARD", "PCF", "PCF_DISK"]);
    expect(method.value).toBe("PCF");
    change(method, "HARD");
    expect(renderer.shadows.method).toBe("HARD");

    const size = field(container, "Map size");
    expect([...size.options].map((option) => option.value)).toEqual(["2048", "4096"]);
    change(size, "4096");
    expect(shadows.size).toBe(4096);

    const depthTiles = field(container, "Depth tiles");
    expect(depthTiles.value).toBe("24");
    change(depthTiles, "48");
    expect(renderer.depthRange.tileCount).toBe(48);
});

test("turns the shadow control on and off, and follows it", () => {
    const { planet, renderer, container, buttons } = createPlanet();
    const shadows = addControl(planet, new PlanetCascadeShadowMap({ size: 16 }));
    addControl(planet, new PlanetCascadeShadowMapConfig());
    open(buttons);

    const enabled = field(container, "Enabled");
    expect(enabled.checked).toBe(true);

    enabled.click();
    expect(shadows.isActive()).toBe(false);

    enabled.click();
    expect(shadows.isActive()).toBe(true);

    shadows.deactivate();
    renderer.events.dispatch(renderer.events.postdraw);
    expect(enabled.checked).toBe(false);
});

test("takes the shadow control added later, and drops the removed one", () => {
    const { planet, renderer, container, buttons } = createPlanet();
    const config = addControl(planet, new PlanetCascadeShadowMapConfig());
    open(buttons);

    expect(container.querySelector(".og-cascade-shadow")).toBe(null);

    const shadows = addControl(planet, new PlanetCascadeShadowMap({ size: 16 }));
    renderer.events.dispatch(renderer.events.postdraw);
    expect(container.querySelectorAll(".og-cascade-shadow").length).toBe(1);

    shadows.remove();
    renderer.events.dispatch(renderer.events.postdraw);
    expect(container.querySelector(".og-cascade-shadow")).toBe(null);

    config.remove();
    expect(container.children.length).toBe(0);
    expect(buttons.children.length).toBe(0);
    expect(renderer.events.postdraw.handlers.length).toBe(0);
});
