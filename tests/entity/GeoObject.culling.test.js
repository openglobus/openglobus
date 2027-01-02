import { Camera } from "../../src/camera/Camera";
import { Entity } from "../../src/entity/Entity";
import { EntityCollection } from "../../src/entity/EntityCollection";
import { InstanceData } from "../../src/entity/geoObject/InstanceData";
import { Object3d } from "../../src/Object3d";
import { clamp, smoothstep } from "../../src/math";
import { Quat } from "../../src/math/Quat";
import { Vec3 } from "../../src/math/Vec3";
import { Vec4 } from "../../src/math/Vec4";
import { DepthCamera } from "../../src/renderer/depthCamera/DepthCamera";

/** Handler on a stub renderer, `draw` returns how many instances a pass has drawn */
function createScene(activeCamera, options = {}) {
    let instances = 0;

    const stub = (target, value) => new Proxy(target, { get: (t, key) => (key in t ? t[key] : value) });
    const buffer = { itemSize: 1, numItems: 36 };
    const gl = stub({}, () => {});
    const program = {
        gl,
        uniforms: {},
        attributes: {},
        activate: () => {},
        variant: () => program,
        drawElementsInstanced: (mode, count, type, offset, num) => (instances += num)
    };
    const renderer = {
        handler: stub({ gl, programs: stub({}, program) }, () => buffer),
        activeCamera,
        assignPickingColor: () => {},
        clearPickingColor: () => {},
        requestRedraw: () => {},
        bindLightingFeatures: () => {}
    };
    const scene = { renderer, getFrameRotation: () => Quat.IDENTITY };

    const collection = new EntityCollection(options);
    const handler = collection.geoObjectHandler;
    handler.initProgram = () => {};
    collection.scene = scene;
    handler.bindScene(scene);

    const draw = (pass, ...args) => {
        instances = 0;
        handler[pass](...args);
        return instances;
    };

    return { collection, handler, draw };
}

/** Looks from the origin along -Z */
function createCamera(options = {}) {
    const camera = new Camera({ width: 100, height: 100, viewAngle: 60, frustums: [[1, 1000]], ...options });
    camera.set(options.eye || new Vec3(), options.look || new Vec3(0, 0, -1), new Vec3(0, 1, 0));
    camera.update();
    return camera;
}

const createCube = (x, y, z, options = {}) =>
    new Entity({
        cartesian: new Vec3(x, y, z),
        geoObject: { tag: "cube", object3d: Object3d.createCube() },
        ...options
    });

describe("Geo objects out of view", () => {
    test("are not drawn by the main camera", () => {
        const { collection, draw } = createScene(createCamera()),
            entity = createCube(0, 0, -100);
        collection.add(entity);
        expect(draw("drawOpaque")).toBe(1);

        entity.setCartesian(0, 0, 100);
        expect(draw("drawOpaque")).toBe(0);
        expect(draw("drawForward")).toBe(0);
        expect(draw("drawDepth")).toBe(0);
        expect(draw("drawPicking")).toBe(0);

        entity.setCartesian(100, 0, -100);
        expect(draw("drawOpaque")).toBe(0);

        // The edge of the picture is at 57.7
        entity.setCartesian(58, 0, -100);
        expect(draw("drawOpaque")).toBe(1);
        expect(draw("drawForward")).toBe(1);
        expect(draw("drawDepth")).toBe(1);
        expect(draw("drawPicking")).toBe(1);
    });

    test("one visible object draws all objects of its tag", () => {
        const { collection, draw } = createScene(createCamera());
        collection.addEntities([createCube(0, 0, -100), createCube(0, 0, 5000)]);

        expect(draw("drawOpaque")).toBe(2);
    });

    test("transparent objects are checked too", () => {
        const { collection, draw } = createScene(createCamera()),
            entity = createCube(0, 0, -100);
        entity.setOpacity(0.5);
        collection.add(entity);
        draw("drawOpaque");
        expect(draw("drawTransparent")).toBe(1);
        expect(draw("drawTransparentForward")).toBe(1);

        entity.setCartesian(0, 0, 100);
        draw("drawOpaque");
        expect(draw("drawTransparent")).toBe(0);
        expect(draw("drawTransparentForward")).toBe(0);
    });

    test("hidden objects are not drawn until they are shown", () => {
        const { collection, draw } = createScene(createCamera()),
            entity = createCube(0, 0, -100, { visibility: false });
        collection.addEntities([entity, createCube(0, 0, 100)]);
        expect(draw("drawOpaque")).toBe(0);

        entity.setVisibility(true);
        expect(draw("drawOpaque")).toBe(2);
    });

    test("a new color does not find the spheres of the tag again", () => {
        const { collection, draw } = createScene(createCamera()),
            entity = createCube(0, 0, -100);
        collection.add(entity);
        draw("drawOpaque");

        const spy = vi.spyOn(InstanceData.prototype, "_updateSpheres");

        entity.geoObject.setColor(1, 0, 0);
        draw("drawOpaque");
        expect(spy).not.toHaveBeenCalled();

        entity.setCartesian(0, 0, 100);
        draw("drawOpaque");
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });

    test("objects before the near plane and behind the far one stay in the screen depth", () => {
        const { collection, draw } = createScene(createCamera({ frustums: [[50, 100]] })),
            entity = createCube(0, 0, -10);
        collection.add(entity);
        draw("drawOpaque");
        expect(draw("drawDepth")).toBe(1);

        entity.setCartesian(0, 0, -500);
        draw("drawOpaque");
        expect(draw("drawDepth")).toBe(1);
    });

    test("an object enlarged by the distance is seen by its enlarged mesh", () => {
        const camera = createCamera(),
            small = createScene(camera),
            large = createScene(camera, { scaleByDistance: [1, 1000, 1000] });
        [small, large].forEach(({ collection }) => collection.add(createCube(150, 0, -200)));

        expect(small.draw("drawOpaque")).toBe(0);
        expect(large.draw("drawOpaque")).toBe(1);
    });

    test("objects of one tag have different sizes at different distances", () => {
        const { collection, draw } = createScene(createCamera(), { scaleByDistance: [10, 1000, 1000] }),
            localPosition = new Vec3(-5, 0, 0);

        // The second one is behind the camera, its offset is 10 times larger than the offset of the first one
        collection.addEntities([createCube(0, 0, -100, { localPosition }), createCube(0, 0, 1000, { localPosition })]);

        expect(draw("drawOpaque")).toBe(2);
    });

    test("a part of a fading object comes closer to the place of the object", () => {
        const camera = createCamera(),
            localPosition = new Vec3(80, 0, 0),
            full = createScene(camera, { scaleByDistance: [50, 50, 50] }),
            fading = createScene(camera, { scaleByDistance: [50, 50, 150] });
        [full, fading].forEach(({ collection }) => collection.add(createCube(0, 0, -100, { localPosition })));

        // The edge of the picture is at 57.7, the part of the fading object is at 40
        expect(full.draw("drawOpaque")).toBe(0);
        expect(fading.draw("drawOpaque")).toBe(1);
    });

    test("an object enlarged for the picking is always drawn into the picking buffer", () => {
        const { collection, draw } = createScene(createCamera(), { pickingScale: 100 });
        collection.add(createCube(100, 0, -100));

        expect(draw("drawOpaque")).toBe(0);
        expect(draw("drawPicking")).toBe(1);
    });

    test("are not drawn into a shadow map, but casters before its near plane are", () => {
        // The main camera sees nothing, the light looks down
        const { collection, draw } = createScene(createCamera({ look: new Vec3(0, 0, 1) })),
            depthCamera = new DepthCamera({ isOrthographic: true, casterDistance: 200, width: 64, height: 64 }),
            light = createCamera({ frustums: [[10, 100]], isOrthographic: true, focusDistance: 100 }),
            entity = createCube(0, 0, -50);
        light.isMoving = false;
        depthCamera.camera = light;
        depthCamera.prepareFrame();
        collection.add(entity);

        const drawShadow = (z, x = 0) => {
            entity.setCartesian(x, 0, z);
            return draw("drawDepthCameraPass", light, 0.5, true);
        };

        expect(drawShadow(-50)).toBe(1);
        expect(drawShadow(150)).toBe(1);
        expect(drawShadow(250)).toBe(0);
        expect(drawShadow(-150)).toBe(0);
        expect(drawShadow(-50, 500)).toBe(0);
    });
});

describe("Geo objects in view", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1,
        randomVec = (size) => new Vec3(random() * size, random() * size, random() * size);

    /** Clip coordinates of drawn vertices, the same as in geo_object.vert.glsl */
    function getClipVertices(geoObjects, scaleByDistance, mainCamera, camera) {
        const s = scaleByDistance,
            res = [];

        for (const geoObject of geoObjects) {
            if (!geoObject.getVisibility()) continue;

            const { vertices } = geoObject,
                position = geoObject.getPosition(),
                d = mainCamera.isOrthographic ? mainCamera.focusDistance : mainCamera.eye.distance(position),
                fade = s[2] > s[1] ? 1 - smoothstep(s[1], s[2], d) : 1,
                scd = (clamp(d, s[0], s[1]) / s[0]) * fade * s[3];

            for (let i = 0; i < vertices.length; i += 3) {
                const v = new Vec3(vertices[i], vertices[i + 1], vertices[i + 2])
                    .mulA(geoObject.getScale())
                    .addA(geoObject.getTranslate())
                    .scale(scd);
                const p = geoObject._qRot.mulVec3(v).addA(geoObject.getLocalPosition().scaleTo(scd)).addA(position);
                res.push(camera.frustum.projectionViewMatrix.mulVec4(new Vec4(p.x, p.y, p.z, 1)));
            }
        }

        return res;
    }

    const isInside = (v) => Math.abs(v.x) <= v.w && Math.abs(v.y) <= v.w;

    test.each([
        ["main camera", false, false],
        ["orthographic main camera", true, false],
        ["depth camera", false, true],
        ["light camera", true, true]
    ])("are never skipped: %s", (name, isOrthographic, isDepthCamera) => {
        let drawn = 0,
            skipped = 0;

        for (let i = 0; i < 500; i++) {
            const scaleByDistance = [
                    undefined,
                    [100, 1000, 1000],
                    [100, 500, 2000],
                    [300, 400, 700, 2],
                    [100, 100, 100, 2],
                    [300, 300, 700]
                ][i % 6],
                camera = createCamera({
                    eye: randomVec(300),
                    look: randomVec(300),
                    isOrthographic,
                    focusDistance: 300,
                    frustums: [[10, 800]]
                }),
                mainCamera = isDepthCamera ? createCamera({ eye: randomVec(300), look: randomVec(300) }) : camera,
                { collection, handler, draw } = createScene(mainCamera, { scaleByDistance }),
                center = randomVec(400),
                count = 1 + (Math.floor(i / 6) % 3);

            handler.setRelativeCenter(randomVec(1000));

            for (let j = 0; j < count; j++) {
                const root = new Entity({ cartesian: center.add(randomVec(50)) });
                collection.add(root);
                root.appendChild(
                    createCube(...randomVec(40).toArray(), {
                        relativePosition: true,
                        scale: randomVec(30),
                        visibility: random() > -0.8
                    })
                );
                root.setPitchYawRoll(random() * 3, random() * 3, random() * 3);
                root.childEntities[0].geoObject.setTranslate3v(randomVec(10));
            }

            const vertices = getClipVertices(handler._geoObjects, collection.scaleByDistance, mainCamera, camera),
                isVisible = vertices.some((v) => isInside(v) && (!isDepthCamera || Math.abs(v.z) <= v.w)),
                num = isDepthCamera ? draw("drawDepthCameraPass", camera, 0, true) : draw("drawOpaque");

            if (isVisible) {
                expect(num).toBe(count);
                drawn++;
            } else if (num === 0) {
                skipped++;
            }
        }

        // Both cases are met often enough
        expect(drawn).toBeGreaterThan(50);
        expect(skipped).toBeGreaterThan(100);
    });
});
