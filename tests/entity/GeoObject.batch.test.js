import { Camera } from "../../src/camera/Camera";
import { Entity } from "../../src/entity/Entity";
import { EntityCollection } from "../../src/entity/EntityCollection";
import { InstanceData } from "../../src/entity/geoObject/InstanceData";
import { Object3d } from "../../src/Object3d";
import { Quat } from "../../src/math/Quat";
import { Vec3 } from "../../src/math/Vec3";
import * as shaders from "../../src/shaders/geo_object/geo_object";

const PASSES = {
    opaque: (handler) => handler.drawOpaque(),
    transparent: (handler) => handler.drawTransparent(),
    transparentForward: (handler) => handler.drawTransparentForward(),
    forward: (handler) => handler.drawForward(),
    picking: (handler) => handler.drawPicking(),
    depth: (handler) => handler.drawDepth(),
    shadow: (handler, camera) => handler.drawDepthCameraPass(camera, 0, true),
    projector: (handler, camera) => handler.drawDepthCameraPass(camera, 0, false)
};

const PROGRAMS = [
    "geo_object_deferred",
    "geo_object_forward",
    "geo_object_woit",
    "geo_object_picking",
    "geo_object_depth",
    "geo_object_depth_camera"
];

/** Stand-in for a video card: keeps what is sent to it and notes what the vertex shader reads in every draw call */
function createVideoCard() {
    const attributes = {},
        uniforms = {},
        textures = [],
        buffers = {},
        alive = new Set();

    const card = { draws: [], uploads: [], alive, program: null };

    const create = (props) => {
        alive.add(props);
        return props;
    };

    const texel = (part, i) => {
        const { data, width } = textures[uniforms.uPartsTable],
            first = (Math.floor(part / shaders.PARTS_PER_LINE) * width + (part % shaders.PARTS_PER_LINE) * 7 + i) * 4;
        return [...data.subarray(first, first + 4)];
    };

    const read = (name, i) => {
        const { data, itemSize } = attributes[name];
        return [...data.subarray(i * itemSize, (i + 1) * itemSize)];
    };

    /** The object the vertex belongs to, null when it is not drawn. Has to be the same for both ways of drawing */
    const readInstance = (vertex, instance) => {
        const isColor = "aTexCoord" in card.program.attributes,
            isPicking = card.program.name === "geo_object_picking";

        if (card.program.isBatch) {
            const [part] = read("aPart", vertex),
                scale = texel(part, shaders.PART_TEXELS.TEXEL_SCALE);

            return scale[3]
                ? [
                      uniforms.uRTCPositionHigh,
                      uniforms.uRTCPositionLow,
                      texel(part, shaders.PART_TEXELS.TEXEL_ROTATION),
                      scale.slice(0, 3),
                      texel(part, shaders.PART_TEXELS.TEXEL_TRANSLATE).slice(0, 3),
                      texel(part, shaders.PART_TEXELS.TEXEL_LOCAL_POSITION).slice(0, 3),
                      isColor && [
                          texel(part, shaders.PART_TEXELS.TEXEL_COLOR),
                          texel(part, shaders.PART_TEXELS.TEXEL_MATERIAL).slice(0, 3)
                      ],
                      isPicking && texel(part, shaders.PART_TEXELS.TEXEL_PICKING_COLOR).slice(0, 3)
                  ]
                : null;
        }

        return read("aDispose", instance)[0]
            ? [
                  ...["aRTCPositionHigh", "aRTCPositionLow", "qRot", "aScale", "aTranslate", "aLocalPosition"].map(
                      (name) => read(name, instance)
                  ),
                  isColor && [read("aColor", instance), uniforms.materialProperties],
                  isPicking && read("aPickingColor", instance)
              ]
            : null;
    };

    const draw = (count, offset, numInstances = 1) => {
        const isColor = "aTexCoord" in card.program.attributes,
            indices = buffers.ELEMENT_ARRAY_BUFFER.data,
            triangles = [];

        for (let instance = 0; instance < numInstances; instance++) {
            for (let i = offset / 4; i < offset / 4 + count; i += 3) {
                const vertices = [...indices.subarray(i, i + 3)],
                    object = readInstance(vertices[0], instance);

                if (!object) continue;

                triangles.push(
                    JSON.stringify([
                        ...vertices.map((v) => [
                            read("aVertexPosition", v),
                            isColor && [read("aVertexNormal", v), read("aTexCoord", v)]
                        ]),
                        object,
                        isColor && textures.slice(0, 4).map((t) => t.src || "")
                    ])
                );
            }
        }

        card.draws.push({ program: card.program, count, triangles });
    };

    let unit = 0;

    const setUniform = (name, ...value) => {
        if (name) uniforms[name] = value.length > 1 ? value.map(Math.fround) : value[0];
    };

    const known = {
        TEXTURE0: 0,
        TEXTURE1: 1,
        TEXTURE2: 2,
        TEXTURE3: 3,
        activeTexture: (i) => (unit = i),
        bindTexture: (target, texture) => (textures[unit] = texture),
        bindBuffer: (target, buffer) => (buffers[target] = buffer),
        vertexAttribPointer: (name, itemSize, type, normalized, stride, offset) => {
            if (!(name in card.program.attributes)) throw new Error(`${card.program.name} has no ${name}`);
            attributes[name] = { itemSize, data: buffers.ARRAY_BUFFER.data.subarray(offset / 4) };
        },
        uniform1i: setUniform,
        uniform1f: setUniform,
        uniform3f: setUniform,
        uniform3fv: (name, value) => setUniform(name, ...value),
        texSubImage2D: (target, level, x, y, width, height, format, type, data, offset) => {
            const texture = textures[unit];
            texture.data.set(data.subarray(offset, offset + width * height * 4), y * texture.width * 4);
            card.uploads.push([y, height]);
        },
        drawElements: (mode, count, type, offset) => draw(count, offset),
        deleteBuffer: (buffer) => alive.delete(buffer),
        deleteTexture: (texture) => alive.delete(texture)
    };

    // Constants are their own names, other functions do nothing
    card.gl = new Proxy(known, { get: (t, key) => (key in t ? t[key] : key === key.toUpperCase() ? key : () => {}) });

    card.programs = {};
    for (const name of PROGRAMS) {
        const { _attributes } = shaders[name](),
            create = (isBatch) => ({
                name,
                isBatch,
                gl: card.gl,
                uniforms: new Proxy({}, { get: (t, key) => key }),
                attributes: Object.fromEntries(
                    Object.keys(_attributes)
                        .filter((key) => (isBatch ? !_attributes[key].divisor : key !== "aPart"))
                        .map((key) => [key, key])
                ),
                activate: () => (card.program = isBatch ? batch : plain),
                variant: (mask) => (mask & shaders.GEO_OBJECT_BATCH ? batch : plain),
                drawElementsInstanced: (mode, count, type, offset, num) => draw(count, offset, num)
            }),
            batch = create(true),
            plain = create(false);

        card.programs[name] = plain;
    }

    card.handler = {
        gl: card.gl,
        programs: card.programs,
        defaultTexture: {},
        createArrayBuffer: (data, itemSize, numItems) => create({ data, itemSize, numItems }),
        createElementArrayBuffer: (data, itemSize, numItems) => create({ data, itemSize, numItems }),
        createStreamArrayBuffer: (itemSize, numItems) => create({ itemSize, numItems }),
        setStreamArrayBuffer: (buffer, data) => (buffer.data = data.slice()),
        createEmptyTexture2DExt: (width, height) =>
            create({ width, height, data: new Float32Array(width * height * 4) })
    };

    return card;
}

/** Looks from the origin along -Z */
function createCamera(options = {}) {
    const camera = new Camera({ width: 100, height: 100, viewAngle: 60, frustums: [[1, 1e6]], ...options });
    camera.set(options.eye || new Vec3(), options.look || new Vec3(0, 0, -1), new Vec3(0, 1, 0));
    camera.update();
    return camera;
}

function createScene(options) {
    const card = createVideoCard(),
        // Looks at the whole scene from afar
        light = createCamera({ eye: new Vec3(0, 0, 3000), look: new Vec3() });

    let numColors = 0;

    const renderer = {
        handler: card.handler,
        activeCamera: createCamera(),
        activeLightingFeatures: 0,
        _lightPosition: [0, 0, 0],
        _lightAmbient: [0, 0, 0],
        _lightDiffuse: [0, 0, 0],
        _lightSpecular: [0, 0, 0, 0],
        assignPickingColor: (entity) => {
            if (entity._pickingColor.isZero()) entity._pickingColor.set(++numColors, 0, 0);
        },
        clearPickingColor: () => {},
        requestRedraw: vi.fn(),
        bindLightingFeatures: () => {},
        releaseTexture: (texture) => card.alive.delete(texture)
    };
    const scene = { renderer, getFrameRotation: () => Quat.IDENTITY },
        collection = new EntityCollection(options),
        handler = collection.geoObjectHandler;

    handler.initProgram = () => {};
    collection.scene = scene;
    handler.bindScene(scene);

    /** Draw calls of a pass */
    const draw = (pass) => {
        card.draws = [];
        PASSES[pass](handler, light);
        return card.draws;
    };

    /** Triangles of all passes, their order means nothing */
    const drawAll = () =>
        Object.keys(PASSES).map(
            (pass) =>
                `${pass}: ${draw(pass)
                    .flatMap((d) => d.triangles)
                    .sort()
                    .join("\n")}`
        );

    return { card, renderer, collection, handler, draw, drawAll };
}

const createMesh = (options = {}) =>
    new Object3d({
        vertices: [0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3],
        normals: [0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1],
        texCoords: [0, 0, 1, 0, 0, 1, 1, 1],
        indices: [0, 1, 2, 0, 2, 3],
        ...options
    });

const createPart = (tag, options = {}, mesh = {}) =>
    new Entity({
        name: tag,
        relativePosition: true,
        geoObject: { tag, object3d: createMesh(mesh) },
        ...options
    });

/** Entity without a mesh and its parts */
function createModel(parts, options = {}) {
    const root = new Entity({ cartesian: new Vec3(0, 0, -100), batch: true, ...options });
    root.appendChildren(parts);
    return root;
}

describe("GeoObject batch", () => {
    beforeEach(() => {
        // Textures are ready at once
        vi.spyOn(InstanceData.prototype, "loadColorTexture").mockImplementation(function () {
            const renderer = this._geoObjectHandler._renderer;
            if (renderer && this._colorTextureSrc) {
                this._colorTexture = { src: this._colorTextureSrc };
            }
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** Pictures after random changes of a model, the same for the same seed */
    function play(seed, isBatch) {
        const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
            pick = (arr) => arr[Math.floor(random() * arr.length)],
            size = (k) => (random() * 2 - 1) * k,
            vec = (k) => new Vec3(size(k), size(k), size(k)),
            { collection, handler, drawAll } = createScene(),
            // A removed part clears the picking color that it shares with the model
            isRemovable = seed % 2 === 0,
            pictures = [];

        // Both ways skip what is out of view, but not by the same groups of objects
        handler._isTagVisible = () => true;

        let numParts = 0;

        const create = () => {
            const tag = `part${numParts % 4 === 3 ? numParts - 1 : numParts}`,
                k = numParts % 4 === 3 ? numParts - 1 : numParts;
            numParts++;
            return createPart(
                tag,
                {
                    cartesian: vec(5),
                    localPosition: vec(1),
                    scale: vec(2),
                    independentPicking: isRemovable || random() > 0.5,
                    visibility: random() > 0.2,
                    relativePosition: random() > 0.1
                },
                {
                    vertices: [0, 0, 0, 1, 0, 0, 0, 2 + k, 0, 0, 0, 3],
                    color: [0.2, 0.4, 0.1 * (k % 5), k % 3 ? 1 : 0.5],
                    ambientOcclusion: 1 - (k % 4) / 8,
                    roughness: (k % 7) / 7,
                    metallic: (k % 2) / 3,
                    colorTextureSrc: ["", "wood.png", "stone.png"][k % 3]
                }
            );
        };

        const root = new Entity({ cartesian: new Vec3(0, 0, -1000), batch: isBatch }),
            entities = [root],
            getLive = (e, res = []) => (res.push(e), e.childEntities.forEach((c) => getLive(c, res)), res);

        const append = () => {
            const part = create();
            pick(getLive(root)).appendChild(part);
            entities.push(part);
        };

        for (let i = 0; i < 6; i++) append();
        collection.add(root);
        pictures.push(drawAll());

        const changes = {
            move: (e) => e.setCartesian3v(e === root ? vec(50).add(new Vec3(0, 0, -1000)) : vec(5)),
            turn: (e) => e.setPitchYawRoll(size(3), size(3), size(3)),
            scale: (e) => e.setScale3v(random() > 0.5 ? new Vec3(2, 2, 2) : vec(2)),
            translate: (e) => e.geoObject && e.geoObject.setTranslate3v(vec(1)),
            hide: (e) => e.setVisibility(random() > 0.5),
            opacity: (e) => e.setOpacity(random() > 0.5 ? 1 : 0.4),
            color: (e) => e.geoObject && e.geoObject.setColor(random(), random(), random()),
            add: append,
            remove: (e) => isRemovable && e !== root && e.remove(),
            relative: (e) => e !== root && (e.relativePosition = !e.relativePosition),
            global: (e) => (e.forceGlobalRotation = !e.forceGlobalRotation),
            batch: (e) => (e.batch = isBatch && !e.batch),
            center: () => handler.setRelativeCenter(vec(500)),
            otherParent: (e) => {
                const parent = pick(getLive(root)),
                    live = getLive(e);
                if (isRemovable && e !== root && !live.includes(parent)) {
                    e.remove();
                    parent.appendChild(e);
                }
            }
        };

        for (let i = 0; i < 40; i++) {
            const name = pick(Object.keys(changes));
            changes[name](pick(getLive(root)));

            // Some changes come together in one frame
            if (random() > 0.3) pictures.push(drawAll());
        }

        return pictures;
    }

    test("draws the same triangles as separate objects after any changes, in every pass", () => {
        for (let seed = 1; seed <= 20; seed++) {
            const expected = play(seed, false),
                actual = play(seed, true);

            expect(actual.length).toBe(expected.length);
            for (let i = 0; i < expected.length; i++) {
                const isSame = actual[i].join() === expected[i].join();
                expect(isSame, `seed ${seed}, picture ${i}`).toBe(true);
            }
        }
    });

    test("takes one call for all parts with the same textures, and one for a pass without textures", () => {
        const { collection, draw } = createScene(),
            parts = [];

        for (let i = 0; i < 30; i++) {
            parts.push(createPart(`part${i}`, {}, { colorTextureSrc: ["", "wood.png", "stone.png"][i % 3] }));
        }
        collection.add(createModel(parts));

        expect(draw("opaque").length).toBe(3);
        expect(draw("forward").length).toBe(3);
        expect(draw("picking").length).toBe(1);
        expect(draw("depth").length).toBe(1);
        expect(draw("shadow").length).toBe(1);
        expect(draw("transparent").length).toBe(0);

        parts[0].setOpacity(0.5);
        draw("opaque");
        expect(draw("transparent").length).toBe(1);
        expect(draw("shadow")[0].triangles.length).toBe(29 * 2);
        expect(draw("projector")[0].triangles.length).toBe(30 * 2);
    });

    test("a model is one mesh, it is skipped only as a whole", () => {
        const { collection, renderer, draw } = createScene(),
            indices = new Array(900).fill(0).map((_, i) => i % 3),
            parts = [-300, -100, 100, 300].map((x, i) =>
                createPart(`part${i}`, { cartesian: new Vec3(x, 0, 0) }, { indices })
            ),
            root = createModel(parts, { cartesian: new Vec3(0, 0, -1000) });
        collection.add(root);

        const count = () => draw("opaque").map((d) => d.count / 900);
        expect(count()).toEqual([4]);

        // The picture is 577 to the left and to the right of the camera
        renderer.activeCamera = createCamera({ eye: new Vec3(-777, 0, 0), look: new Vec3(-777, 0, -1) });
        expect(count()).toEqual([4]);

        renderer.activeCamera = createCamera({ look: new Vec3(0, 0, 1) });
        expect(count()).toEqual([]);

        // A part behind the camera takes the sphere of the model along
        parts[3].setCartesian(300, 0, 2000);
        expect(count()).toEqual([4]);

        root.setVisibility(false);
        expect(count()).toEqual([]);
    });

    test("a model enlarged for the picking is always drawn into the picking buffer", () => {
        const { collection, draw } = createScene({ pickingScale: 100 });
        collection.add(createModel([createPart("part")], { cartesian: new Vec3(100, 0, -100) }));

        expect(draw("opaque").length).toBe(0);
        expect(draw("picking").length).toBe(1);
    });

    test("spheres hold the drawn parts", () => {
        const { collection, handler, draw } = createScene(),
            parts = [];

        for (let i = 0; i < 20; i++) {
            const part = createPart(`part${i}`, {
                cartesian: new Vec3(Math.sin(i) * 50, i, Math.cos(i * 2) * 30),
                scale: new Vec3(i - 10, 2, 3),
                pitch: i,
                yaw: i * 2,
                visibility: i % 4 > 0
            });
            part.geoObject.setTranslate3v(new Vec3(i, 1, 2));
            parts.push(part);
        }
        collection.add(createModel(parts, { roll: 1 }));
        draw("opaque");

        const batch = handler._batches[0];

        for (const { geoObject } of parts) {
            if (!geoObject.getVisibility()) continue;

            for (let i = 0; i < geoObject.vertices.length; i += 3) {
                const v = new Vec3(...geoObject.vertices.slice(i, i + 3))
                        .mulA(geoObject.getScale())
                        .addA(geoObject.getTranslate()),
                    p = geoObject.getRotation().mulVec3(v).addA(geoObject.getLocalPosition());

                expect(p.distance(batch._bodySphere.center)).toBeLessThan(batch._bodySphere.radius + 1e-6);
            }
        }

        expect(batch._rootSphere.center.toArray()).toEqual([0, 0, -100]);
    });

    test("sends only the lines of changed parts to the video card", () => {
        const { card, renderer, collection, drawAll } = createScene(),
            parts = [];

        for (let i = 0; i < 200; i++) parts.push(createPart(`part${i}`));
        const root = createModel(parts);
        collection.add(root);
        drawAll();
        expect(card.uploads).toEqual([[0, 4]]);

        const getUploads = (change) => {
            card.uploads = [];
            renderer.requestRedraw.mockClear();
            change();
            drawAll();
            return card.uploads;
        };

        expect(getUploads(() => {})).toEqual([]);

        expect(getUploads(() => parts[70].setCartesian(1, 2, 3))).toEqual([[1, 1]]);
        expect(renderer.requestRedraw).toHaveBeenCalled();
        expect(getUploads(() => parts[199].geoObject.setColor(1, 0, 0))).toEqual([[3, 1]]);
        // One call takes the lines between the changed parts too
        expect(getUploads(() => [65, 199].forEach((i) => parts[i].setVisibility(false)))).toEqual([[1, 3]]);
    });

    test("builds the mesh again only for new, removed and replaced parts", () => {
        const { collection, handler, draw, drawAll } = createScene(),
            parts = [createPart("part0"), createPart("part1")];
        collection.add(createModel(parts));
        drawAll();

        let { _vertexBuffer, _indicesBuffer } = handler._batches[0];
        const isBuilt = (change) => {
            const prev = [_vertexBuffer, _indicesBuffer];
            change();
            drawAll();
            ({ _vertexBuffer, _indicesBuffer } = handler._batches[0]);
            return [_vertexBuffer !== prev[0], _indicesBuffer !== prev[1]];
        };

        expect(isBuilt(() => parts[0].setCartesian(1, 2, 3))).toEqual([false, false]);
        expect(isBuilt(() => parts[1].setVisibility(false))).toEqual([false, false]);
        expect(isBuilt(() => parts[0].geoObject.setColor(1, 0, 0))).toEqual([false, false]);

        // Opaque triangles go first
        expect(isBuilt(() => parts[0].setOpacity(0.5))).toEqual([false, true]);
        expect(isBuilt(() => parts[0].setOpacity(0.4))).toEqual([false, false]);

        expect(isBuilt(() => parts[1].remove())).toEqual([true, true]);
        expect(isBuilt(() => parts[0].appendChild(createPart("part2")))).toEqual([true, true]);

        const mesh = createMesh({ indices: [0, 1, 2] });
        expect(isBuilt(() => parts[0].geoObject.setObject(mesh))).toEqual([true, true]);
        expect(draw("picking")[0].triangles.length).toBe(3);
    });

    test("holds only children with relative position, a child with its own flag has another batch", () => {
        const { collection, handler, draw } = createScene(),
            door = createPart("door", { batch: true }),
            handle = createPart("handle"),
            car = createPart("car", { relativePosition: false }),
            wheel = createPart("wheel");
        door.appendChild(handle);
        car.appendChild(wheel);
        const root = createModel([createPart("wall"), door, car]);
        collection.add(root);

        const getRoots = () => [door, handle, car, wheel].map((e) => e.getBatchRoot());

        expect(getRoots()).toEqual([door, door, null, null]);
        expect(handler._batches.length).toBe(2);
        expect(car.geoObject.instanceData).not.toBe(handler._batches[0]);
        expect(draw("opaque").length).toBe(4);

        car.relativePosition = true;
        door.batch = false;
        expect(getRoots()).toEqual([root, root, root, root]);
        expect(handler._batches.length).toBe(1);
        expect(handler._instanceDataMapValues).toEqual([]);
        expect(handler._geoObjects.length).toBe(5);
        expect(draw("opaque").length).toBe(1);
        expect(draw("opaque")[0].triangles.length).toBe(10);
    });

    test("an entity appended to another parent leaves its batch", () => {
        const { collection, handler, draw } = createScene(),
            part = createPart("part"),
            first = createModel([createPart("wall"), part]),
            second = createModel([], { batch: false }),
            third = createModel([]);
        collection.addEntities([first, second, third]);

        second.appendChild(part);
        expect(handler._instanceDataMapValues).toEqual([part.geoObject._tagData]);
        expect(draw("opaque").flatMap((d) => d.triangles).length).toBe(4);

        third.appendChild(part);
        expect(part.geoObject._tagData._batchRoot).toBe(third);
        expect(handler._instanceDataMapValues).toEqual([]);
        expect(draw("opaque").flatMap((d) => d.triangles).length).toBe(4);
    });

    test("releases its buffers and textures", () => {
        const { card, collection, handler, drawAll } = createScene(),
            spy = InstanceData.prototype.loadColorTexture.mockImplementation(function () {
                this._colorTexture = { src: "wood.png" };
                card.alive.add(this._colorTexture);
            }),
            parts = [createPart("part0"), createPart("part1")],
            root = createModel(parts);

        collection.add(root);
        drawAll();
        // Vertices, normals, texture coordinates, parts, indices, the table and one texture for both parts
        expect(card.alive.size).toBe(7);
        expect(spy).toHaveBeenCalledTimes(1);

        parts[0].appendChild(createPart("part2"));
        drawAll();
        expect(card.alive.size).toBe(7);
        expect(spy).toHaveBeenCalledTimes(1);

        root.batch = false;
        drawAll();
        root.batch = true;
        drawAll();
        expect(card.alive.size).toBe(7);

        collection.removeEntity(root);
        expect(card.alive.size).toBe(0);
        expect(handler._batches).toEqual([]);
        expect(parts[0].geoObject._handler).toBe(null);

        collection.add(root);
        drawAll();
        expect(card.alive.size).toBe(7);

        collection.clear();
        expect(card.alive.size).toBe(0);
        expect(handler._batches).toEqual([]);
    });

    test("a part whose mesh is loaded later is drawn when it comes", async () => {
        const { collection, draw } = createScene(),
            loadObj = vi.spyOn(Object3d, "loadObj").mockResolvedValue([createMesh()]),
            createLamp = (tag) => new Entity({ relativePosition: true, geoObject: { tag, objSrc: `${tag}.obj` } }),
            count = () => draw("opaque").flatMap((d) => d.triangles).length / 2,
            root = createModel([createLamp("lamp")]);
        collection.add(root);
        expect(count()).toBe(0);

        root.appendChild(createPart("wall"));
        root.appendChild(createLamp("lamp"));
        expect(count()).toBe(1);

        await Promise.resolve();
        expect(count()).toBe(3);

        // The mesh of the tag is ready
        root.appendChild(createLamp("lamp"));
        expect(count()).toBe(4);
        expect(loadObj).toHaveBeenCalledTimes(1);

        // A part that gets a source leaves the batch
        const wall = root.childEntities[1];
        wall.geoObject.setObjectSrc("wall.obj");
        expect(wall.geoObject._tagData._batchRoot).toBe(null);
        expect(count()).toBe(4);

        // Only a part without a mesh is left
        const parts = root.childEntities.slice();
        loadObj.mockReturnValue(new Promise(() => {}));
        root.appendChild(createLamp("other"));
        parts.forEach((part) => part.remove());
        expect(count()).toBe(0);
    });

    test("a model added before the scene is drawn when the scene comes", () => {
        const { collection, handler, draw } = createScene(),
            scene = collection.scene,
            part = createPart("part");

        collection.scene = handler._scene = handler._renderer = null;
        collection.add(createModel([part]));

        collection.scene = scene;
        handler.bindScene(scene);
        collection.createPickingColors();

        expect(draw("opaque")[0].triangles.length).toBe(2);
        expect(part._pickingColor.isZero()).toBe(false);
        expect(draw("picking")[0].triangles[0]).toContain(
            JSON.stringify([Math.fround(part._pickingColor.x / 255), 0, 0])
        );
    });

    test("objects that wait for an update still get it when others go to a batch", () => {
        const { collection, draw } = createScene(),
            cube = createPart("cube", { relativePosition: false, cartesian: new Vec3(0, 0, -10) }),
            root = createModel([createPart("wall")], { batch: false });
        collection.addEntities([cube, root]);
        draw("opaque");

        cube.setCartesian(0, 0, -20);
        root.batch = true;
        expect(draw("opaque").flatMap((d) => d.triangles)[2]).toContain("[0,0,-20]");

        cube.setCartesian(0, 0, -30);
        expect(draw("opaque").flatMap((d) => d.triangles)[2]).toContain("[0,0,-30]");
    });
});
