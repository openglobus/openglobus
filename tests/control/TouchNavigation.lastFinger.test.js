import { TouchNavigation } from "../../src/control/TouchNavigation";
import { LonLat } from "../../src/LonLat";
import { RendererEvents } from "../../src/renderer/RendererEvents";
import { Planet } from "../../src/scene/Planet";

const PIXEL_RATIO = 2;
const WIDTH = 800;
const HEIGHT = 600;

// Two fingers on the screen, in css pixels
const FIRST = { pointerId: 1, clientX: 150, clientY: 150 };
const SECOND = { pointerId: 2, clientX: 250, clientY: 150 };

function createGlobe() {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    const planet = new Planet();
    planet._normalMapCreator = { lock() {}, free() {} };
    planet.getCartesianFromPixelTerrain = (px) => planet.getCartesianFromPixelEllipsoid(px);

    const camera = planet.camera;
    camera.setViewportSize(WIDTH, HEIGHT);
    camera.setLonLat(new LonLat(10, 10, 1000000));
    camera.update();

    const renderer = {
        activeCamera: camera,
        controls: {},
        controlsBag: {},
        handler: { canvas, pixelRatio: PIXEL_RATIO },
        isInitialized: () => true,
        getPickingObjectArr: () => null,
        readPickingColor() {},
        requestRedraw() {}
    };
    planet.renderer = renderer;
    renderer.events = new RendererEvents(renderer);
    renderer.events.initialize();

    const control = new TouchNavigation();
    control.planet = planet;
    control.addTo(renderer);

    return {
        camera,
        events: renderer.events,
        // jsdom has no PointerEvent
        send: (type, { pointerId, ...position }) =>
            canvas.dispatchEvent(Object.assign(new MouseEvent(type, position), { pointerId, pointerType: "touch" })),
        drawFrame: () => {
            renderer.events.handleEvents();
            renderer.events.touchState.moving = false;
        }
    };
}

function touchWithTwoFingers() {
    const globe = createGlobe();
    globe.send("pointerdown", FIRST);
    globe.send("pointerdown", SECOND);
    globe.drawFrame();
    return globe;
}

test.each([
    ["first", FIRST, SECOND],
    ["second", SECOND, FIRST]
])("lifting the %s finger does not move the globe", (_name, lifted, left) => {
    const { camera, send, drawFrame } = touchWithTwoFingers();
    const eye = camera.eye.clone();

    send("pointerup", lifted);
    drawFrame();
    send("pointermove", left);
    drawFrame();

    expect(camera.eye.distance(eye)).toBeLessThan(1);
});

test("a move and a lift in the same frame do not move the globe", () => {
    const { camera, send, drawFrame } = touchWithTwoFingers();
    const eye = camera.eye.clone();

    send("pointermove", SECOND);
    send("pointerup", FIRST);
    drawFrame();

    expect(camera.eye.distance(eye)).toBeLessThan(1);
});

test("the finger left on the screen keeps dragging the globe", () => {
    const { camera, send, drawFrame } = touchWithTwoFingers();
    const eye = camera.eye.clone();

    send("pointerup", FIRST);
    drawFrame();
    send("pointermove", { ...SECOND, clientX: SECOND.clientX + 20 });
    drawFrame();

    expect(camera.eye.distance(eye)).toBeGreaterThan(1000);
});

test("touchend has the position of the finger left on the screen", () => {
    const { events, send, drawFrame } = touchWithTwoFingers();
    const onTouchEnd = vi.fn((e) => [e.x, e.y]);
    events.on("touchend", onTouchEnd);

    send("pointerup", FIRST);
    drawFrame();

    expect(onTouchEnd).toHaveReturnedWith([SECOND.clientX * PIXEL_RATIO, SECOND.clientY * PIXEL_RATIO]);
});
