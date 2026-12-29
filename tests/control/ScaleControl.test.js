import { ScaleControl } from "../../src/control/ScaleControl";
import { Camera } from "../../src/camera/Camera";
import { Vec3 } from "../../src/math/Vec3";
import { createEvents } from "../../src/Events";

/** Renderer and planet with flat ground, seen from the altitude straight down, as far as ScaleControl reaches them. */
function createGlobe({ altitude = 150, pixelRatio = 1 } = {}) {
    const container = document.createElement("div");
    const canvas = { width: 1280 * pixelRatio, height: 800 * pixelRatio };
    const camera = new Camera({
        width: canvas.width,
        height: canvas.height,
        viewAngle: 47,
        eye: new Vec3(0, altitude, 0),
        look: new Vec3(0, 0, 0),
        up: new Vec3(0, 0, -1)
    });
    camera.update();
    const ground = { height: 0 };
    const renderer = {
        controls: {},
        isInitialized: () => true,
        bottomRightContainer: () => container,
        handler: { pixelRatio, getCenter: () => ({ x: canvas.width / 2, y: canvas.height / 2 }) },
        events: Object.assign(createEvents(["mousemove"]), { mouseState: {} })
    };
    const planet = {
        renderer,
        camera,
        quadTreeStrategy: { events: createEvents(["terraincompleted"]) },
        getRayDistanceTerrain: (ray) => (ground.height - ray.origin.y) / ray.direction.y
    };
    return { container, renderer, planet, ground };
}

function addControl(globe, options) {
    const control = new ScaleControl(options);
    control.planet = globe.planet;
    control.addTo(globe.renderer);
    return control;
}

/** Meters written on the label. */
function getLabelMeters(control) {
    const [value, unit] = control._scaleLabelEl.innerText.split(" ");
    return value * { km: 1000, m: 1, cm: 0.01, mm: 0.001 }[unit];
}

/** Meters of the flat ground that the bar covers at the center of the screen. */
function getBarMeters(control, { planet, renderer, ground }) {
    const { x, y } = renderer.handler.getCenter();
    const hit = (px) => {
        const ray = planet.camera.getRay(px, y);
        return ray.origin.add(ray.direction.scaleTo((ground.height - ray.origin.y) / ray.direction.y));
    };
    return hit(x).distance(hit(x + parseFloat(control.el.style.width) * renderer.handler.pixelRatio));
}

test.each([
    [59, 1],
    [59, 1.25],
    [149, 1],
    [149, 1.25],
    [5000, 2]
])("the bar is as long as its label says, altitude: %s, pixel ratio: %s", (altitude, pixelRatio) => {
    const globe = createGlobe({ altitude, pixelRatio });
    const control = addControl(globe);

    globe.planet.camera.events.dispatch(globe.planet.camera.events.moveend);

    const meters = getLabelMeters(control);
    expect(getBarMeters(control, globe) / meters).toBeCloseTo(1, 2);
});

test("the bar follows the mouse position when it is not centered", () => {
    const globe = createGlobe();
    const control = addControl(globe, { isCenter: false });

    globe.renderer.events.dispatch(globe.renderer.events.mousemove, { pos: { x: 200, y: 100 } });

    expect(getBarMeters(control, globe) / getLabelMeters(control)).toBeCloseTo(1, 2);
});

test("the bar is updated when more detailed terrain is loaded", () => {
    const globe = createGlobe();
    const control = addControl(globe);
    globe.planet.camera.events.dispatch(globe.planet.camera.events.moveend);

    globe.ground.height = 100;
    globe.planet.quadTreeStrategy.events.dispatch(globe.planet.quadTreeStrategy.events.terraincompleted);

    expect(getBarMeters(control, globe) / getLabelMeters(control)).toBeCloseTo(1, 2);
});

test.each([true, false])("remove detaches the listeners and the element, isCenter: %s", (isCenter) => {
    const globe = createGlobe();
    const control = addControl(globe, { isCenter });
    expect(globe.container.children.length).toBe(1);

    control.remove();

    expect(globe.planet.camera.events.moveend.handlers.length).toBe(0);
    expect(globe.planet.quadTreeStrategy.events.terraincompleted.handlers.length).toBe(0);
    expect(globe.renderer.events.mousemove.handlers.length).toBe(0);
    expect(globe.container.children.length).toBe(0);
});
