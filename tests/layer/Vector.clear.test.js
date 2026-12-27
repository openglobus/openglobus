import { Entity } from "../../src/entity/Entity";
import { Vector } from "../../src/layer/Vector";
import { Planet } from "../../src/scene/Planet";

const createEntity = (name) => new Entity({ name, lonlat: [10, 50], label: { text: name } });

const getNames = (layer) => layer.getEntities().map((entity) => entity.name);

function createPlanet() {
    const planet = new Planet();
    planet._clearLayerMaterial = () => {};
    planet.addEntityCollection = () => {};
    planet.updateVisibleLayers = () => {};
    planet.renderer = {
        handler: { isInitialized: () => false },
        isInitialized: () => false,
        requestRedraw() {},
        clearPickingColor() {},
        assignPickingColor() {}
    };
    return planet;
}

describe("Vector.clear", () => {
    let layer, planet, a, b;

    beforeEach(() => {
        planet = createPlanet();
        a = createEntity("a");
        b = createEntity("b");
        layer = new Vector("layer", { async: false, entities: [a, b] });
        layer.addTo(planet);
    });

    test("leaves no entities in the layer", () => {
        layer.clear();
        expect(getNames(layer)).toEqual([]);
        expect([a._layer, b._layer]).toEqual([null, null]);
    });

    test("cleared entities do not come back with the new ones", () => {
        layer.clear();
        layer.add(createEntity("new"));
        expect(getNames(layer)).toEqual(["new"]);

        layer.remove();
        layer.addTo(planet);
        expect(getNames(layer)).toEqual(["new"]);
        expect(a._layer).toBe(null);
    });

    test("a cleared entity can be added again and removed", () => {
        layer.clear();
        layer.add(a);
        expect(getNames(layer)).toEqual(["a"]);

        layer.removeEntity(a);
        expect(getNames(layer)).toEqual([]);
    });

    test("a removed layer keeps its entities for the next planet", () => {
        layer.remove();
        expect(getNames(layer)).toEqual(["a", "b"]);

        layer.addTo(createPlanet());
        expect(getNames(layer)).toEqual(["a", "b"]);
        expect(a._layer).toBe(layer);
        expect(a._nodePtr.entityCollection.getEntities()).toContain(a);
    });
});
