import { Entity } from "../../src/entity/Entity";
import { EntityCollection } from "../../src/entity/EntityCollection";
import { Vector } from "../../src/layer/Vector";
import { Object3d } from "../../src/Object3d";
import { Quat } from "../../src/math/Quat";
import { Vec3 } from "../../src/math/Vec3";
import { TextureResourceManager } from "../../src/utils/TextureResourceManager";
import { setTextureResourceMeta } from "../../src/utils/textureResourceMeta";

const TEXTURES = {
    colorTextureSrc: "gated://color.png",
    normalTextureSrc: "gated://normal.png",
    ambientOcclusionTextureSrc: "gated://ao.png",
    metallicRoughnessTextureSrc: "gated://mr.png"
};

const TEXTURES_COUNT = Object.keys(TEXTURES).length;

/** Stand-in for the network: an image loads only when the test releases it */
class GatedImage {
    static instances = [];

    static async releaseAll() {
        GatedImage.instances.splice(0).forEach((image) => image.release());
        await new Promise((resolve) => setTimeout(resolve, 0));
    }

    constructor() {
        this.complete = false;
        this.naturalWidth = 0;
        this.naturalHeight = 0;
        this._src = "";
        this._onLoad = [];
        GatedImage.instances.push(this);
    }

    set src(value) {
        this._src = value;
        setTextureResourceMeta(this, { sourceUri: value });
    }

    get src() {
        return this._src;
    }

    addEventListener(name, callback) {
        name === "load" && this._onLoad.push(callback);
    }

    removeEventListener() {}

    release() {
        this.complete = true;
        this.naturalWidth = this.naturalHeight = 8;
        this._onLoad.forEach((callback) => callback());
    }
}

function createStubScene() {
    const handler = {
        gl: { SRGB8_ALPHA8: 1, REPEAT: 2, deleteBuffer: () => {} },
        createTextureDefault: vi.fn(() => ({})),
        deleteTexture: vi.fn()
    };
    const textures = new TextureResourceManager(handler);
    const renderer = {
        handler,
        acquireTexture: vi.fn((params) => textures.acquireTexture(params)),
        releaseTexture: (texture) => textures.releaseTexture(texture),
        assignPickingColor: () => {},
        clearPickingColor: () => {},
        requestRedraw: () => {}
    };
    return { handler, textures, renderer, scene: { renderer, getFrameRotation: () => Quat.IDENTITY } };
}

function bindCollection(collection, scene) {
    collection.geoObjectHandler.initProgram = () => {};
    collection.geoObjectHandler.update = () => {};
    collection.scene = scene;
    collection.geoObjectHandler.bindScene(scene);
}

function createEntity() {
    return new Entity({
        cartesian: new Vec3(1, 2, 3),
        geoObject: {
            tag: "textured",
            object3d: new Object3d({
                vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
                normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
                texCoords: [0, 0, 1, 0, 0, 1],
                indices: [0, 1, 2],
                ...TEXTURES
            })
        }
    });
}

describe("GeoObject texture that arrives late", () => {
    let OriginalImage;
    let rejections;

    const onRejection = (error) => rejections.push(error);

    beforeEach(() => {
        rejections = [];
        GatedImage.instances = [];
        OriginalImage = global.Image;
        global.Image = GatedImage;
        process.on("unhandledRejection", onRejection);
    });

    afterEach(() => {
        global.Image = OriginalImage;
        process.off("unhandledRejection", onRejection);
    });

    test("is created for a live object and deleted with it", async () => {
        const { scene, handler, textures } = createStubScene();
        const collection = new EntityCollection();
        bindCollection(collection, scene);

        const entity = createEntity();
        collection.add(entity);
        await GatedImage.releaseAll();

        const data = entity.geoObject._tagData;
        expect(data._colorTexture).toBeTruthy();
        expect(data._normalTexture).toBeTruthy();
        expect(data._ambientOcclusionTexture).toBeTruthy();
        expect(data._metallicRoughnessTexture).toBeTruthy();
        expect(textures.getStats()).toEqual({ entries: TEXTURES_COUNT, refs: TEXTURES_COUNT });

        collection.removeEntity(entity);
        expect(textures.getStats()).toEqual({ entries: 0, refs: 0 });
        expect(handler.deleteTexture).toHaveBeenCalledTimes(TEXTURES_COUNT);
    });

    test("is not created when the globe has been destroyed meanwhile", async () => {
        const { scene, handler, renderer } = createStubScene();
        const collection = new EntityCollection();
        bindCollection(collection, scene);
        collection.add(createEntity());

        // Handler.destroy leaves the handler without the context
        handler.gl = null;
        await GatedImage.releaseAll();

        expect(rejections).toEqual([]);
        expect(renderer.acquireTexture).not.toHaveBeenCalled();
    });

    test("is not created when the object has been removed meanwhile", async () => {
        const { scene, renderer } = createStubScene();
        const collection = new EntityCollection();
        bindCollection(collection, scene);

        const entity = createEntity();
        collection.add(entity);
        collection.removeEntity(entity);
        await GatedImage.releaseAll();

        expect(renderer.acquireTexture).not.toHaveBeenCalled();
    });

    test("is taken once for a layer created with entities", async () => {
        const { scene, textures } = createStubScene();
        const entity = createEntity();
        const layer = new Vector("layer", { entities: [entity] });

        // The same order as in Vector.addTo
        bindCollection(layer._geoObjectEntityCollection, scene);
        layer.setEntities(layer.getEntities());
        await GatedImage.releaseAll();
        expect(textures.getStats()).toEqual({ entries: TEXTURES_COUNT, refs: TEXTURES_COUNT });

        layer.removeEntity(entity);
        expect(textures.getStats()).toEqual({ entries: 0, refs: 0 });
    });

    test("does not add references when the collection is bound again", async () => {
        const { scene, handler, textures } = createStubScene();
        const collection = new EntityCollection();
        bindCollection(collection, scene);
        collection.add(createEntity());
        await GatedImage.releaseAll();

        collection.geoObjectHandler.bindScene(scene);
        await GatedImage.releaseAll();

        expect(textures.getStats()).toEqual({ entries: TEXTURES_COUNT, refs: TEXTURES_COUNT });
        expect(handler.deleteTexture).not.toHaveBeenCalled();
    });

    test("releases the texture it replaces", async () => {
        const { scene, handler, textures } = createStubScene();
        const collection = new EntityCollection();
        bindCollection(collection, scene);
        const entity = createEntity();
        collection.add(entity);
        await GatedImage.releaseAll();

        const data = entity.geoObject._tagData;
        const previous = data._colorTexture;
        collection.geoObjectHandler.setColorTextureTag("gated://new-color.png", "textured");
        await GatedImage.releaseAll();

        expect(data._colorTexture).not.toBe(previous);
        expect(handler.deleteTexture).toHaveBeenCalledExactlyOnceWith(previous);
        expect(textures.getStats()).toEqual({ entries: TEXTURES_COUNT, refs: TEXTURES_COUNT });
    });
});
