import { Navigation } from "../../src/control/Navigation";
import { LonLat } from "../../src/LonLat";
import { Planet } from "../../src/scene/Planet";
import { RADIANS } from "../../src/math";

const WIDTH = 800;
const HEIGHT = 600;

function createNavigation(altitude, pitch) {
    const planet = new Planet();
    const camera = planet.camera;
    camera.setViewportSize(WIDTH, HEIGHT);
    camera.setLonLat(new LonLat(10, 10, altitude));
    camera.setPitchYawRoll(pitch * RADIANS, 0, 0);
    camera.update();
    camera.checkTerrainCollision();

    const navigation = new Navigation();
    navigation.planet = planet;
    navigation.renderer = { handler: { deltaTime: 3 }, requestRedraw() {} };

    return { navigation, camera };
}

// Turns the wheel over a point on the screen and draws some frames
function turnWheel(navigation, camera, y, distance, wheelDelta) {
    const { origin, direction } = camera.getRay(WIDTH / 2, y);
    const target = origin.add(direction.scaleTo(distance));

    navigation._getTargetPoint = () => target.clone();
    navigation._wheelDirection = Math.sign(wheelDelta);
    navigation._onMouseWheel({ x: WIDTH / 2, y, wheelDelta, direction: direction.clone(), isTouchPad: false });

    for (let i = 0; i < 5; i++) {
        navigation.onPreDraw();
        camera.checkTerrainCollision();
    }
}

test.each([
    ["higher than the camera, looking down", -5, 60, 2000],
    ["higher than the camera, looking up", 5, 200, 3000],
    ["lower than the camera", -5, 500, 1000],
    ["under the camera", -80, 300, 900]
])("the wheel zooms the orthographic view in and out: the target is %s", (_name, pitch, y, distance) => {
    for (const wheelDelta of [1, -1]) {
        const { navigation, camera } = createNavigation(1000, pitch);
        camera.isOrthographic = true;
        camera.focusDistance = 1000;
        camera.update();

        turnWheel(navigation, camera, y, distance, wheelDelta);

        if (wheelDelta > 0) {
            expect(camera.focusDistance).toBeLessThan(995);
        } else {
            expect(camera.focusDistance).toBeGreaterThan(1005);
        }
    }
});

test.each([
    [5, 500, 2000],
    [20, 580, 1500],
    [-5, 60, 2000]
])("the wheel zooms the perspective view with pitch %s in and out", (pitch, y, distance) => {
    for (const wheelDelta of [1, -1]) {
        const { navigation, camera } = createNavigation(1000, pitch);
        const { origin, direction } = camera.getRay(WIDTH / 2, y);
        const target = origin.add(direction.scaleTo(distance));

        turnWheel(navigation, camera, y, distance, wheelDelta);

        if (wheelDelta > 0) {
            expect(camera.eye.distance(target)).toBeLessThan(0.95 * distance);
        } else {
            expect(camera.eye.distance(target)).toBeGreaterThan(1.05 * distance);
        }
    }
});

test("the wheel moves the camera away from a far target near the horizon without jumps", () => {
    const { navigation, camera } = createNavigation(200000, -4);
    const { origin, direction } = camera.getRay(WIDTH / 2, 460);
    const target = navigation.planet.ellipsoid.hitRay(origin, direction);

    navigation._getTargetPoint = () => target.clone();
    navigation._wheelDirection = -1;
    navigation._onMouseWheel({ x: WIDTH / 2, y: 460, wheelDelta: -1, direction, isTouchPad: false });

    const altitudes = [camera.getAltitude()];
    for (let i = 0; i < 25; i++) {
        navigation.onPreDraw();
        camera.checkTerrainCollision();
        altitudes.push(camera.getAltitude());
    }

    expect(altitudes[25]).toBeGreaterThan(290000);
    expect(altitudes).toEqual([...altitudes].sort((a, b) => a - b));
});

test("the right button turns the camera around itself when there is no ground under the cursor", () => {
    const { navigation, camera } = createNavigation(1000, 30);
    navigation._targetZoomPoint = camera.eye.clone();
    navigation._getTargetPoint = () => null;

    navigation._onRDown({ pos: null });

    expect(navigation._targetZoomPoint).toBe(null);
    expect(navigation._targetRotationPoint.distance(camera.eye)).toBe(0);

    const eye = camera.eye.clone();
    navigation.force_v = 100;
    navigation.onPreDraw();
    camera.update();

    expect(camera.getPitch() / RADIANS).not.toBeCloseTo(30, 1);
    expect(camera.eye.distance(eye)).toBeLessThan(1e-6);
});

test.each([
    ["over the relief", [1500, 400, 2600, 90, 1900]],
    ["under the ground", [-50, -300, -700, -1200, -2500]]
])("the orthographic scale does not depend on the altitude of the camera %s", (_name, altitudes) => {
    for (const wheelDelta of [1, -1]) {
        const { navigation, camera } = createNavigation(1000, -30);
        camera.isOrthographic = true;
        camera.focusDistance = 1000;
        camera.update();

        const { origin, direction } = camera.getRay(600, 400);
        const target = origin.add(direction.scaleTo(1500));
        const ratio = camera.focusDistance / target.sub(camera.eye).dot(camera.getForward());

        let frame = 0;
        camera.getAltitude = () => altitudes[frame++ % altitudes.length];
        navigation._getTargetPoint = () => target.clone();
        navigation._wheelDirection = wheelDelta;

        const scales = [camera.focusDistance];
        for (let i = 0; i < 40; i++) {
            if (i % 10 === 0) {
                navigation._onMouseWheel({ x: 600, y: 400, wheelDelta, direction: direction.clone() });
            }
            navigation.onPreDraw();
            camera.update();
            scales.push(camera.focusDistance);
        }

        expect(scales).toEqual([...scales].sort((a, b) => wheelDelta * (b - a)));
        expect(scales[40] / scales[0]).not.toBeCloseTo(1, 1);

        // The target stays under the cursor, and at the same scale after the switch to the perspective
        const point = camera.project3v(target);
        expect(point.x).toBeCloseTo(600, 1);
        expect(point.y).toBeCloseTo(400, 1);
        expect(camera.focusDistance / target.sub(camera.eye).dot(camera.getForward())).toBeCloseTo(ratio, 2);
    }
});

test("a rotation in the orthographic mode keeps the distance to the point it goes around", () => {
    const { navigation, camera } = createNavigation(1000, -30);
    camera.isOrthographic = true;
    camera.focusDistance = 300;
    camera.update();

    const { origin, direction } = camera.getRay(WIDTH / 2, HEIGHT / 2);
    const target = origin.add(direction.scaleTo(1500));
    navigation._getTargetPoint = () => target.clone();
    navigation._onRDown({ pos: null });

    for (let i = 0; i < 20; i++) {
        navigation.force_v = -20;
        navigation.onPreDraw();
        camera.update();
    }

    expect(camera.getPitch() / RADIANS).not.toBeCloseTo(-30, 0);
    expect(camera.eye.distance(target)).toBeCloseTo(1500, 3);
    expect(camera.focusDistance).toBe(300);
});

// Turns the wheel many times, the target is taken anew each time as the pointer picks it
function turnWheelLong(navigation, camera, x, y, wheelDelta, count) {
    const scales = [camera.focusDistance];
    let turn = 0;
    let lowest = Infinity;

    navigation._wheelDirection = wheelDelta;
    navigation._getTargetPoint = () => {
        const { origin, direction } = camera.getRay(x, y);
        return navigation.planet.ellipsoid.hitRay(origin.sub(direction.scaleTo(5e7)), direction);
    };

    for (let i = 0; i < count; i++) {
        navigation._onMouseWheel({ x, y, wheelDelta, direction: camera.getForward().clone() });
        for (let j = 0; j < 20; j++) {
            const forward = camera.getForward().clone();
            navigation.onPreDraw();
            camera.update();
            turn = Math.max(turn, Math.acos(Math.min(1, forward.dot(camera.getForward()))) / RADIANS);
            lowest = Math.min(lowest, camera.getHeight());
            scales.push(camera.focusDistance);
        }
    }

    return { scales, turn, lowest };
}

test.each([
    [-20, 20, 20],
    [-30, 400, 300],
    [-45, 400, 300],
    [-60, 600, 400],
    [-90, 780, 580]
])("the wheel moves away from the ground up to the whole globe: pitch %s, cursor %s %s", (pitch, x, y) => {
    const { navigation, camera } = createNavigation(1000, pitch);
    camera.setTerrainCollisionActivity(false);
    camera.isOrthographic = true;
    camera.focusDistance = 1000;
    camera.update();

    const { scales, turn, lowest } = turnWheelLong(navigation, camera, x, y, -1, 60);

    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    expect(scales.at(-1)).toBeGreaterThan(5e6);
    expect(scales.at(-1)).toBeLessThan(1e8);
    expect(turn).toBeLessThan(2.001);
    expect(lowest).toBeGreaterThan(0);

    const point = camera.project3v(navigation._targetZoomPoint);
    expect(point.x).toBeCloseTo(x, 1);
    expect(point.y).toBeCloseTo(y, 1);

    // The limit lets the view go back
    expect(turnWheelLong(navigation, camera, x, y, 1, 5).scales.at(-1)).toBeLessThan(scales.at(-1) * 0.5);
});

test("the wheel puts the camera at the distance of the orthographic scale when it is much closer", () => {
    const { navigation, camera } = createNavigation(850, -90);
    camera.isOrthographic = true;
    camera.focusDistance = 4500;
    camera.update();

    const { origin, direction } = camera.getRay(WIDTH / 2, HEIGHT / 2);
    const target = origin.add(direction.scaleTo(850));
    navigation._getTargetPoint = () => target.clone();
    navigation._onMouseWheel({ x: WIDTH / 2, y: HEIGHT / 2, wheelDelta: 1, direction, isTouchPad: false });

    expect(camera.eye.distance(target)).toBeCloseTo(4500, 3);
    expect(camera.focusDistance).toBe(4500);
});

test("the wheel moves away up to the whole globe after a high roof was near", () => {
    const { navigation, camera } = createNavigation(300, -90);
    camera.setTerrainCollisionActivity(false);
    camera.isOrthographic = true;
    camera.focusDistance = 1;
    camera.update();

    const { scales } = turnWheelLong(navigation, camera, 420, 300, -1, 120);

    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    expect(scales.at(-1)).toBeGreaterThan(1.5e7);
    expect(scales.at(-1)).toBeLessThan(3e7);

    const point = camera.project3v(navigation._targetZoomPoint);
    expect(point.x).toBeCloseTo(420, 1);
    expect(point.y).toBeCloseTo(300, 1);
});

test("the left button drags the ground which is behind the camera in the orthographic mode", () => {
    const { navigation, camera } = createNavigation(1000, -30);
    camera.setTerrainCollisionActivity(false);
    camera.isOrthographic = true;
    camera.focusDistance = 5000;
    camera.update();

    const y = HEIGHT - 5;
    const { origin, direction } = camera.getRay(WIDTH / 2, y);
    const point = navigation.planet.ellipsoid.hitRay(origin.sub(direction.scaleTo(1e6)), direction);
    expect(point.sub(camera.eye).dot(direction)).toBeLessThan(0);

    navigation._grabbedPoint = point;
    navigation._grabbedSphere.radius = point.length();
    navigation._onLHold({ x: WIDTH / 2 + 30, y, pos: navigation._currScreenPos });

    const pixel = (camera.frustum.right - camera.frustum.left) / WIDTH;
    expect(navigation.force.length() / navigation.dragInertia).toBeCloseTo(30 * pixel, -1);
});
