import { Globe, GlobusRgbTerrain, Bing, Vector, Entity, Object3d, LonLat, Vec3, control } from "../../lib/og.es.js";

const MOON_RADIUS = 1737400;
const MOON_DISTANCE = 384400000;

// Keeps the Moon behind the mountains that stand beyond the horizon
const HORIZON_MARGIN = 500000;

const moonLayer = new Vector("Moon", {
    pickingEnabled: false,
    shadeMode: "phong",
    receiveShadows: false
});

const globe = new Globe({
    target: "earth",
    name: "Earth",
    terrain: new GlobusRgbTerrain(),
    layers: [new Bing(), moonLayer],
    atmosphereEnabled: true,
    maxAltitude: 500000000,
    fontsSrc: "../../res/fonts",
    resourcesSrc: "../../res",
    sun: {
        dateTime: new Date(Date.UTC(2026, 11, 15, 12, 0, 0))
    }
});

const { planet } = globe;

const moonPosition = planet.ellipsoid.lonLatToCartesian(new LonLat(-165, 3)).normalize().scale(MOON_DISTANCE);

moonLayer.add(
    new Entity({
        name: "Moon",
        cartesian: moonPosition,
        geoObject: {
            tag: "moon",
            instanced: true,
            object3d: Object3d.createSphere(64, 64, MOON_RADIUS),
            color: "rgb(170,168,162)"
        },
        label: {
            text: "Moon",
            size: 14,
            offset: [0, 24],
            align: "center",
            color: "white",
            outlineColor: "black"
        }
    })
);

/**
 * At its true distance the Moon falls out of the depth buffer, so the layer is pulled
 * towards the camera: right behind the horizon, where the Earth still covers it.
 */
function updateMoonDepth() {
    const eye = planet.camera.eye;
    const horizon = Math.sqrt(Math.max(eye.length2() - planet.ellipsoid.getPolarSize() ** 2, 0));
    const depthDistance = horizon + HORIZON_MARGIN + MOON_RADIUS;

    moonLayer.depthOffset = Math.min(depthDistance - eye.distance(moonPosition), 0);
}

planet.renderer.events.on("predraw", updateMoonDepth);

planet.addControls([new control.TimelineControl(), new control.LayerSwitcher()]);

const eye = planet.ellipsoid.lonLatToCartesian(new LonLat(30, 5, 20000000));
planet.camera.set(eye, new Vec3(), new Vec3(0, 0, 1));
planet.camera.update();

window.__globus__ = globe;
