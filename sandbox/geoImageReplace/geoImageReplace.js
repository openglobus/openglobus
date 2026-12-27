import { Extent, GeoImage, Globe, OpenStreetMap } from "../../lib/og.es.js";

const COLORS = ["#d9534f", "#5cb85c", "#428bca", "#f0ad4e", "#6f5499"];

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let count = 0;

// Every picture has its own number and color, and a mark in each corner
function createPicture(width, height) {
    const canvas = document.createElement("canvas"),
        ctx = canvas.getContext("2d"),
        size = Math.min(width, height),
        mark = size / 5;

    canvas.width = width;
    canvas.height = height;

    ctx.fillStyle = COLORS[count++ % COLORS.length];
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "white";
    for (const x of [0, width - mark]) {
        for (const y of [0, height - mark]) {
            ctx.fillRect(x, y, mark, mark);
        }
    }

    ctx.font = `bold ${size / 2}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(count, width / 2, height / 2);

    return canvas.toDataURL();
}

const getCorners = (lon) => [
    [lon, 55],
    [lon + 25, 55],
    [lon + 25, 40],
    [lon, 40]
];

const layer = new GeoImage("image", {
    src: createPicture(256, 256),
    corners: getCorners(10)
});

const globus = new Globe({
    target: "globus",
    name: "Earth",
    layers: [new OpenStreetMap(), layer],
    viewExtent: Extent.createFromArray([5, 36, 40, 58]),
    atmosphereEnabled: false,
    fontsSrc: "../../res/fonts",
    resourcesSrc: "../../res"
});

// Source textures of the pictures that are not deleted yet
const sourceTextures = new Set();

const handler = globus.renderer.handler,
    gl = handler.gl,
    createTexture = handler.createTexture_l,
    deleteTexture = gl.deleteTexture;

handler.createTexture_l = function (image, ...args) {
    const texture = createTexture.call(this, image, ...args);
    if (image instanceof HTMLImageElement && image.src.startsWith("data:image/png")) {
        sourceTextures.add(texture);
    }
    return texture;
};

gl.deleteTexture = function (texture) {
    sourceTextures.delete(texture);
    deleteTexture.call(this, texture);
};

function report() {
    const ok = sourceTextures.size === 1 && layer.getFrameWidth > 0;
    $("out").textContent =
        `picture: ${count}\n` +
        `layer texture: ${layer.getFrameWidth} x ${layer.getFrameHeight}\n` +
        `source textures: ${sourceTextures.size}`;
    $("check").textContent = ok ? "OK" : "WRONG";
    $("check").className = ok ? "ok" : "bad";
}

layer.events.on("loadend", report);

// The first image is loaded when it is already replaced by the second one
$("race").onclick = async () => {
    const first = new Image(),
        second = new Image();

    layer.setImage(first);
    layer.setImage(second);

    await wait(500);
    first.src = createPicture(256, 256);
    await wait(1500);
    second.src = createPicture(256, 256);
};

// The layer is drawn at the new place before the next image is loaded
$("move").onclick = async () => {
    const next = new Image(),
        lon = layer.getCorners()[0][0];

    layer.setImage(next);
    layer.setCorners(getCorners(lon === 10 ? 20 : 10));

    await wait(1000);
    next.src = createPicture(256, 256);
};

$("small").onclick = () => layer.setSrc(createPicture(64, 64));
$("big").onclick = () => layer.setSrc(createPicture(1024, 1024));
$("wide").onclick = () => layer.setSrc(createPicture(1500, 300));

$("many").onclick = async () => {
    for (let i = 0; i < 30; i++) {
        layer.setSrc(createPicture(256, 256));
        await wait(100);
    }
};
