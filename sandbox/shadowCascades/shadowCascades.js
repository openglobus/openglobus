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
    ShadowMap,
    XYZ,
    ShadowCascadeFit
} from "../../lib/og.es.js";

const urlParams = new URLSearchParams(location.search);
const CASCADE_COUNT = Math.min(Math.max(Number(urlParams.get("maps")) || 6, 1), 6);
const MAP_SIZE = Number(urlParams.get("size")) || 2048;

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

const shadowMaps = [];

for (let i = 0; i < CASCADE_COUNT; i++) {
    let shadowMap = new ShadowMap({
        enabled: true,
        depthCamera: {
            enableSegmentSkirts: true,
            enableSegmentFaceCulling: false,
            width: MAP_SIZE,
            height: MAP_SIZE,
            near: 1000,
            far: 500000,
            focusDistance: 100000,
            verticalViewAngle: 45,
            isOrthographic: true,
            showFrustum: false,
            showFootprint: false
        }
    });

    globus.planet.renderer.shadows.add(shadowMap);
    shadowMaps.push(shadowMap);
}

const showFitInput = document.getElementById("showFit");
const cascadeFit = new ShadowCascadeFit({ debug: showFitInput.checked });

const wireframeInput = document.getElementById("wireframe");
const viewAlignedInput = document.getElementById("viewAligned");
const depthRangeInput = document.getElementById("depthRange");

globus.planet.renderer.depthRangeEnabled = true;

const cascadesInput = document.getElementById("cascades");
const frustumsInput = document.getElementById("frustums");
const minTexelsInput = document.getElementById("minTexels");
const biasOffsetInput = document.getElementById("biasOffset");
const statsDiv = document.getElementById("stats");

function applyParams() {
    cascadeFit.minTexelsPerPixel = Number(minTexelsInput.value) || 0.0;
    cascadeFit.debug = showFitInput.checked;
    cascadeFit.fits.forEach((fit) => {
        fit.viewAlignedLightUp = viewAlignedInput.checked;
        fit.useDepthRange = depthRangeInput.checked;
    });

    let gl = globus.planet.renderer.handler.gl;
    globus.planet.setDrawMode(wireframeInput.checked ? gl.LINE_STRIP : gl.TRIANGLE_STRIP);

    let biasOffset = Number(biasOffsetInput.value) || 0.0;

    for (let i = 0; i < CASCADE_COUNT; i++) {
        shadowMaps[i].depthCamera.showFrustum = frustumsInput.checked;
    }

    cascadeFit.fits.forEach((fit) => (fit.depthBiasOffset = biasOffset));
    globus.planet.renderer.requestRedraw?.();
}

[
    cascadesInput,
    frustumsInput,
    minTexelsInput,
    biasOffsetInput,
    showFitInput,
    wireframeInput,
    viewAlignedInput,
    depthRangeInput
].forEach((input) => input.addEventListener("change", applyParams));

let statsText = "";

function formatDepth(depth) {
    return depth >= 10000 ? `${(depth / 1000).toFixed(1)}k` : `${Math.round(depth)}`;
}

function updateShadowCameras() {
    let maps = cascadesInput.checked ? shadowMaps : shadowMaps.slice(0, 1);

    if (!cascadesInput.checked) {
        for (let i = 1; i < CASCADE_COUNT; i++) {
            shadowMaps[i].enabled = false;
            shadowMaps[i].depthCamera.enabled = false;
        }
    }

    let count = cascadeFit.fit(maps, globus.planet.camera, globus.planet.sunPos);

    if (cascadeFit.fits.length && cascadeFit.fits[0].depthBiasOffset !== Number(biasOffsetInput.value)) {
        applyParams();
    }

    let lines = [
        `cascades: ${count}`,
        `texels/px: ${cascadeFit.texelsPerPixel.toFixed(2)}  falloff: ${cascadeFit.qualityFalloff.toFixed(2)}`
    ];

    for (let i = 0; i < count; i++) {
        let stats = cascadeFit.fits[i].stats;
        lines.push(
            `#${i} depth ${formatDepth(cascadeFit.depths[i])}..${formatDepth(cascadeFit.depths[i + 1])}  texel ${stats.texelWorldSize.toFixed(2)} m  box ${Math.round(stats.orthoWidth)} m`
        );
    }

    let text = lines.join("<br>");

    if (text !== statsText) {
        statsText = text;
        statsDiv.innerHTML = text;
    }
}

globus.planet.renderer.events.on("predraw", updateShadowCameras, null, -1);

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
    shadowMaps,
    fit: cascadeFit,
    getView,
    setView
};
