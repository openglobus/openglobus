import { Framebuffer } from "../../src/webgl/Framebuffer";

/**
 * jsdom has no webgl2 context: a stub gl answers clientWaitSync with the given status.
 */
function createFramebuffer(waitStatus) {
    const calls = [];
    const sync = { name: "sync" };
    const gl = new Proxy(
        { WAIT_FAILED: "WAIT_FAILED", TIMEOUT_EXPIRED: "TIMEOUT_EXPIRED", ALREADY_SIGNALED: "ALREADY_SIGNALED" },
        {
            get(target, key) {
                if (key in target) return target[key];
                if (key === "fenceSync") return () => sync;
                if (key === "clientWaitSync") return () => waitStatus;
                return (...args) => calls.push([key, ...args]);
            }
        }
    );
    const handler = {
        gl,
        canvas: { width: 1, height: 1 },
        framebufferStack: { current: () => ({ data: null }), push() {}, popPrev: () => null }
    };
    const fb = new Framebuffer(handler, { width: 1, height: 1 });
    fb.pixelBuffers = [{ buffer: {}, data: new Uint8Array(4), glType: 0, glAttachment: 0 }];
    return { fb, calls, sync };
}

const count = (calls, name) => calls.filter((c) => c[0] === name).length;

test("a call made while a read is in flight is skipped", async () => {
    const { fb, calls } = createFramebuffer("ALREADY_SIGNALED");
    const first = vi.fn();
    const second = vi.fn();

    fb.readPixelBuffersAsync(first);
    expect(fb.isReadingPixelBuffers).toBe(true);
    fb.readPixelBuffersAsync(second);
    await Promise.resolve();

    expect(count(calls, "readPixels")).toBe(1);
    expect(first).toHaveBeenCalledWith(fb);
    expect(second).not.toHaveBeenCalled();
    expect(fb.isReadingPixelBuffers).toBe(false);
});

test("a failed wait releases the framebuffer and still calls back", async () => {
    const { fb, calls, sync } = createFramebuffer("WAIT_FAILED");
    const callback = vi.fn();

    fb.readPixelBuffersAsync(callback);
    await Promise.resolve();

    expect(callback).toHaveBeenCalledWith(fb);
    expect(fb.isReadingPixelBuffers).toBe(false);
    expect(calls).toContainEqual(["deleteSync", sync]);
    expect(count(calls, "getBufferSubData")).toBe(0);

    fb.readPixelBuffersAsync();
    expect(count(calls, "readPixels")).toBe(2);
});

test("pixels are allocated by the first read", () => {
    const { fb, calls } = createFramebuffer("ALREADY_SIGNALED");
    fb.pixelBuffers = [{ buffer: {}, data: null, TypeArrayConstructor: Float32Array, glType: 0, glAttachment: 0 }];
    const color = [7, 7, 7, 7];

    fb.readData(0, 0, color);
    expect(color).toEqual([7, 7, 7, 7]);

    fb.readPixelBuffers();
    const data = fb.pixelBuffers[0].data;

    expect(data).toBeInstanceOf(Float32Array);
    expect(data.length).toBe(4);
    expect(count(calls, "getBufferSubData")).toBe(1);

    fb.readPixelBuffers();
    expect(fb.pixelBuffers[0].data).toBe(data);
});
