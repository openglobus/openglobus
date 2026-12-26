import { GeoImage } from "../../src/layer/GeoImage";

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
