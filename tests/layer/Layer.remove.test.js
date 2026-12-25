import { Layer } from "../../src/layer/Layer";
import { Planet } from "../../src/scene/Planet";
import { createEvents } from "../../src/Events";

function createPlanet() {
    return {
        _layers: [],
        renderer: {
            isInitialized: () => true,
            handler: { gl: {}, createTexture: {} },
            assignPickingColor() {},
            clearPickingColor() {},
            requestRedraw() {}
        },
        events: createEvents(["layeradd", "layerremove", "layervisibilitychange"]),
        quadTreeStrategy: { quadTreeList: [] },
        updateVisibleLayers() {},
        _clearLayerMaterial() {},
        _onLayerVisibilityChanged: Planet.prototype._onLayerVisibilityChanged
    };
}

function listen(planet) {
    const callback = vi.fn();
    planet.events.on("layervisibilitychange", callback);
    return callback;
}

test("a removed layer does not notify its planet", () => {
    const planet = createPlanet(),
        onChange = listen(planet),
        layer = new Layer("layer", { visibility: false });

    layer.addTo(planet);
    layer.remove();
    layer.setVisibility(true);

    expect(onChange).not.toHaveBeenCalled();
});

test("a layer moved to another planet notifies the new planet", () => {
    const first = createPlanet(),
        second = createPlanet(),
        onFirst = listen(first),
        onSecond = listen(second),
        layer = new Layer("layer", { visibility: false });

    layer.addTo(first);
    layer.remove();
    layer.addTo(second);
    layer.setVisibility(true);

    expect(onFirst).not.toHaveBeenCalled();
    expect(onSecond).toHaveBeenCalledTimes(1);
});
