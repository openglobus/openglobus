import { AltitudeNearPlaneStrategy } from "../../src/scene/AltitudeNearPlaneStrategy";
import { DepthRangeNearStrategy } from "../../src/scene/DepthRangeNearStrategy";
import { Planet } from "../../src/scene/Planet";
import { Vec3 } from "../../src/math/Vec3";

function createScene(altitude, nearest) {
    const frustum = { near: 1, far: 1000 };
    const scene = { altitude, nearest, frustum };
    scene.depthRange = {
        requestRead: vi.fn(),
        getRange(out) {
            out[0] = scene.nearest;
            out[1] = 1e5;
            return scene.nearest < Infinity;
        }
    };
    scene.renderer = {
        depthRange: scene.depthRange,
        relativeCenter: new Vec3(),
        setRelativeCenter: vi.fn((c) => scene.renderer.relativeCenter.copy(c))
    };
    scene.camera = {
        eye: new Vec3(6378137, 0, 0),
        frustums: [frustum],
        isOrthographic: false,
        reverseDepthActive: true,
        getAltitude: () => scene.altitude,
        setNearFar: vi.fn((near, far) => {
            frustum.near = near;
            frustum.far = far;
        }),
        planet: { renderer: scene.renderer, ellipsoid: { getEquatorialSize: () => 6378137 } }
    };
    return scene;
}

test("is used by default, disableDepthRangeNear leaves the altitude alone", () => {
    expect(new Planet().nearPlaneStrategy).toBeInstanceOf(DepthRangeNearStrategy);

    const strategy = new Planet({ disableDepthRangeNear: true }).nearPlaneStrategy;
    const scene = createScene(5000, 0.1);
    expect(strategy).toBeInstanceOf(AltitudeNearPlaneStrategy);
    expect(strategy).not.toBeInstanceOf(DepthRangeNearStrategy);

    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBe(50);
    expect(scene.depthRange.requestRead).not.toHaveBeenCalled();
});

test("the altitude decides while nothing is near or the depths cannot be used", () => {
    const strategy = new DepthRangeNearStrategy();

    for (const [altitude, near] of [
        [50, 0.1],
        [500, 1],
        [5000, 50]
    ]) {
        const far = createScene(altitude, altitude);
        strategy.applyNear(far.camera);
        expect(far.frustum.near).toBe(near);

        const empty = createScene(altitude, Infinity);
        strategy.applyNear(empty.camera);
        expect(empty.frustum.near).toBe(near);
        expect(empty.depthRange.requestRead).toHaveBeenCalledTimes(1);

        const ortho = createScene(altitude, 0.1);
        ortho.camera.reverseDepthActive = false;
        strategy.applyNear(ortho.camera);
        expect(ortho.frustum.near).toBe(near);
    }
});

test("the plane follows the nearest geometry by steps of ten times", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 1000);

    for (const [nearest, near] of [
        [1000, 50],
        [190, 10],
        [39, 1],
        [3.9, 0.1],
        [0.3, 0.1],
        [0, 0.1],
        [500, 10],
        [1000, 50]
    ]) {
        scene.nearest = nearest;
        strategy.applyNear(scene.camera);
        expect(scene.frustum.near).toBeCloseTo(near, 6);
    }
});

test("the plane stays still while the nearest depth wavers around a step", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 39);
    strategy.applyNear(scene.camera);
    scene.camera.setNearFar.mockClear();

    for (const nearest of [41, 39, 60, 38, 79, 5]) {
        scene.nearest = nearest;
        strategy.applyNear(scene.camera);
    }
    expect(scene.camera.setNearFar).not.toHaveBeenCalled();

    scene.nearest = 81;
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBeCloseTo(10, 6);
});

test("the relative center moves to the camera near geometry, once in ten kilometers", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 30);
    const { camera, renderer } = scene;

    strategy.applyNear(camera);
    expect(renderer.setRelativeCenter).not.toHaveBeenCalled();

    scene.nearest = 19;
    strategy.applyNear(camera);
    strategy.applyNear(camera);
    expect(renderer.setRelativeCenter).toHaveBeenCalledTimes(1);
    expect(renderer.relativeCenter.toArray()).toEqual([6378137, 0, 0]);

    camera.eye.y = 9000;
    strategy.applyNear(camera);
    expect(renderer.setRelativeCenter).toHaveBeenCalledTimes(1);

    camera.eye.y = 11000;
    strategy.applyNear(camera);
    expect(renderer.setRelativeCenter).toHaveBeenCalledTimes(2);
});
