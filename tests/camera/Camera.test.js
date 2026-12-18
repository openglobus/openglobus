import { Camera } from "../../src/camera/Camera";
import { Vec3 } from "../../src/math/Vec3";

function checkCameraState(camera) {
    camera.checkViewChanges();
}

function settleInitialCameraState(camera) {
    checkCameraState(camera);
    checkCameraState(camera);
}

describe("Camera viewchange", () => {
    test("does not dispatch while the camera view remains unchanged", () => {
        const camera = new Camera();
        const onViewChange = vi.fn();
        camera.events.on("viewchange", onViewChange);

        settleInitialCameraState(camera);
        onViewChange.mockClear();

        camera.update();
        camera.update();
        checkCameraState(camera);

        expect(onViewChange).not.toHaveBeenCalled();
    });

    test("dispatches when the camera position or orientation changes", () => {
        const camera = new Camera();
        const onViewChange = vi.fn();
        camera.events.on("viewchange", onViewChange);

        settleInitialCameraState(camera);
        onViewChange.mockClear();

        camera.eye.x += 1;
        camera.update();
        checkCameraState(camera);
        checkCameraState(camera);

        camera.look(Vec3.ZERO);
        camera.update();
        checkCameraState(camera);
        checkCameraState(camera);

        expect(onViewChange).toHaveBeenCalledTimes(2);
    });

    test("dispatches when projection parameters change", () => {
        const camera = new Camera({ width: 100, height: 100 });
        const onViewChange = vi.fn();
        camera.events.on("viewchange", onViewChange);

        settleInitialCameraState(camera);
        onViewChange.mockClear();

        camera.setViewAngle(60);
        checkCameraState(camera);

        camera.setViewportSize(200, 100);
        checkCameraState(camera);

        camera.setViewportSize(400, 200);
        checkCameraState(camera);

        camera.isOrthographic = true;
        checkCameraState(camera);

        camera.focusDistance = 20;
        checkCameraState(camera);

        expect(onViewChange).toHaveBeenCalledTimes(5);
    });
});

describe("Camera flight", () => {
    test("wakes the renderer up when a flight starts", () => {
        const camera = new Camera();
        const onViewChange = vi.fn();

        settleInitialCameraState(camera);
        camera.onViewChange = onViewChange;

        camera.flyCartesian(new Vec3(0, 0, 1000));

        expect(camera.isFlying()).toBe(true);
        expect(onViewChange).toHaveBeenCalled();
    });
});

describe("Camera orthographic flight", () => {
    test("keeps the focus distance on the flight target", () => {
        const camera = new Camera({ width: 100, height: 100, isOrthographic: true });

        camera.set(new Vec3(5000, 0, 0), Vec3.ZERO);
        camera.flyCartesian(new Vec3(0, 0, 1000), { look: Vec3.ZERO, duration: 1000 });
        camera.checkFly();

        expect(camera.focusDistance).toBeCloseTo(camera.eye.distance(Vec3.ZERO), 3);
    });

    test("leaves the focus distance alone in perspective mode", () => {
        const camera = new Camera({ width: 100, height: 100 });

        camera.focusDistance = 777;
        camera.set(new Vec3(5000, 0, 0), Vec3.ZERO);
        camera.flyCartesian(new Vec3(0, 0, 1000), { look: Vec3.ZERO, duration: 1000 });
        camera.checkFly();

        expect(camera.focusDistance).toBe(777);
    });
});

describe("Camera orthographic unproject", () => {
    test.each([
        ["centered", [-50, 50, -50, 50]],
        ["off-center", [20, 120, -90, 10]]
    ])("returns the projected point of a %s frustum", (name, [left, right, bottom, top]) => {
        const camera = new Camera({ width: 200, height: 200, isOrthographic: true, reverseDepth: false });
        camera.set(new Vec3(0, 0, 1000), Vec3.ZERO);
        camera.frustum.setOrthoProjection(left, right, bottom, top, 1, 5000);
        camera.update();

        const point = new Vec3(30, -20, 400);
        const pixel = camera.project3v(point);
        const unprojected = new Vec3();
        camera.unproject(pixel.x, pixel.y, 600, unprojected);
        const ray = camera.getRay(pixel.x, pixel.y);

        expect(unprojected.distance(point)).toBeLessThan(1e-3);
        expect(ray.getPoint(600).distance(point)).toBeLessThan(1e-3);
    });
});
