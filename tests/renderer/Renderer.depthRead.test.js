import { Renderer } from "../../src/renderer/Renderer";
import { Vec3 } from "../../src/math/Vec3";

/**
 * Stub framebuffer: a read stays in flight until complete() is called.
 */
function createDepthPackFramebuffer() {
    return {
        reads: 0,
        pending: null,
        get isReadingPixelBuffers() {
            return !!this.pending;
        },
        readPixelBuffersAsync(callback) {
            if (this.pending) return;
            this.reads++;
            this.pending = callback || (() => {});
        },
        complete() {
            const callback = this.pending;
            this.pending = null;
            callback(this);
        }
    };
}

function createRenderer() {
    let frame = 0;
    const renderer = {
        depthPackFramebuffer: createDepthPackFramebuffer(),
        activeCamera: {
            isOrthographic: false,
            focusDistance: 0,
            eye: new Vec3(1, 2, 3),
            getForward: () => new Vec3(0, 0, -1),
            frustums: [{ inverseProjectionViewMatrix: { clone: () => ({ frame }) } }]
        },
        depthRange: { eye: new Vec3(), forward: new Vec3(), getRange: () => false },
        events: { projchanged: "projchanged", dispatch: vi.fn() },
        requestRedraw: vi.fn(),
        _drawDepthPack: vi.fn(),
        getCartesianFromPixel: vi.fn((px) => px),
        getDepthMinDistance: vi.fn(() => 100),
        _depthReadInverseProjectionViews: [],
        _depthRead: null,
        _depthMinDistance: null,
        _projectionRequest: 0
    };
    Object.setPrototypeOf(renderer, Renderer.prototype);
    renderer.nextFrame = () => frame++;
    return renderer;
}

test("a request made while the read is in flight joins it", async () => {
    const r = createRenderer();
    const fb = r.depthPackFramebuffer;

    r._readDepthBuffer(); // the frame read on a pointer move
    const a = r.getCartesianFromPixelAsync({ x: 1, y: 1 });
    const b = r.getCartesianFromPixelAsync({ x: 2, y: 2 });

    fb.complete();

    await expect(a).resolves.toEqual({ x: 1, y: 1 });
    await expect(b).resolves.toEqual({ x: 2, y: 2 });
    expect(fb.reads).toBe(1);
    expect(r._drawDepthPack).toHaveBeenCalledTimes(1);
});

test("the matrices are the ones of the read that brought the depth", async () => {
    const r = createRenderer();
    const fb = r.depthPackFramebuffer;

    r._readDepthBuffer();
    r.nextFrame();
    const p = r.getCartesianFromPixelAsync({ x: 0, y: 0 });
    fb.complete();
    await p;

    expect(r._depthReadInverseProjectionViews).toEqual([{ frame: 0 }]);
});

test("the requests that wait for one read compute the min distance once", async () => {
    const r = createRenderer();
    const fb = r.depthPackFramebuffer;

    const all = [r.getDepthMinDistanceAsync(), r.getDepthMinDistanceAsync(), r.getDepthMinDistanceAsync()];
    fb.complete();

    await expect(Promise.all(all)).resolves.toEqual([100, 100, 100]);
    expect(r.getDepthMinDistance).toHaveBeenCalledTimes(1);

    const next = r.getDepthMinDistanceAsync();
    expect(fb.reads).toBe(2);
    fb.complete();
    await next;
    expect(r.getDepthMinDistance).toHaveBeenCalledTimes(2);
});

test("a read started outside the renderer serves the data on the CPU and doesn't block later reads", async () => {
    const r = createRenderer();
    const fb = r.depthPackFramebuffer;

    fb.readPixelBuffersAsync();
    await r.getDepthMinDistanceAsync();
    expect(r._drawDepthPack).not.toHaveBeenCalled();

    fb.complete();
    const p = r.getDepthMinDistanceAsync();
    expect(fb.reads).toBe(2);
    fb.complete();
    await p;
});

describe("setOrthographicProjection", () => {
    test("switches to orthographic with the min distance as the focus distance", async () => {
        const r = createRenderer();

        const p = r.setOrthographicProjection(true);
        r.depthPackFramebuffer.complete();
        await p;

        expect(r.activeCamera.isOrthographic).toBe(true);
        expect(r.activeCamera.focusDistance).toBe(100);
        expect(r.events.dispatch).toHaveBeenCalledTimes(1);
    });

    test("takes the focus distance from the depth range when the camera stands", async () => {
        const r = createRenderer();
        r.depthRange = {
            eye: r.activeCamera.eye.clone(),
            forward: r.activeCamera.getForward(),
            isOrthographic: false,
            getRange: (out) => {
                out[0] = 30;
                out[1] = 500;
                return true;
            }
        };

        await r.setOrthographicProjection(true);

        expect(r.activeCamera.focusDistance).toBe(30);
        expect(r.depthPackFramebuffer.reads).toBe(0);
        expect(r.events.dispatch).toHaveBeenCalledTimes(1);

        // Nothing has moved since an orthographic frame, the scale is the same
        await r.setOrthographicProjection(false);
        r.activeCamera.focusDistance = 45;
        r.depthRange.isOrthographic = true;
        await r.setOrthographicProjection(true);

        expect(r.activeCamera.focusDistance).toBe(45);
        expect(r.depthPackFramebuffer.reads).toBe(0);
        r.depthRange.isOrthographic = false;
    });

    test.each([
        ["moved", (camera) => (camera.eye.x += 1000)],
        ["turned", (camera) => (camera.getForward = () => new Vec3(0, 1, 0))]
    ])("reads the depth again when the camera has %s", async (_name, change) => {
        const r = createRenderer();
        r.depthRange = {
            eye: r.activeCamera.eye.clone(),
            forward: r.activeCamera.getForward(),
            isOrthographic: false,
            getRange: () => true
        };
        change(r.activeCamera);

        const p = r.setOrthographicProjection(true);
        r.depthPackFramebuffer.complete();
        await p;

        expect(r.activeCamera.focusDistance).toBe(100);
    });

    test("switches to perspective without reading the depth", async () => {
        const r = createRenderer();
        r.activeCamera.isOrthographic = true;

        await r.setOrthographicProjection(false);

        expect(r.activeCamera.isOrthographic).toBe(false);
        expect(r.depthPackFramebuffer.reads).toBe(0);
        expect(r.events.dispatch).toHaveBeenCalledTimes(1);
    });

    test("on then off before the depth arrives stays perspective", async () => {
        const r = createRenderer();

        const on = r.setOrthographicProjection(true);
        const off = r.setOrthographicProjection(false);
        r.depthPackFramebuffer.complete();
        await Promise.all([on, off]);

        expect(r.activeCamera.isOrthographic).toBe(false);
        expect(r.events.dispatch).not.toHaveBeenCalled();
    });

    test("on, off, on applies the last call once", async () => {
        const r = createRenderer();

        const calls = [
            r.setOrthographicProjection(true),
            r.setOrthographicProjection(false),
            r.setOrthographicProjection(true)
        ];
        r.depthPackFramebuffer.complete();
        await Promise.all(calls);

        expect(r.activeCamera.isOrthographic).toBe(true);
        expect(r.events.dispatch).toHaveBeenCalledTimes(1);
        expect(r.getDepthMinDistance).toHaveBeenCalledTimes(1);
        expect(r.depthPackFramebuffer.reads).toBe(1);
    });
});

test("reading depth after the handler dropped its canvas returns nothing", () => {
    const r = Object.setPrototypeOf(
        { handler: { canvas: null }, activeCamera: { isOrthographic: false } },
        Renderer.prototype
    );

    expect(r.getDistanceFromPixel({ x: 1, y: 1 })).toBeUndefined();
    expect(r.getCartesianFromPixel({ x: 1, y: 1 })).toBeUndefined();
    expect(r.getDepthMinDistance()).toBe(0);
});
