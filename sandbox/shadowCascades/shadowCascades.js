import {
    Globe,
    control,
    Vector,
    Entity,
    LonLat,
    OpenStreetMap,
    GlobusRgbTerrain,
    Bing,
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

// Small cubes standing on the ground, to see the near cascades.
const towerSizes = [10, 30, 100, 300];

for (let i = 0; i < towerSizes.length; i++) {
    for (let j = 0; j < 3; j++) {
        let size = towerSizes[i];
        let lonLat = new LonLat(9.0 + i * 0.01, 46.42 + j * 0.006);

        globus.planet.terrain.getHeightAsync(
            lonLat,
            (height) => {
                addCube(`tower-${i}-${j}`, lonLat.lon, lonLat.lat, height + size * 0.5, size);
            },
            15
        );
    }
}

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

window.shadowCascadesSandbox = {
    globus,
    shadows,
    shadowMaps: shadows.shadowMaps,
    fit: shadows.fit,
    getView,
    setView
};
