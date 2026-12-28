import { expect, test } from "vitest";
import { ShadowCameraFit } from "../../src/control/planetCascadeShadowMap/ShadowCameraFit";
import { Vec3 } from "../../src/math/Vec3";

function getAxes(vertical, sunPos) {
    let axes = null;
    const tiles = {
        update: (camera, forward, up) => {
            axes = { forward, up, right: forward.cross(up) };
            return true;
        }
    };
    const camera = { eye: new Vec3(), planet: { ellipsoid: { getSurfaceNormal3v: () => vertical } } };

    new ShadowCameraFit().updateTiles(tiles, camera, sunPos);

    return axes;
}

test("the vertical runs along the map diagonal", () => {
    for (const sunPos of [new Vec3(10, 2, 3), new Vec3(-4, 1, 8), new Vec3(3, 5, -6)]) {
        const { forward, up, right } = getAxes(new Vec3(0, 1, 0), sunPos);

        expect(up.length()).toBeCloseTo(1, 6);
        expect(up.dot(forward)).toBeCloseTo(0, 6);
        expect(Math.abs(up.y)).toBeCloseTo(Math.abs(right.y), 6);
    }
});

test("the map does not turn while the camera moves nearby", () => {
    const sunPos = new Vec3(10, 2, 3);
    const a = getAxes(new Vec3(0.6, 0.64, 0.48), sunPos);
    const b = getAxes(new Vec3(0.601, 0.6395, 0.4795).normalize(), sunPos);

    expect(b.up.distance(a.up)).toBe(0);
});

test("the sun overhead gives a valid map", () => {
    const { forward, up } = getAxes(new Vec3(0, 1, 0), new Vec3(0, 10, 0));

    expect(up.length()).toBeCloseTo(1, 6);
    expect(up.dot(forward)).toBeCloseTo(0, 6);
});

test("the texel grid stays put while the sun turns", () => {
    const fit = new ShadowCameraFit();
    const eye = new Vec3(4.2e6, 4.5e6, 1.3e6);
    const bounds = { left: -60, right: 60, bottom: -60, top: 60 };
    const snap = (angle) => {
        const right = new Vec3(Math.cos(angle), 0, Math.sin(angle));
        return fit._snapOrthographicBounds(bounds, right, Vec3.UNIT_Y, eye, 1024, 1024);
    };

    const start = snap(0);
    const texelSize = (start.right - start.left) / 1024;

    for (let i = 1; i <= 10; i++) {
        const texels = (snap(i * 1e-6).left - start.left) / texelSize;
        expect(Math.abs(texels - Math.round(texels))).toBeLessThan(0.05);
    }
});

test("the texel grid stays put while the camera moves", () => {
    const fit = new ShadowCameraFit();
    const start = new Vec3(4.2e6, 4.5e6, 1.3e6);
    const forward = new Vec3(0.4, -0.7, 0.55).normalize();
    const right = forward.cross(Vec3.UNIT_Y).normalize();
    const up = right.cross(forward).normalize();
    const direction = new Vec3(0.6, 0.3, -0.7).normalize();
    const bounds = { left: -60, right: 60, bottom: -60, top: 60 };
    let first = null;

    // About 20 map sizes of way
    for (let i = 0; i <= 2000; i++) {
        const way = direction.scaleTo(i * 1.237);
        const box = fit._snapOrthographicBounds(bounds, right, up, start.add(way), 1024, 1024);
        const texelSize = (box.right - box.left) / 1024;
        const x = (box.left + way.dot(right)) / texelSize;
        const y = (box.bottom + way.dot(up)) / texelSize;

        first = first || { x, y };

        expect(Math.abs(x - first.x - Math.round(x - first.x))).toBeLessThan(0.01);
        expect(Math.abs(y - first.y - Math.round(y - first.y))).toBeLessThan(0.01);
    }
});

test("the light camera stays in place while the view moves and still covers it", () => {
    const fit = new ShadowCameraFit();
    const forward = new Vec3(0.6, 0, -0.8);
    const up = Vec3.UNIT_Y;
    const right = forward.cross(up);
    const bounds = { minX: -4, maxX: 4, minY: -3, maxY: 5, minZ: 2, maxZ: 9 };
    const tiles = { bounds, forward, right, up, getBounds: () => true };
    const start = new Vec3(4.2e6, 4.5e6, 1.3e6);
    const eyes = new Set();

    for (let i = 0; i < 100; i++) {
        const eye = start.add(new Vec3(0.01, 0.007, -0.005).scale(i));
        const camera = { eye, planet: { ellipsoid: { getSurfaceNormal3v: (p) => p.normal() } } };
        let lightEye, box;
        const depthCamera = {
            initialized: true,
            framebuffer: { width: 1024, height: 1024 },
            camera: {
                set: (e) => (lightEye = e),
                update: () => {},
                frustum: { setOrthoProjection: (...args) => (box = args) }
            }
        };

        expect(fit.fit(depthCamera, camera, 1, 10, tiles)).toBe(true);
        eyes.add(`${lightEye.x} ${lightEye.y} ${lightEye.z}`);

        const [left, rightEdge, bottom, top, near, far] = box;

        for (const [x, y, z] of [
            [bounds.minX, bounds.minY, bounds.minZ],
            [bounds.maxX, bounds.maxY, bounds.maxZ]
        ]) {
            const corner = eye.add(right.scaleTo(x)).addA(up.scaleTo(y)).addA(forward.scaleTo(z)).subA(lightEye);

            expect(corner.dot(right)).toBeGreaterThan(left);
            expect(corner.dot(right)).toBeLessThan(rightEdge);
            expect(corner.dot(up)).toBeGreaterThan(bottom);
            expect(corner.dot(up)).toBeLessThan(top);
            expect(corner.dot(forward)).toBeGreaterThan(near);
            expect(corner.dot(forward)).toBeLessThan(far);
        }
    }

    // A step only when the view leaves a cell of the grid
    expect(eyes.size).toBeLessThan(5);
});
