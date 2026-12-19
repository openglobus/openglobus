import { Entity } from '../../src/entity/Entity';
import { EntityCollection } from '../../src/entity/EntityCollection';
import { Vec3 } from '../../src/math/Vec3';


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
