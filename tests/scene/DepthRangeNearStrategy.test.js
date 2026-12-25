import { AltitudeNearPlaneStrategy } from "../../src/scene/AltitudeNearPlaneStrategy";
import { DepthRangeNearStrategy } from "../../src/scene/DepthRangeNearStrategy";
import { Planet } from "../../src/scene/Planet";
import { Vec3 } from "../../src/math/Vec3";

function createScene(altitude, nearest) {
    const frustum = { near: 1, far: 1000 };
    const scene = { altitude, nearest, frustum };
    scene.depthRange = {
        maxDistance: 50000,
        eye: new Vec3(6378137, 0, 0),
        forward: new Vec3(0, 1, 0),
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
        setRelativeCenter: vi.fn((c = scene.camera.eye) => scene.renderer.relativeCenter.copy(c))
    };
    scene.camera = {
        eye: new Vec3(6378137, 0, 0),
        eyeNorm: new Vec3(1, 0, 0),
        slope: 1,
        getUp: () => new Vec3(0, 0, 1),
        getForward: () => new Vec3(0, 1, 0),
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

test("the altitude strategy follows its rules in both projections", () => {
    const strategy = new AltitudeNearPlaneStrategy();

    for (const isOrthographic of [false, true]) {
        for (const [altitude, near] of [
            [50, 0.1],
            [500, 1],
            [5000, 50]
        ]) {
            const scene = createScene(altitude, 0.1);
            scene.camera.isOrthographic = isOrthographic;
            strategy.applyNear(scene.camera);
            expect(scene.frustum.near).toBe(near);

            const { far } = scene.frustum;
            strategy.applyDepthFar(scene.camera);
            expect(scene.frustum.far).toBe(far);
        }
    }
});

test("the altitude does not matter above the ground, the plane is the closest one while nothing is seen", () => {
    for (const altitude of [50, 5000, 1e7]) {
        const scene = createScene(altitude, 1000);
        new DepthRangeNearStrategy().applyNear(scene.camera);
        expect(scene.frustum.near).toBe(10);

        const empty = createScene(altitude, Infinity);
        empty.frustum.near = 3500;
        new DepthRangeNearStrategy().applyNear(empty.camera);
        expect(empty.frustum.near).toBe(0.01);
        expect(empty.depthRange.requestRead).toHaveBeenCalledTimes(1);
    }
});

test("the plane is close near the ground, even when the ground is out of the view", () => {
    for (const [altitude, near] of [
        [11, 10],
        [9, 0.1],
        [2, 0.1],
        [1, 0.01],
        [-1, 0.01]
    ]) {
        const scene = createScene(altitude, 1000);
        new DepthRangeNearStrategy().applyNear(scene.camera);
        expect(scene.frustum.near).toBeCloseTo(near, 6);
    }
});

test("the plane follows the nearest geometry by steps of ten times", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 2e7);

    for (const [nearest, near] of [
        [2e7, 3500],
        [30000, 1000],
        [2500, 100],
        [250, 10],
        [39, 1],
        [3.9, 0.1],
        [0.3, 0.01],
        [0, 0.01],
        [500, 10],
        [2e7, 3500]
    ]) {
        scene.nearest = nearest;
        strategy.applyNear(scene.camera);
        expect(scene.frustum.near).toBeCloseTo(near, 6);
    }
});

test("the plane stays still while the nearest depth wavers around a step", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 190);
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBe(1);
    scene.camera.setNearFar.mockClear();

    for (const nearest of [210, 190, 300, 180, 390, 45]) {
        scene.nearest = nearest;
        strategy.applyNear(scene.camera);
    }
    expect(scene.camera.setNearFar).not.toHaveBeenCalled();

    scene.nearest = 430;
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBeCloseTo(10, 6);
});

test("the plane comes closer at once by the way of the camera, before new depths come", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(5000, 2e7);
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBe(3500);

    scene.camera.isMoving = true;
    scene.camera.eye.x -= 1.89e7;
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBeCloseTo(1000, 6);

    // The nearest depth from so far is not exact, it may be here already
    scene.camera.eye.x -= 1.1e6 - 5000;
    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBe(0.01);
});

test("the plane is not so close that the horizon falls out of the depth buffer", () => {
    for (const maxDistance of [1e5, 1e6, 1.43e7, 2.6e7]) {
        const scene = createScene(5000, Infinity);
        scene.depthRange.maxDistance = maxDistance;
        new DepthRangeNearStrategy().applyNear(scene.camera);
        expect((scene.frustum.near / maxDistance) * 2 ** 24).toBeGreaterThan(1.99);
    }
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

    const createReadScene = (nearest) => {
        const scene = createScene(5000, nearest);
        scene.depthRange.requestRead = vi.fn(() => {
            scene.depthRange.readAt = performance.now();
            scene.depthRange.eye.copy(scene.camera.eye);
            scene.depthRange.forward.copy(scene.camera.getForward());
        });
        return scene;
    };

    test("once a second while the camera stands, in each frame of the idle mode", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createReadScene(5000);
        expect(drawSecond(scene, strategy)).toBe(1);

        scene.renderer.handler.idleMode = true;
        expect(drawSecond(scene, strategy)).toBe(50);
    });

    test("once in a hundred meters of a movement, or in a half of the way to the nearest", () => {
        for (const [nearest, step, reads] of [
            [60, 1, 0],
            [60, 10, 4],
            [5000, 10, 0],
            [5000, 200, 3]
        ]) {
            const strategy = new DepthRangeNearStrategy();
            const scene = createReadScene(nearest);
            drawSecond(scene, strategy);

            scene.camera.isMoving = true;
            expect(drawSecond(scene, strategy, () => (scene.camera.eye.x += step))).toBe(reads);
        }
    });

    test("when the camera turns, something close may come into the view", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createReadScene(5000);
        drawSecond(scene, strategy);

        let angle = 0;
        scene.camera.getForward = () => new Vec3(Math.sin(angle), Math.cos(angle), 0);
        scene.camera.isMoving = true;
        expect(drawSecond(scene, strategy, () => (angle = 0.2))).toBe(0);
        expect(drawSecond(scene, strategy, () => (angle += Math.PI / 100))).toBeGreaterThan(4);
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

test("the depths of an orthographic frame are not taken in the perspective", () => {
    const strategy = new DepthRangeNearStrategy();
    const scene = createScene(500, -90);
    scene.depthRange.isOrthographic = true;
    scene.frustum.near = -50;
    scene.camera.focusDistance = 500;

    strategy.applyNear(scene.camera);
    expect(scene.frustum.near).toBe(10);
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

    // Depths come three frames later. What is behind the far plane the previous frame ended with is not in them, as tiles are collected before.
    // scene.far is the far plane of the image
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
                prevFar = frustum.far;
                strategy.applyNear(camera);
                scene.far = frustum.far;
                strategy.applyDepthFar(camera);
                vi.advanceTimersByTime(8);
                if (isRequested && !read) {
                    const drawn = scene.objects.filter((d) => d < Math.min(prevFar, frustum.far));
                    read = { age: 0, farthest: Math.max(...drawn), time: performance.now() };
                }
                isRequested = false;
                scene.fars.push(scene.far);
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
        camera.update = () => {};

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
    const getStep = ({ frustum, far }) => (far / 2 ** 24 / (frustum.top - frustum.bottom)) * 1000;

    beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
    afterEach(() => vi.useRealTimers());

    test("a depth step is far below a pixel, both while the camera stands and moves", () => {
        for (const viewHeight of [4, 40, 400]) {
            const strategy = new DepthRangeNearStrategy();
            const scene = createOrthoScene(viewHeight, 500);

            scene.draw(strategy);
            expect(scene.far).toBeGreaterThan(HORIZON);
            expect(scene.frustum.near).toBe(0.01);

            scene.draw(strategy, 50);
            expect(getStep(scene)).toBeGreaterThan(0.05);
            expect(getStep(scene)).toBeLessThan(0.13);

            const { far } = scene;
            scene.fars.length = 0;
            scene.move(strategy, 100);
            expect(new Set(scene.fars)).toEqual(new Set([far]));
        }
    });

    test("the near plane goes behind the camera when the bottom of the view begins under the ground", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(400, 5000);
        const tilt = (degrees, altitude) => {
            const a = (degrees * Math.PI) / 180;
            scene.altitude = altitude;
            scene.camera.slope = Math.sin(a);
            scene.camera.getUp = () => new Vec3(Math.cos(a), 0, Math.sin(a));
            scene.draw(strategy);
            return scene.frustum.near;
        };

        expect(tilt(90, 5)).toBe(0.01);
        expect(tilt(30, 300)).toBe(0.01);

        for (const [degrees, altitude] of [
            [30, 100],
            [10, 60],
            [10, -50]
        ]) {
            // Height of the lowest ray where it begins
            const a = (degrees * Math.PI) / 180;
            const start = altitude - 200 * Math.cos(a) - tilt(degrees, altitude) * Math.sin(a);
            expect(start).toBeGreaterThan(0);
            expect(start).toBeLessThan(100);
        }

        expect(tilt(0, 50)).toBeCloseTo(0);
        expect(tilt(-20, 50)).toBeCloseTo(0);
    });

    test("the widest range does not flicker when the camera moves in a part of frames only", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);

        const { far } = scene;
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
        expect(scene.far).toBeGreaterThan(200000);
    });

    test("does not cut off what stands behind a gap once the camera stops", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);
        expect(scene.far).toBeLessThan(10000);

        scene.objects = [100, 50000];
        scene.move(strategy, 20);
        scene.draw(strategy, 200);
        expect(scene.far).toBeGreaterThan(50000);
        expect(scene.far).toBeLessThan(50000 * 2.6);
    });

    test("the depths are drawn up to the horizon, the image does not change its far plane for them", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);

        const { far } = scene;
        expect(far).toBeLessThan(10000);
        expect(scene.frustum.far).toBeGreaterThan(HORIZON);

        scene.fars.length = 0;
        scene.move(strategy, 20);
        scene.draw(strategy, 200);
        expect(new Set(scene.fars)).toEqual(new Set([far]));
    });

    test("finds what stands behind a gap while the camera moves", () => {
        const strategy = new DepthRangeNearStrategy();
        const scene = createOrthoScene(4, 500);
        scene.draw(strategy, 50);

        scene.objects = [100, 50000];
        scene.move(strategy, 100);
        expect(scene.far).toBeGreaterThan(50000);
    });

    test("the depths are read once a second, and not at all from high up", () => {
        const space = createOrthoScene(1e7, 6e6);
        space.draw(new DepthRangeNearStrategy(), 20);
        expect(space.far).toBeGreaterThan(6378137 * 2);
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
