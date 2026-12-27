import { GeoImage } from "../../src/layer/GeoImage";
import { EPSG3857 } from "../../src/proj/EPSG3857";
import { GeoImageCreator } from "../../src/utils/GeoImageCreator";

const CORNERS = [
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0]
];

// jsdom does not load images
function load(image, size) {
    image.width = size;
    image.height = size;
    image.dispatchEvent(new Event("load"));
}

const getState = (layer) => [layer._sourceReady, layer._frameWidth, layer._frameHeight];

test("GeoImage is ready when its image is loaded", () => {
    const layer = new GeoImage("image", { corners: CORNERS });

    layer.setSrc("a.png");
    expect(layer._sourceReady).toBe(false);

    load(layer._image, 256);
    expect(getState(layer)).toEqual([true, 512, 1024]);
});

test.each([
    ["setSrc", (layer) => layer.setSrc("b.png")],
    ["setImage", (layer) => layer.setImage(new Image())]
])("GeoImage waits for the new image when %s replaces an image that is still loading", (_name, replace) => {
    const layer = new GeoImage("image", { corners: CORNERS });

    layer.setSrc("a.png");
    const oldImage = layer._image;
    replace(layer);
    const newImage = layer._image;

    load(oldImage, 64);
    expect(layer._sourceReady).toBe(false);

    load(newImage, 256);
    expect(getState(layer)).toEqual([true, 512, 1024]);
});

describe("GeoImage drawn on the planet", () => {
    let layer, alive, drawFrame;

    const replaceImage = (size) => {
        layer.setSrc(`${size}.png`);
        load(layer._image, size);
        drawFrame();
    };

    beforeEach(() => {
        // Textures and buffers that are not deleted yet
        alive = new Set();

        const create = (width, height) => {
            const resource = { width, height };
            alive.add(resource);
            return resource;
        };
        const remove = (resource) => alive.delete(resource);

        const gl = new Proxy(
            { deleteTexture: remove, deleteBuffer: remove },
            { get: (target, key) => target[key] || (() => {}) }
        );

        const planet = {
            _layers: [],
            quadTreeStrategy: { projection: EPSG3857 },
            renderer: {
                isInitialized: () => false,
                requestRedraw() {},
                handler: {
                    gl,
                    programs: { geoImageTransform: { activate() {}, attributes: {}, uniforms: {} } },
                    createArrayBuffer: () => create(),
                    createEmptyTexture_l: create,
                    createTexture_l: (image) => create(image.width, image.height)
                }
            }
        };

        const creator = new GeoImageCreator(planet);
        creator._framebuffer = { setSize() {}, activate() {}, bindOutputTexture() {}, deactivate() {} };
        creator._indexBuffer = {};
        planet._geoImageCreator = creator;
        drawFrame = () => creator.frame();

        layer = new GeoImage("image", { corners: CORNERS });
        layer._assignPlanet(planet);
        replaceImage(64);
    });

    test.each([
        ["bigger", 256, { width: 512, height: 1024 }],
        ["smaller", 16, { width: 32, height: 64 }]
    ])("the layer texture gets the size of a %s image", (_name, size, expected) => {
        replaceImage(size);
        expect(layer._materialTexture).toEqual(expected);
    });

    test("an image of the same size is drawn to the same layer texture", () => {
        const texture = layer._materialTexture;
        replaceImage(64);
        expect(layer._materialTexture).toBe(texture);
    });

    test("new corners set while the next image is loading do not lose it", () => {
        layer.setSrc("next.png");
        layer.setCorners(CORNERS.map(([lon, lat]) => [lon + 1, lat]));
        drawFrame();
        expect(layer._sourceTexture).toEqual({ width: 64, height: 64 });

        load(layer._image, 256);
        drawFrame();
        expect(layer._sourceTexture).toEqual({ width: 256, height: 256 });
    });

    test("replaced images leave no textures and buffers", () => {
        const count = alive.size;
        for (const size of [64, 256, 64, 16]) {
            replaceImage(size);
        }
        expect(alive.size).toBe(count);
    });
});
