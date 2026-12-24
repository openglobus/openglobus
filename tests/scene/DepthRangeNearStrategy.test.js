import { AltitudeNearPlaneStrategy } from "../../src/scene/AltitudeNearPlaneStrategy";
import { DepthRangeNearStrategy } from "../../src/scene/DepthRangeNearStrategy";
import { Planet } from "../../src/scene/Planet";
import { Vec3 } from "../../src/math/Vec3";

function createScene(altitude, nearest) {
    const frustum = { near: 1, far: 1000 };
    const scene = { altitude, nearest, frustum };
    scene.depthRange = {
        eye: new Vec3(6378137, 0, 0),
        readAt: -Infinity,
        requestRead: vi.fn(() => (scene.depthRange.readAt = performance.now())),
        getRange(out) {
            out[0] = scene.nearest;
            out[1] = 1e5;
            return scene.nearest < Infinity;
        }
    };
    scene.renderer = {
        depthRange: scene.depthRange,
        handler: { idleMode: false },
        relativeCenter: new Vec3(),
        requestRedraw: vi.fn(),
        setRelativeCenter: vi.fn((c) => scene.renderer.relativeCenter.copy(c))
    };
    scene.camera = {
        eye: new Vec3(6378137, 0, 0),
        isMoving: false,
        isFlying: () => false,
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
    scene.renderer.activeCamera = scene.camera;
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
        new DepthRangeNearStrategy().applyNear(empty.camera);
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

describe("the depths are read rarely, each time the main thread waits for the GPU", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
    afterEach(() => vi.useRealTimers());

    // Frames of a second, returns the number of reads
    const drawSecond = (scene, strategy, move = () => {}) => {
        scene.depthRange.requestRead.mockClear();
        for (let i = 0; i < 50; i++) {
            move();
            strategy.applyNear(scene.camera);
            vi.advanceTimersByTime(20);
        }
        return scene.depthRange.requestRead.mock.calls.length;
    };

    test("once a second while the camera stands or is moved", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createScene(5000, 5000);
        expect(drawSecond(scene, strategy)).toBe(1);

        scene.camera.isMoving = true;
        expect(drawSecond(scene, strategy, () => (scene.camera.eye.x += 1))).toBe(1);

        scene.renderer.handler.idleMode = true;
        expect(drawSecond(scene, strategy, () => (scene.camera.eye.x += 1))).toBe(1);
    });

    test("in each frame of a flight, and of the idle mode while the camera stands", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createScene(5000, 5000);
        scene.camera.isFlying = () => true;
        expect(drawSecond(scene, strategy)).toBe(50);

        scene.camera.isFlying = () => false;
        scene.renderer.handler.idleMode = true;
        expect(drawSecond(scene, strategy)).toBe(50);
    });

    test("at once when the camera may have come up to something", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createScene(5000, 100);
        strategy.applyNear(scene.camera);
        expect(scene.frustum.near).toBeCloseTo(10, 6);
        scene.depthRange.requestRead.mockClear();

        scene.camera.isMoving = true;
        scene.camera.eye.x += 79;
        strategy.applyNear(scene.camera);
        expect(scene.depthRange.requestRead).not.toHaveBeenCalled();

        scene.camera.eye.x += 2;
        strategy.applyNear(scene.camera);
        expect(scene.depthRange.requestRead).toHaveBeenCalledTimes(1);
    });

    test("at once when the camera stops, a moved one asks for the next frame", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createScene(5000, 5000);
        strategy.applyNear(scene.camera);
        scene.renderer.requestRedraw.mockClear();
        scene.depthRange.requestRead.mockClear();

        scene.camera.isMoving = true;
        strategy.applyNear(scene.camera);
        expect(scene.depthRange.requestRead).not.toHaveBeenCalled();
        expect(scene.renderer.requestRedraw).toHaveBeenCalledTimes(1);

        scene.camera.isMoving = false;
        vi.advanceTimersByTime(20);
        strategy.applyNear(scene.camera);
        expect(scene.depthRange.requestRead).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(20);
        strategy.applyNear(scene.camera);
        expect(scene.depthRange.requestRead).toHaveBeenCalledTimes(1);
    });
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

describe("orthographic far plane", () => {
    const HORIZON = 700000;

    // Depths come three frames later. What is behind the far plane of the previous frame is not in them, as tiles are collected before
    function createOrthoScene(viewHeight, farthest) {
        const scene = createScene(5000, 100);
        const { frustum, camera, depthRange, renderer } = scene;
        let isRequested = false;
        let measured = -Infinity;
        let prevFar = 1e12;
        let read = null;

        scene.objects = [100, farthest];
        scene.fars = [];
        scene.setViewHeight = (h) => Object.assign(frustum, { top: h / 2, bottom: -h / 2, right: h, left: -h });
        scene.draw = (strategy, count = 1) => {
            for (let i = 0; i < count; i++) {
                if (read && ++read.age === 3) {
                    measured = read.farthest;
                    depthRange.readAt = read.time;
                    read = null;
                }
                strategy.applyNear(camera);
                vi.advanceTimersByTime(8);
                if (isRequested && !read) {
                    const drawn = scene.objects.filter((d) => d < Math.min(prevFar, frustum.far));
                    read = { age: 0, farthest: Math.max(...drawn), time: performance.now() };
                }
                isRequested = false;
                prevFar = frustum.far;
                scene.fars.push(frustum.far);
                vi.advanceTimersByTime(8);
            }
        };
        scene.move = (strategy, count) => {
            // The first frame of a movement is drawn before the camera is known to move
            for (let i = 0; i < count; i++) {
                camera.eye.x += 1;
                scene.draw(strategy);
                camera.isMoving = true;
            }
            scene.draw(strategy);
            camera.isMoving = false;
        };

        frustum.far = 1e12;
        scene.setViewHeight(viewHeight);
        renderer.handler.getHeight = () => 1000;
        camera.isOrthographic = true;
        camera.reverseDepthActive = false;

        depthRange.maxDistance = HORIZON;
        depthRange.requestRead = vi.fn(() => (isRequested = true));
        depthRange.getRange = (out) => {
            out[0] = 100;
            out[1] = measured;
            return measured > 0;
        };
        return scene;
    }

    // Size of a depth step in screen pixels
    const getStep = ({ frustum }) => (frustum.far / 2 ** 24 / (frustum.top - frustum.bottom)) * 1000;

    beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
    afterEach(() => vi.useRealTimers());

    test("a depth step is far below a pixel, both while the camera stands and moves", () => {
        for (const viewHeight of [4, 40, 400]) {
            const strategy = new DepthRangeNearStrategy();
            const scene = createOrthoScene(viewHeight, 500);

            scene.draw(strategy);
            expect(scene.frustum.far).toBeGreaterThan(HORIZON);
            expect(scene.frustum.near).toBe(50);

            scene.draw(strategy, 50);
            expect(getStep(scene)).toBeGreaterThan(0.05);
            expect(getStep(scene)).toBeLessThan(0.13);

            const { far } = scene.frustum;
            scene.fars.length = 0;
            scene.move(strategy, 100);
            expect(new Set(scene.fars)).toEqual(new Set([far]));
        }
    });

    test("the widest range does not flicker when the camera moves in a part of frames only", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);

        const { far } = scene.frustum;
        scene.fars.length = 0;
        for (let i = 0; i < 100; i++) {
            scene.camera.isMoving = i % 3 === 0;
            scene.draw(strategy);
        }
        expect(new Set(scene.fars)).toEqual(new Set([far]));
    });

    test("goes away with the ground while the camera moves", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);

        scene.objects = Array.from({ length: 400 }, (_, i) => 100 + i * 500);
        scene.move(strategy, 500);
        expect(scene.frustum.far).toBeGreaterThan(200000);
    });

    test("does not cut off what stands behind a gap once the camera stops", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);
        expect(scene.frustum.far).toBeLessThan(10000);

        scene.objects = [100, 50000];
        scene.move(strategy, 20);
        scene.draw(strategy, 200);
        expect(scene.frustum.far).toBeGreaterThan(50000);
        expect(scene.frustum.far).toBeLessThan(50000 * 2.6);
    });

    test("the depths are read once a second, and not at all from high up", () => {
        const space = createOrthoScene(1e7, 6e6);
        space.draw(new DepthRangeNearStrategy(), 20);
        expect(space.frustum.far).toBeGreaterThan(6378137 * 2);
        expect(space.depthRange.requestRead).not.toHaveBeenCalled();
        expect(space.renderer.requestRedraw).not.toHaveBeenCalled();

        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(40, 500);
        const { requestRead } = scene.depthRange;
        scene.draw(strategy, 50);

        requestRead.mockClear();
        scene.renderer.requestRedraw.mockClear();
        scene.draw(strategy, 250);
        expect(requestRead.mock.calls.length).toBeLessThanOrEqual(4);
        expect(scene.renderer.requestRedraw).not.toHaveBeenCalled();

        // The nearest is too close for the perspective rule, it is not for this mode
        requestRead.mockClear();
        scene.move(strategy, 250);
        expect(requestRead.mock.calls.length).toBeLessThanOrEqual(5);
    });

    test("the perspective gets its far plane back", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(40, 500);
        scene.draw(strategy, 20);
        expect(scene.frustum.far).toBeLessThan(1e6);

        scene.camera.isOrthographic = false;
        scene.camera.reverseDepthActive = true;
        scene.camera.setNearFar.mockImplementation((near, far = scene.frustum.far) =>
            Object.assign(scene.frustum, { near, far })
        );
        scene.renderer.requestRedraw.mockClear();
        scene.draw(strategy);
        expect(scene.frustum.far).toBe(1e12);
        expect(scene.renderer.requestRedraw).toHaveBeenCalled();
    });
});
