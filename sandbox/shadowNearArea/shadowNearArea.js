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
    Vec3,
    Ray,
    CameraFootprint,
    ShadowCameraFit
} from "../../lib/og.es.js";

let myObjects = new Vector("myObjects", {
    scaleByDistance: [1, 1, 1]
});

let areaDebug = new Vector("areaDebug", {
    scaleByDistance: [1, 100000000, 0.003],
    receiveShadows: false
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
        myObjects,
        areaDebug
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

// Cubes standing on the ground, 1 to 30 m, to look at the near shadows.
const groundCubeSizes = [1, 3, 10, 30];

for (let i = 0; i < groundCubeSizes.length; i++) {
    for (let j = 0; j < 3; j++) {
        let size = groundCubeSizes[i];
        let lonLat = new LonLat(9.0 + i * 0.002, 46.42 + j * 0.001);

        globus.planet.terrain.getHeightAsync(
            lonLat,
            (height) => addCube(`ground-cube-${i}-${j}`, lonLat.lon, lonLat.lat, height + size * 0.5, size),
            15
        );
    }
}

const AREA_POINT_COUNT = 24;

function addArea(name, color) {
    let contour = new Entity({
        name: `${name}-contour`,
        visibility: false,
        polyline: {
            path3v: [],
            thickness: 3,
            color
        }
    });
    areaDebug.add(contour);

    let markers = [];

    for (let i = 0; i < AREA_POINT_COUNT; i++) {
        let marker = new Entity({
            name: `${name}-marker-${i}`,
            visibility: false,
            independentPicking: true,
            geoObject: {
                tag: `${name}-marker`,
                object3d: Object3d.createSphere(16, 16, 3).setColor(color)
            }
        });
        areaDebug.add(marker);
        markers.push(marker);
    }

    return { contour, markers, pointCount: 0 };
}

const fullArea = addArea("full-area", "yellow");
const nearArea = addArea("near-area", "red");
const cutLines = [0, 1, 2].map((i) => addArea(`cut-${i}`, "orange"));

function setArea(area, points, visible, contour = points) {
    area.contour.setVisibility(visible);

    for (let i = 0; i < AREA_POINT_COUNT; i++) {
        area.markers[i].setVisibility(visible && i < points.length);

        if (visible && i < points.length) {
            area.markers[i].setAbsoluteCartesian3v(points[i]);
        }
    }

    if (visible) {
        area.contour.polyline.setPath3v([[...contour, contour[0]]], undefined, area.pointCount === contour.length);
        area.pointCount = contour.length;
    }
}

const shadowMap = new ShadowMap({
    enabled: true,
    depthCamera: {
        enableSegmentSkirts: true,
        enableSegmentFaceCulling: false,
        width: 2048,
        height: 2048,
        excludeLayers: [areaDebug],
        near: 1000,
        far: 500000,
        focusDistance: 100000,
        verticalViewAngle: 45,
        isOrthographic: true,
        showFrustum: false,
        showFootprint: false
    },
    color: [1.0, 1.0, 1.0, 1.0],
    priority: 0
});
globus.planet.renderer.shadows.add(shadowMap);

const depthCamera = shadowMap.depthCamera;

const footprint = new CameraFootprint({ screenMargin: 0 });
const fit = new ShadowCameraFit();

const nearInput = document.getElementById("near");
const areasInput = document.getElementById("areas");
const freezeInput = document.getElementById("freeze");
const marginInput = document.getElementById("margin");
const minTexelsInput = document.getElementById("minTexels");
const biasOffsetInput = document.getElementById("biasOffset");
const statsDiv = document.getElementById("stats");

let shownKey = "";
let statsText = "";

function fmt(value) {
    return value >= 100 ? value.toFixed(0) : value >= 1 ? value.toFixed(2) : value.toFixed(4);
}

function pointsKey(points) {
    return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`).join(";");
}

// The debug entities request a frame when they are set, so they are set only when the areas change,
// otherwise the idle mode never stops the frames.
// The part of the contour on the near side of the plane dot(p, normal) = offset, and the plane cut through it.
function clipContour(points, normal, offset) {
    let part = [];
    let cut = [];

    for (let i = 0; i < points.length; i++) {
        let a = points[i];
        let b = points[(i + 1) % points.length];
        let da = a.dot(normal) - offset;
        let db = b.dot(normal) - offset;

        if (da <= 0.0) {
            part.push(a);
        }

        if (da <= 0.0 !== db <= 0.0) {
            let p = a.add(b.sub(a).scale(da / (da - db)));
            part.push(p);
            cut.push(p);
        }
    }

    return { part, cut };
}

function showAreas(partsMode) {
    let visible = areasInput.checked && footprint.isValid;
    let stats = fit.stats;
    let key = visible
        ? pointsKey(footprint.points) + (partsMode ? `|${stats.parts}|${stats.partCuts.join(",")}` : "")
        : "";

    if (key === shownKey) {
        return;
    }

    shownKey = key;

    setArea(fullArea, footprint.points, visible);

    let taken = partsMode && stats.parts <= stats.partCuts.length;
    let near = taken ? clipContour(footprint.points, stats.partNormal, stats.partCuts[stats.parts - 1]).part : [];
    setArea(nearArea, near, visible && near.length > 2);

    for (let i = 0; i < cutLines.length; i++) {
        let cut =
            partsMode && i < stats.partCuts.length
                ? clipContour(footprint.points, stats.partNormal, stats.partCuts[i]).cut
                : [];
        setArea(cutLines[i], cut, visible && cut.length === 2);
    }
}

function getPixelSize(camera, points) {
    let distance = Math.min(camera.eye.distance(points[2]), camera.eye.distance(points[3]));
    return (distance * 2.0 * Math.tan((camera.viewAngle * Math.PI) / 360.0)) / camera.height;
}

function updateShadowCamera() {
    let camera = globus.planet.camera;
    let sunPos = globus.planet.sunPos;
    let partsMode = nearInput.checked;

    if (freezeInput.checked) {
        return;
    }

    footprint.screenMargin = Number(marginInput.value) || 0;
    fit.depthBiasOffset = Number(biasOffsetInput.value) || 0.0;

    if (!footprint.update(camera)) {
        showAreas(false);
        return;
    }

    let parts = 0;

    if (partsMode) {
        parts = fit.fitParts(depthCamera, footprint, sunPos, Number(minTexelsInput.value) || 0.0);
    } else {
        fit.fit(depthCamera, footprint, sunPos);
    }

    showAreas(partsMode && parts > 0);

    let pixel = getPixelSize(camera, footprint.points);
    let texel = fit.stats.texelWorldSize;
    let lines = [
        `parts: ${partsMode ? parts + " of " + (fit.stats.partCuts.length + 1) : "-"}`,
        `pixel at near edge: ${fmt(pixel)} m`,
        `shadow texel: ${fmt(texel)} m`,
        `texels/px: ${(pixel / texel).toFixed(2)}`
    ];
    let text = lines.join("<br>");

    if (text !== statsText) {
        statsText = text;
        statsDiv.innerHTML = text;
    }
}

[nearInput, areasInput, freezeInput, marginInput, minTexelsInput, biasOffsetInput].forEach((input) =>
    input.addEventListener("change", () => globus.planet.renderer.requestRedraw())
);

globus.planet.renderer.events.on("predraw", updateShadowCamera, null, -1);

// Paste getView() output into setView() to share a view.
function getView() {
    let camera = globus.planet.camera;
    let look = camera.eye.add(camera.getForward());
    let up = camera.getUp();

    return JSON.stringify({
        eye: [camera.eye.x, camera.eye.y, camera.eye.z],
        look: [look.x, look.y, look.z],
        up: [up.x, up.y, up.z],
        date: globus.planet.renderer.handler.defaultClock.getDate().toISOString(),
        sunLocalDateTime: globus.planet.sun.localDateTime ? globus.planet.sun.localDateTime.toISOString() : null
    });
}

function setView(view) {
    let v = typeof view === "string" ? JSON.parse(view) : view;
    let camera = globus.planet.camera;

    camera.set(new Vec3(...v.eye), new Vec3(...v.look), new Vec3(...v.up));
    camera.update();
    globus.planet.renderer.handler.defaultClock.setDate(new Date(v.date));

    if (v.sunLocalDateTime !== undefined) {
        globus.planet.sun.setLocalDateTime(v.sunLocalDateTime ? new Date(v.sunLocalDateTime) : null);
    }
    globus.planet.renderer.requestRedraw();
}

function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function grabFrame(ctx) {
    let renderer = globus.planet.renderer;
    renderer.requestRedraw();
    await nextFrame();
    await nextFrame();
    ctx.drawImage(renderer.handler.canvas, 0, 0);
    return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
}

// Compares, on a screen grid, the depth map with the terrain mesh, and the shaded frame with the depth map.
async function check(step = 25) {
    let planet = globus.planet;
    let renderer = planet.renderer;
    let gl = renderer.handler.gl;
    let camera = planet.camera;
    let canvas = renderer.handler.canvas;
    let ctx = Object.assign(document.createElement("canvas"), {
        width: canvas.width,
        height: canvas.height
    }).getContext("2d", { willReadFrequently: true });
    let scale = canvas.width / camera.width;
    let showAreas = areasInput.checked;

    areasInput.checked = false;
    shownKey = "-";

    let lit = await grabFrame(ctx);

    let dc = depthCamera.camera;
    let frustum = dc.frustums[0];
    let forward = dc.getForward();
    let right = dc.getRight();
    let up = dc.getUp();
    let toSun = forward.scaleTo(-1.0);
    let texel = new Float32Array(4);
    let hit = (x, y) => {
        let ray = camera.getRay(x, y);
        let t = planet.getRayDistanceTerrain(ray);
        return isFinite(t) ? ray.origin.add(ray.direction.scaleTo(t)) : null;
    };
    let heightAboveMesh = (point) => {
        let n = planet.ellipsoid.getSurfaceNormal3v(point);
        let t = planet.getRayDistanceTerrain(new Ray(point.add(n.scaleTo(5000.0)), n.scaleTo(-1.0)));
        return isFinite(t) ? 5000.0 - t : NaN;
    };

    let result = {
        samples: 0,
        outsideBox: 0,
        beyondFar: 0,
        occluderOnMesh: 0,
        occluderAboveMesh: 0,
        occluderOffScreen: 0,
        agreeLit: 0,
        agreeShadow: 0,
        shaderShadowMapLit: 0,
        shaderLitMapShadow: 0,
        unclear: 0,
        examples: []
    };
    let samples = [];

    gl.bindFramebuffer(gl.FRAMEBUFFER, depthCamera.framebuffer._fbo);

    for (let y = 4; y < camera.height - 3; y += step) {
        for (let x = 4; x < camera.width - 3; x += step) {
            let p = hit(x, y);
            if (!p) continue;
            result.samples++;

            let d = p.sub(dc.eye);
            let lx = d.dot(right);
            let ly = d.dot(up);
            let u = (lx - frustum.left) / (frustum.right - frustum.left);
            let v = (ly - frustum.bottom) / (frustum.top - frustum.bottom);

            if (u < 0.01 || u > 0.99 || v < 0.01 || v > 0.99) {
                result.outsideBox++;
                continue;
            }

            let depth = d.dot(forward);

            if (depth > frustum.far - 5.0) {
                result.beyondFar++;
                continue;
            }

            let px = hit(x + 2, y);
            let py = hit(x, y + 2);
            if (!px || !py) continue;

            let normal = px.sub(p).cross(py.sub(p)).normalize();
            if (normal.dot(camera.eye.sub(p)) < 0.0) normal = normal.scaleTo(-1.0);

            let tx = Math.floor(u * depthCamera.framebuffer.width);
            let ty = Math.floor(v * depthCamera.framebuffer.height);
            gl.readPixels(tx, ty, 1, 1, gl.RGBA, gl.FLOAT, texel);

            let stored = frustum.near + texel[0] * (frustum.far - frustum.near);
            let diff = depth - stored;

            if (diff > 10.0) {
                let above = heightAboveMesh(
                    dc.eye.add(right.scaleTo(lx)).add(up.scaleTo(ly)).add(forward.scaleTo(stored))
                );

                if (!isFinite(above)) {
                    result.occluderOffScreen++;
                } else if (above > 5.0) {
                    result.occluderAboveMesh++;
                    result.examples.push({ x, y, kind: "occluder above mesh", byMeters: Math.round(above) });
                } else {
                    result.occluderOnMesh++;
                }
            }

            samples.push({ x, y, diff, ndl: normal.dot(toSun) });
        }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    shadowMap.enabled = false;
    let unshadowed = await grabFrame(ctx);
    shadowMap.enabled = true;

    for (let s of samples) {
        if (s.ndl < 0.3) continue;

        let i = (Math.floor(s.y * scale) * ctx.canvas.width + Math.floor(s.x * scale)) * 4;
        let a = lit[i] + lit[i + 1] + lit[i + 2];
        let b = unshadowed[i] + unshadowed[i + 1] + unshadowed[i + 2];
        if (b < 60) continue;

        let ratio = a / b;
        let mapShadow = s.diff > 10.0;
        let mapLit = s.diff < 1.0;

        if (mapShadow && ratio < 0.8) {
            result.agreeShadow++;
        } else if (mapLit && ratio > 0.95) {
            result.agreeLit++;
        } else if (mapLit && ratio < 0.8) {
            result.shaderShadowMapLit++;
            result.examples.push({ x: s.x, y: s.y, kind: "shader shadow, map lit", ratio: +ratio.toFixed(2) });
        } else if (mapShadow && ratio > 0.95) {
            result.shaderLitMapShadow++;
            result.examples.push({ x: s.x, y: s.y, kind: "shader lit, map shadow", ratio: +ratio.toFixed(2) });
        } else {
            result.unclear++;
        }
    }

    result.examples = result.examples.slice(0, 20);
    areasInput.checked = showAreas;
    shownKey = "-";
    renderer.requestRedraw();

    return result;
}

window.shadowNearAreaSandbox = {
    globus,
    shadowMap,
    footprint,
    fit,
    getView,
    setView,
    check
};
