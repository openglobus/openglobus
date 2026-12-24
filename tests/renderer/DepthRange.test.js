import { DepthRange } from "../../src/renderer/depthRange/DepthRange";
import { createEvents } from "../../src/Events";
import { Vec3 } from "../../src/math/Vec3";

const TILES = new Float32Array([5, 20, 0, 0, 3, 8, 0, 0, 0, -1, 0, 0]);

// The gpu side is left out: a framebuffer holds the read until finish() is called
function createFramebuffer() {
    let done = null;
    return {
        width: 3,
        height: 1,
        textures: [{}],
        activate() {},
        deactivate() {},
        destroy() {},
        get isReadingPixelBuffers() {
            return !!done;
        },
        readPixelBuffersAsync: vi.fn((callback) => (done = callback)),
        getPixelBufferData: () => TILES,
        finish() {
            const callback = done;
            done = null;
            callback(this);
        }
    };
}

function createDepthRange() {
    const gl = new Proxy({}, { get: () => () => {} });
    const eye = new Vec3(1, 2, 3);
    const renderer = {
        events: createEvents(["depthrange"]),
        requestRedraw: vi.fn(),
        handler: { gl, programs: { depthRange: { attributes: {}, uniforms: {}, activate() {} } } },
        depthFramebuffer: { width: 3, height: 1, textures: [{}, {}] },
        activeCamera: { frustums: [], eye, getForward: () => new Vec3(0, 0, -1), getUp: () => new Vec3(0, 1, 0) }
    };
    const depthRange = new DepthRange(renderer);
    const framebuffer = createFramebuffer();
    depthRange._framebuffers = [framebuffer];
    depthRange._ensureFramebuffers = () => {};
    depthRange.tiles = new Float32Array(TILES.length);
    return { renderer, depthRange, framebuffer, eye };
}

test("the depths are read while anyone listens", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    const first = vi.fn();
    const second = vi.fn();

    depthRange.frame();
    expect(framebuffer.readPixelBuffersAsync).not.toHaveBeenCalled();

    renderer.events.on("depthrange", first);
    renderer.events.on("depthrange", second);
    depthRange.frame();
    expect(first).not.toHaveBeenCalled();

    framebuffer.finish();
    expect(first).toHaveBeenCalledWith(depthRange);
    expect(second).toHaveBeenCalledWith(depthRange);

    renderer.events.off("depthrange", first);
    renderer.events.off("depthrange", second);
    depthRange.frame();
    expect(framebuffer.readPixelBuffersAsync).toHaveBeenCalledTimes(1);
});

test("a read is made without listeners when asked for, once", () => {
    const { depthRange, framebuffer } = createDepthRange();

    depthRange.requestRead();
    depthRange.frame();
    framebuffer.finish();
    expect(depthRange.tiles).toBe(TILES);

    depthRange.frame();
    expect(framebuffer.readPixelBuffersAsync).toHaveBeenCalledTimes(1);
});

test("a frame drawn while a read is on its way is skipped", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    renderer.events.on("depthrange", () => {});

    depthRange.frame();
    depthRange.frame();
    expect(framebuffer.readPixelBuffersAsync).toHaveBeenCalledTimes(1);

    framebuffer.finish();
    depthRange.frame();
    expect(framebuffer.readPixelBuffersAsync).toHaveBeenCalledTimes(2);
});

test("the depths come with the view and the time of the frame they were read in", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { renderer, depthRange, framebuffer, eye } = createDepthRange();
    renderer.events.on("depthrange", () => {});

    const time = performance.now();
    depthRange.frame();
    eye.set(10, 20, 30);
    vi.advanceTimersByTime(50);
    expect(depthRange.eye.toArray()).toEqual([0, 0, 0]);
    expect(depthRange.readAt).toBe(-Infinity);

    framebuffer.finish();
    expect(depthRange.eye.toArray()).toEqual([1, 2, 3]);
    expect(depthRange.forward.toArray()).toEqual([0, 0, -1]);
    expect(depthRange.readAt).toBe(time);
    vi.useRealTimers();
});

test("a read that comes after the framebuffers are gone is dropped", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    const listener = vi.fn();
    renderer.events.on("depthrange", listener);

    depthRange.frame();
    depthRange.destroy();
    framebuffer.finish();

    expect(listener).not.toHaveBeenCalled();
    expect([...depthRange.tiles]).toEqual(new Array(TILES.length).fill(0));
});

test("a new tile count changes the grid only when its depths are here", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    renderer.events.on("depthrange", () => {});
    renderer.depthFramebuffer = { width: 640, height: 480, textures: [{}, {}] };
    depthRange._ensureFramebuffers = vi.fn();
    const grid = () => [depthRange.columns, depthRange.rows, depthRange.tileSize];

    depthRange.tileCount = 32;
    depthRange.frame();
    expect(depthRange._ensureFramebuffers).toHaveBeenLastCalledWith(32, 480, 24);
    expect(grid()).toEqual([0, 0, 1]);
    framebuffer.finish();
    expect(grid()).toEqual([3, 1, 20]);
    expect(renderer.requestRedraw).toHaveBeenCalledTimes(1);

    depthRange.tileCount = 16;
    depthRange.frame();
    expect(depthRange._ensureFramebuffers).toHaveBeenLastCalledWith(16, 480, 12);
    expect(grid()).toEqual([3, 1, 20]);
    expect(depthRange.tiles).toBe(TILES);
    framebuffer.finish();
    expect(grid()).toEqual([3, 1, 40]);
});

test("a tile count changed while a read is on its way asks for another frame", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    renderer.events.on("depthrange", () => {});
    renderer.depthFramebuffer = { width: 640, height: 480, textures: [{}, {}] };
    const read = () => {
        renderer.requestRedraw.mockClear();
        framebuffer.finish();
        return renderer.requestRedraw.mock.calls.length;
    };

    depthRange.frame();
    read();
    depthRange.frame();
    expect(read()).toBe(0);

    depthRange.frame();
    depthRange.tileCount = 48;
    depthRange.frame();
    expect(read()).toBe(1);

    depthRange.frame();
    expect(read()).toBe(1);
    expect(depthRange.tileSize).toBe(14);

    depthRange.frame();
    expect(read()).toBe(0);
});

test("a new nearest or farthest depth asks for another frame, the same one does not", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    renderer.events.on("depthrange", () => {});
    depthRange.tileSize = depthRange._getTileSize();
    const pixels = new Float32Array([0, 20, 0, 0]);
    framebuffer.getPixelBufferData = () => pixels;
    const read = (nearest, farthest = 20) => {
        renderer.requestRedraw.mockClear();
        depthRange.frame();
        pixels[0] = nearest;
        pixels[1] = farthest;
        framebuffer.finish();
        return renderer.requestRedraw.mock.calls.length;
    };

    expect(read(5)).toBe(1);
    expect(read(5)).toBe(0);
    expect(read(4)).toBe(1);
    expect(read(4)).toBe(0);
    expect(read(4, 30)).toBe(1);
    expect(read(4, 30)).toBe(0);
});

test("getRange takes all the tiles but the empty ones", () => {
    const { renderer, depthRange, framebuffer } = createDepthRange();
    const range = [0, 0];

    renderer.events.on("depthrange", () => {});
    depthRange.tiles = new Float32Array(0);
    expect(depthRange.getRange(range)).toBe(false);

    depthRange.tiles = new Float32Array(TILES.length);
    depthRange.frame();
    framebuffer.finish();

    expect(depthRange.getRange(range)).toBe(true);
    expect(range).toEqual([3, 20]);
});
