import { Entity } from '../../src/entity/Entity';
import { EntityCollection } from '../../src/entity/EntityCollection';
import { Quat } from '../../src/math/Quat';
import { Vec3 } from '../../src/math/Vec3';
import { Renderer } from '../../src/renderer/Renderer';


test('Testing EntityCollection', () => {
    let entityCollection = new EntityCollection();

    entityCollection.setVisibility(true);
    expect(entityCollection.getVisibility()).toBe(true);


    entityCollection.setOpacity(10);
    expect(entityCollection.getOpacity()).toBe(10);

    let entity = new Entity();

    expect(entityCollection.addEntities([entity])).toBe(entityCollection);
    expect(entityCollection.belongs(entity)).toBe(true);
    entityCollection.removeEntity(entity);
    expect(entityCollection.belongs(entity)).toBeFalsy();
    entityCollection.addEntities([entity]);
    entityCollection.clear();
    expect(entityCollection.belongs(entity)).toBeFalsy();

    entityCollection.setScaleByDistance(1, 1, 1);

});

test("a collection added later takes the relative center of the renderer", () => {
    const center = new Vec3(6378137, 10, 20);
    const bind = (relativeCenter) => {
        const collection = new EntityCollection();
        const handlers = ["billboard", "label", "ray", "geoObject", "polyline", "pointCloud", "strip"];
        for (const name of handlers) {
            collection[name + "Handler"].setRenderer = () => {};
            collection[name + "Handler"].bindScene = () => {};
        }
        collection.updateBillboardsTextureAtlas = () => {};
        collection.updateLabelsFontAtlas = () => {};
        collection.updateStrokeTextureAtlas = () => {};
        collection.createPickingColors = () => {};
        collection.bindScene({ renderer: { isInitialized: () => true, events: { on() {} }, relativeCenter } });
        return collection;
    };

    const collection = bind(center);
    for (const name of ["billboard", "label", "ray", "geoObject", "polyline", "strip"]) {
        expect(collection[name + "Handler"]._relativeCenter.toArray()).toEqual(center.toArray());
    }
    expect(bind(new Vec3()).geoObjectHandler._relativeCenter.toArray()).toEqual([0, 0, 0]);
});

test("a removed child leaves the picking color to its parent", () => {
    const { assignPickingColor, clearPickingColor } = Renderer.prototype,
        renderer = { assignPickingColor, clearPickingColor, colorObjects: new Map(), requestRedraw() {} },
        collection = new EntityCollection(),
        find = ({ _pickingColor: c }) => renderer.colorObjects.get(`${c.x}_${c.y}_${c.z}`);

    collection.scene = { renderer, getFrameRotation: () => Quat.IDENTITY };

    const model = new Entity(),
        wall = new Entity(),
        door = new Entity(),
        lamp = new Entity({ independentPicking: true });

    model.appendChildren([wall, door, lamp]);
    collection.add(model);
    expect([model, wall, door, lamp].map(find)).toEqual([model, model, model, lamp]);

    door.remove();
    expect([model, wall, lamp].map(find)).toEqual([model, model, lamp]);

    // By itself it gets a color of its own
    collection.add(door);
    expect([model, door].map(find)).toEqual([model, door]);

    lamp.remove();
    expect([model, wall].map(find)).toEqual([model, model]);
    expect(renderer.colorObjects.size).toBe(2);
});
