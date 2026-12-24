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
