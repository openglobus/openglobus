import {
    Globe,
    control,
    Vector,
    Entity,
    LonLat,
    OpenStreetMap,
    GlobusRgbTerrain,
    Bing,
    Gltf,
    Object3d,
    XYZ
} from "../../lib/og.es.js";

let myObjects = new Vector("myObjects", {
    scaleByDistance: [1, 1, 1]
});

const globus = new Globe({
    target: "earth",
    name: "Earth",
    terrain: new GlobusRgbTerrain(),
    layers: [
        new XYZ("white", {
            isBaseLayer: true
        }),
        new Bing(),
        new OpenStreetMap(),
        myObjects
    ],
    atmosphereEnabled: true,
    idleMode: true,
    fontsSrc: "../../res/fonts",
    sun: {
        localDateTime: new Date(Date.UTC(2026, 7, 4, 18, 0))
    }
});

globus.planet.addControl(new control.TimelineControl());
globus.planet.addControl(new control.DebugInfo());
globus.planet.addControl(new control.LayerSwitcher());
globus.planet.addControl(new control.ToggleWireframe());
globus.extensions
    .load([
        "https://cdn.jsdelivr.net/npm/@openglobus/ext-entity-editor/dist/index.js",
        "https://cdn.jsdelivr.net/npm/@openglobus/ext-entity-tree/dist/index.js"
    ])
    .then(([editor, tree]) => {
        editor.exports.events.on("select", (entity) => tree.exports.addEntity(entity));
    });

function addCube(name, lon, lat, height, size) {
    myObjects.add(
        new Entity({
            name,
            lonlat: new LonLat(lon, lat, height),
            independentPicking: true,
            geoObject: {
                tag: name,
                object3d: Object3d.createCube(size, size, size).setColor("white")
            }
        })
    );
}

addCube("sky-cube", 9.0814898, 46.4864594, 10000, 10000);
addCube("sky-cube-medium", 9.2314898, 46.4864594, 6000, 6000);
addCube("sky-cube-small", 8.9514898, 46.4864594, 3000, 3000);

// Cubes of different sizes over the valley
const cubeSizes = [10, 30, 100, 300];

for (let i = 0; i < cubeSizes.length; i++) {
    for (let j = 0; j < 3; j++) {
        addCube(`cube-${i}-${j}`, 9.0 + i * 0.01, 46.42 + j * 0.006, 2000, cubeSizes[i]);
    }
}

Gltf.loadGlb("./House.glb").then((gltf) => {
    const house = gltf.toEntities().find((entity) => entity.name === "House");
    house.setLonLat(new LonLat(9.0404, 46.4286, 1077.5));
    house.batch = true;
    myObjects.add(house);
});

const camera = globus.planet.camera;
camera.setLonLat(new LonLat(9.0401, 46.4284, 1090), new LonLat(9.0404, 46.4286, 1081));

// Coarse terrain, while the detailed one is loading, pushes the camera up.
camera.setTerrainCollisionActivity(false);
globus.planet.quadTreeStrategy.events.on("terraincompleted", () =>
    camera.setTerrainCollisionActivity(!camera.isOrthographic)
);

const shadows = new control.PlanetCascadeShadowMap();
globus.planet.addControl(shadows);
globus.planet.addControl(new control.PlanetCascadeShadowMapConfig());

function getView() {
    let camera = globus.planet.camera;
    let look = camera.eye.add(camera.getForward().scaleTo(1000));
    let sun = globus.sun;

    return JSON.stringify({
        eye: [camera.eye.x, camera.eye.y, camera.eye.z],
        look: [look.x, look.y, look.z],
        up: [camera.getUp().x, camera.getUp().y, camera.getUp().z],
        sunLocalDateTime: sun.localDateTime ? sun.localDateTime.toISOString() : null,
        sunDateTime: sun.dateTime ? sun.dateTime.toISOString() : null
    });
}

function setView(view) {
    if (typeof view === "string") {
        view = JSON.parse(view);
    }

    let camera = globus.planet.camera;
    let [eye, look, up] = [view.eye, view.look, view.up].map((v) => camera.eye.constructor.fromVec(v));

    if (view.sunLocalDateTime) {
        globus.sun.setLocalDateTime(new Date(view.sunLocalDateTime));
    } else if (view.sunDateTime) {
        globus.sun.setDateTime(new Date(view.sunDateTime));
    }

    camera.set(eye, look, up);
    camera.update();
    globus.planet.renderer.requestRedraw?.();
}

globus.planet.addControl(new control.OrthoSwitcher());

window.shadowCascadesSandbox = {
    globus,
    shadows,
    shadowMaps: shadows.shadowMaps,
    fit: shadows.fit,
    getView,
    setView
};
