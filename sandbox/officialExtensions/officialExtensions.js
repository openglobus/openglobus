import {
    Entity,
    GeoImage,
    Globe,
    GlobusRgbTerrain,
    Gltf,
    LonLat,
    Object3d,
    OpenStreetMap,
    Vector
} from "../../lib/og.es.js";

const EXTENSIONS = [
    "ruler",
    "drawing",
    "selection",
    "geoimage-drag",
    "elevation-profile",
    "drag-and-drop",
    "entity-editor",
    "entity-tree",
    "lighting",
    "atmosphere-config"
];

const url = (name) => `https://cdn.jsdelivr.net/npm/@openglobus/ext-${name}/dist/index.js`;

DracoDecoderModule().then((decoderModule) => {
    Gltf.connectDracoDecoderModule(decoderModule);
});

function createGrid() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "rgba(255, 200, 0, 0.6)";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "black";
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, 256, 256);
    ctx.fillStyle = "black";
    ctx.font = "bold 28px Arial";
    ctx.textAlign = "center";
    ctx.fillText("GeoImage", 128, 138);
    return canvas.toDataURL();
}

const image = new GeoImage("GeoImage", {
    src: createGrid(),
    corners: [
        [7.62, 46.03],
        [7.68, 46.03],
        [7.68, 45.99],
        [7.62, 45.99]
    ],
    opacity: 0.8
});

const objects = new Vector("Objects", {
    entities: [
        new Entity({
            name: "Cube",
            lonlat: new LonLat(7.6, 45.98, 3500),
            geoObject: {
                tag: "cube",
                color: "#3c8cff",
                object3d: Object3d.createCube(300, 300, 300)
            }
        })
    ]
});

const globe = new Globe({
    target: "earth",
    terrain: new GlobusRgbTerrain(),
    layers: [new OpenStreetMap(), image, objects],
    fontsSrc: "../../res/fonts"
});

globe.planet.camera.setLonLat(new LonLat(7.58, 45.93, 9000), new LonLat(7.65, 46.0, 3000));

const list = document.getElementById("list");
const status = document.getElementById("status");

for (const name of EXTENSIONS) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    label.append(checkbox, ` ${name}`);
    list.appendChild(label);

    checkbox.onchange = async () => {
        checkbox.disabled = true;
        status.textContent = "";
        try {
            if (checkbox.checked) {
                await globe.extensions.load(url(name));
            } else {
                await globe.extensions.remove(`og.${name}`);
            }
        } catch (e) {
            status.textContent = `${name}: ${e.message}`;
            checkbox.checked = !checkbox.checked;
        }
        checkbox.disabled = false;
    };
}

window.globe = globe;
