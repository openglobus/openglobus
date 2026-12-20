import { Handler } from "../../src/webgl/Handler";

function createHandler(params) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    // jsdom keeps the client size at zero, and a zero sized canvas makes drawFrame stop the loop
    Object.defineProperty(canvas, "clientWidth", { value: 256 });
    Object.defineProperty(canvas, "clientHeight", { value: 256 });
    // autoActivate is off, so no gl context is required to run drawFrame
    return new Handler(canvas, { autoActivate: false, ...params });
}

// Stands for a single animation frame tick, i.e. for the _throttledDrawFrame call
// that _animationFrameCallback makes. The loop itself needs a gl context to start.
function tick(handler) {
    handler._throttledDrawFrame();
}

describe("Handler frame delay", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    test("throttles the frames down to the frame delay", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 30;

        tick(handler);
        expect(frameCallback).toHaveBeenCalledTimes(1);

        // Five more animation frame ticks within the window draw nothing
        for (let i = 0; i < 5; i++) {
            vi.advanceTimersByTime(5);
            tick(handler);
        }
        expect(frameCallback).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(5);
        expect(frameCallback).toHaveBeenCalledTimes(2);
    });

    test("draws every tick when the frame delay is zero", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 0;

        tick(handler);
        tick(handler);
        tick(handler);

        expect(frameCallback).toHaveBeenCalledTimes(3);
        expect(vi.getTimerCount()).toBe(0);
    });

    test("does not draw a frame that the throttling has scheduled before destroy", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 30;

        tick(handler);
        vi.advanceTimersByTime(10);
        tick(handler);
        frameCallback.mockClear();

        handler.destroy();
        expect(handler.canvas).toBeNull();

        // The timer used to fire after the teardown and to throw from drawFrame,
        // reading clientWidth of the canvas that destroy had already dropped
        expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
        expect(frameCallback).not.toHaveBeenCalled();
    });

    test("does not draw a frame that the throttling has scheduled before stop", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 30;

        tick(handler);
        vi.advanceTimersByTime(10);
        tick(handler);

        handler.stop();

        vi.advanceTimersByTime(1000);
        expect(frameCallback).toHaveBeenCalledTimes(1);
    });

    test("draws the first frame at once after the loop has been resumed", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 30;

        tick(handler);
        vi.advanceTimersByTime(10);
        tick(handler);
        handler.stop();
        expect(frameCallback).toHaveBeenCalledTimes(1);

        // The pause has reset the window, so the frame is not deferred
        tick(handler);
        expect(frameCallback).toHaveBeenCalledTimes(2);

        // And the throttling holds the rate again
        vi.advanceTimersByTime(10);
        tick(handler);
        expect(frameCallback).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(20);
        expect(frameCallback).toHaveBeenCalledTimes(3);
    });

    test("drops the scheduled frame when the frame delay is switched off", () => {
        const handler = createHandler();
        const frameCallback = vi.fn();
        handler.setFrameCallback(frameCallback);
        handler.frameDelay = 30;

        tick(handler);
        vi.advanceTimersByTime(10);
        tick(handler);

        handler.frameDelay = 0;

        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(1000);
        expect(frameCallback).toHaveBeenCalledTimes(1);
    });

    test("leaves nothing scheduled after destroy", () => {
        const handler = createHandler();
        handler.setFrameCallback(() => {});
        handler.frameDelay = 30;

        tick(handler);
        vi.advanceTimersByTime(10);
        tick(handler);
        expect(vi.getTimerCount()).toBe(1);

        handler.destroy();

        expect(vi.getTimerCount()).toBe(0);
    });
});
