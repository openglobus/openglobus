import { Camera } from "../../src/camera/Camera";
import { Entity } from "../../src/entity/Entity";
import { EntityCollection } from "../../src/entity/EntityCollection";
import { Object3d } from "../../src/Object3d";
import { Quat } from "../../src/math/Quat";
import { Vec3 } from "../../src/math/Vec3";
import { DepthCamera } from "../../src/renderer/depthCamera/DepthCamera";
import { ShadowMap } from "../../src/renderer/shadows/ShadowMap";

/** Collection on a stub renderer that counts the instances of every draw call */
function createCollection(...opacities) {
    const draws = [];
    const gl = new Proxy({}, { get: () => () => {} });
    const program = {
        uniforms: {},
        attributes: {},
        activate: () => {},
        variant: () => program,
        drawElementsInstanced: (mode, count, type, offset, instances) => draws.push(instances)
    };
    const renderer = {
        handler: { gl, programs: { geo_object_depth: program, geo_object_depth_camera: program } },
        activeCamera: new Camera(),
        assignPickingColor: () => {},
        clearPickingColor: () => {},
        requestRedraw: () => {}
    };
    const scene = { renderer, getFrameRotation: () => Quat.IDENTITY };

    const collection = new EntityCollection();
    const handler = collection.geoObjectHandler;
    handler.initProgram = () => {};
    handler.update = () => {};
    collection.scene = scene;
    handler.bindScene(scene);

    const entities = opacities.map(
        (opacity) =>
            new Entity({
                cartesian: new Vec3(1, 2, 3),
                geoObject: { tag: "cube", object3d: Object3d.createCube(1, 1, 1).setColor([1, 1, 1, opacity]) }
            })
    );
    entities.forEach((entity) => collection.add(entity));

    // The buffers are made on the GPU
    const data = entities[0].geoObject._tagData;
    for (const name of Object.keys(data)) {
        if (name.endsWith("Buffer")) data[name] = { itemSize: 1, numItems: 36 };
    }

    const draw = (depthCamera) => {
        draws.length = 0;
        depthCamera._geoObjectsPass(new Camera(), collection);
        return [...draws];
    };

    const drawDepth = () => {
        draws.length = 0;
        handler.drawDepth();
        return [...draws];
    };

    return { entities, draw, drawDepth };
}

describe("Transparent geo objects in depth cameras", () => {
    test("only opaque objects are drawn into a shadow map", () => {
        const { draw } = createCollection(0.5, 1, 0.99, 1);

        expect(draw(new ShadowMap().depthCamera)).toEqual([2]);
    });

    test("a tag without opaque objects is not drawn into a shadow map", () => {
        const { draw } = createCollection(0.5, 0.5);

        expect(draw(new ShadowMap().depthCamera)).toEqual([]);
    });

    test("the shadow follows the opacity of the object", () => {
        const { entities, draw } = createCollection(1, 1);
        const { depthCamera } = new ShadowMap();

        entities[0].setOpacity(0.3);
        expect(draw(depthCamera)).toEqual([1]);

        entities[0].setOpacity(1);
        expect(draw(depthCamera)).toEqual([2]);
    });

    test("a depth camera without a shadow map draws all objects", () => {
        const { draw } = createCollection(0.5, 1);

        expect(draw(new DepthCamera())).toEqual([2]);
    });

    test("the screen depth is taken behind transparent objects", () => {
        expect(createCollection(0.5, 1).drawDepth()).toEqual([1]);
        expect(createCollection(0.5, 0.5).drawDepth()).toEqual([]);
    });
});
