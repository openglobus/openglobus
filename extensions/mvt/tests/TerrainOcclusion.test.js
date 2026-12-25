import {
    captureDepthCamera,
    createDepthCamera,
    OCCLUSION_HIDDEN,
    OCCLUSION_SEEN,
    OCCLUSION_UNKNOWN,
    TerrainDepth,
    TerrainOcclusion
} from "../src/labels/TerrainOcclusion";
import { createGL, createHandler, locations, names } from "./glMock";

// Planet radius, the camera is 10 km over it
const R = 6371000;
const H = 10000;

const WIDTH = 64,
    HEIGHT = 48;

// Projections of a view 90 degrees wide and high: x and y of the clip space are the ones of the view space

// The reverse one without a far plane, the depth is near / distance
const reverse = (near) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, near, 0];

// The classic one, the z of the clip space is from -1 at the near plane to 1 at the far one
const classic = (near, far) => [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    -(far + near) / (far - near),
    -1,
    0,
    0,
    (-2 * far * near) / (far - near),
    0
];

// Without perspective
const orthographic = (near, far) => [
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    -2 / (far - near),
    0,
    0,
    0,
    -(far + near) / (far - near),
    1
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const normalize = (a) => a.map((v) => v / length(a));

// Camera at the eye that looks at the target, with the projections of its frustums
function lookAt(eye, target, projections = [reverse(10)], zeroToOne = true) {
    const f = normalize(sub(target, eye));
    const r = normalize(cross(f, Math.abs(f[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const u = cross(r, f);

    const camera = createDepthCamera();

    camera.eyeX = eye[0];
    camera.eyeY = eye[1];
    camera.eyeZ = eye[2];
    camera.view.set([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, 0, 0, 0, 1]);
    camera.projection.set(projections[0]);
    camera.frustums = new Float64Array(projections.length * 4);
    projections.forEach((p, i) => camera.frustums.set([p[10], p[11], p[14], p[15]], i * 4));
    camera.frustumCount = projections.length;
    camera.zeroToOne = zeroToOne;

    return camera;
}

// The camera over the pole looks straight down: x is to the right of the screen, y is up
const lookDown = (projections, zeroToOne) => lookAt([0, 0, R + H], [0, 0, R], projections, zeroToOne);

// A depth frame with the terrain at the distance in all of its pixels, packed as the engine packs it
function createDepth(camera, distance) {
    const depth = new TerrainDepth();
    const data = new Uint8Array(WIDTH * HEIGHT * 4);

    depth.set(data, WIDTH, HEIGHT, camera);

    const put = (px, py, d, frustum = 0) => {
        const i = (py * WIDTH + px) * 4;

        // Nothing is drawn in the sky
        if (d === Infinity) {
            data.fill(0, i, i + 4);
            return;
        }

        const m = camera.frustums,
            f = frustum * 4;
        // The z of the view space is -d
        const ndc = (m[f] * -d + m[f + 2]) / (m[f + 1] * -d + m[f + 3]);
        const value = Math.min(16777215, Math.round((camera.zeroToOne ? ndc : (ndc + 1) / 2) * 16777216));

        data[i] = value >> 16;
        data[i + 1] = (value >> 8) & 255;
        data[i + 2] = value & 255;
        data[i + 3] = (frustum + 1) * 10;
    };

    const fill = (d) => {
        for (let py = 0; py < HEIGHT; py++) {
            for (let px = 0; px < WIDTH; px++) {
                put(px, py, d);
            }
        }
    };

    if (distance !== undefined) {
        fill(distance);
    }

    return { depth, put, fill };
}

describe("TerrainDepth distances", () => {
    test("reads the distance of the reverse depth", () => {
        const { depth, put } = createDepth(lookDown(), 10000);
        put(3, 5, 2500);

        expect(depth.getDistance(0, 0) / 10000).toBeCloseTo(1, 3);
        expect(depth.getDistance(63, 47) / 10000).toBeCloseTo(1, 3);
        expect(depth.getDistance(3, 5) / 2500).toBeCloseTo(1, 3);
    });

    test("reads the reverse depth of a clip space from -1 to 1", () => {
        // As setPerspectiveReverseInfinite of the engine without the clip control
        const projection = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 20, 0];
        const { depth } = createDepth(lookDown([projection], false), 10000);

        expect(depth.getDistance(10, 10) / 10000).toBeCloseTo(1, 3);
    });

    test("reads the classic depth of several frustums, each by its own projection", () => {
        const camera = lookDown([classic(1, 1000), classic(1000, 1e6)], false);
        const { depth, put } = createDepth(camera);

        put(2, 2, 500, 0);
        put(3, 2, 50000, 1);

        expect(depth.getDistance(2, 2) / 500).toBeCloseTo(1, 3);
        expect(depth.getDistance(3, 2) / 50000).toBeCloseTo(1, 3);
    });

    test("reads the depth of a camera without perspective", () => {
        const { depth } = createDepth(lookDown([orthographic(1, 20001)], false), 700);

        expect(depth.getDistance(5, 5) / 700).toBeCloseTo(1, 3);
    });

    test("the sky is infinitely far, and so is what is out of the frame", () => {
        const { depth, put } = createDepth(lookDown(), 10000);
        put(4, 4, Infinity);

        expect(depth.getDistance(4, 4)).toBe(Infinity);
        expect(depth.getDistance(-1, 4)).toBe(Infinity);
        expect(depth.getDistance(4, -1)).toBe(Infinity);
        expect(depth.getDistance(WIDTH, 4)).toBe(Infinity);
        expect(depth.getDistance(4, HEIGHT)).toBe(Infinity);
    });

    test("a frustum the camera doesn't have is nothing", () => {
        const { depth, put } = createDepth(lookDown(), 10000);
        put(4, 4, 500, 3);

        expect(depth.getDistance(4, 4)).toBe(Infinity);
    });

    test("without a depth everything is infinitely far", () => {
        expect(new TerrainDepth().getDistance(0, 0)).toBe(Infinity);
    });
});

describe("TerrainDepth occlusion", () => {
    // The point under the camera is in the pixel 32, 24 and is 10 km far
    const GROUND = [0, 0, R];
    const PX = 32,
        PY = 24;

    const test3 = (depth, point, hidden) => depth.getOcclusion(point[0], point[1], point[2], hidden);

    test("without a depth every point is seen", () => {
        expect(new TerrainDepth().getOcclusion(0, 0, R)).toBe(OCCLUSION_SEEN);
    });

    test("a point on the drawn ground is seen", () => {
        const { depth } = createDepth(lookDown(), H);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);
    });

    test("terrain in front of a point hides it", () => {
        const { depth } = createDepth(lookDown(), H * 0.5);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_HIDDEN);
    });

    test("terrain behind a point, and the sky, hide nothing", () => {
        const { depth, fill } = createDepth(lookDown(), H * 3);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);

        fill(Infinity);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);
    });

    test("the point is taken by the camera of the depth", () => {
        const { depth, put } = createDepth(lookDown(), H);
        // A kilometer to the right is a tenth of the half screen
        put(35, PY, H * 0.5);

        expect(test3(depth, [1000, 0, R])).toBe(OCCLUSION_HIDDEN);
        expect(test3(depth, [-1000, 0, R])).toBe(OCCLUSION_SEEN);

        // Rows are from the bottom
        put(PX, 26, H * 0.5);
        expect(test3(depth, [0, 1000, R])).toBe(OCCLUSION_HIDDEN);
        expect(test3(depth, [0, -1000, R])).toBe(OCCLUSION_SEEN);
    });

    test("terrain a bit closer than the point is its own ground when a pixel around is far enough", () => {
        // 5 percent closer everywhere: drawn over the point
        const { depth, put } = createDepth(lookDown(), H * 0.95);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_HIDDEN);

        put(PX, PY + 1, H);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);

        put(PX, PY + 1, H * 0.95);
        put(PX - 1, PY - 1, Infinity);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);

        put(PX - 1, PY - 1, H * 0.95);
        put(PX, PY + 2, H * 1.2);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_SEEN);

        // Farther pixels don't count
        put(PX, PY + 2, H * 0.95);
        put(PX + 2, PY, H);
        put(PX, PY + 3, H);
        expect(test3(depth, GROUND)).toBe(OCCLUSION_HIDDEN);
    });

    test("terrain well in front hides the point whatever is around", () => {
        const { depth, put } = createDepth(lookDown(), H * 0.8);

        put(PX, PY + 1, Infinity);
        put(PX + 1, PY, H);
        put(PX - 1, PY, H * 2);

        expect(test3(depth, GROUND)).toBe(OCCLUSION_HIDDEN);
    });

    test("on ground seen along its surface the terrain may be much closer in the pixel of the point", () => {
        // The camera is a kilometer high, the point is 105 km away, close to the horizon: 113 km
        const a = 0.0165;
        const eye = [0, 0, R + 1000],
            point = [R * Math.sin(a), 0, R * Math.cos(a)];
        const distance = length(sub(point, eye));

        const { depth, put, fill } = createDepth(lookAt(eye, point), distance * 0.6);

        // The same ground a pixel higher on the screen is farther than the point
        put(PX, PY + 1, distance * 1.3);
        expect(test3(depth, point)).toBe(OCCLUSION_SEEN);

        // A mountain in front all around
        fill(distance * 0.6);
        expect(test3(depth, point)).toBe(OCCLUSION_HIDDEN);
    });

    test("a hidden point stays hidden while it is seen just about", () => {
        // 1.5 percent closer
        const { depth, fill } = createDepth(lookDown(), H * 0.985);

        expect(test3(depth, GROUND, false)).toBe(OCCLUSION_SEEN);
        expect(test3(depth, GROUND, true)).toBe(OCCLUSION_HIDDEN);

        fill(H * 0.995);
        expect(test3(depth, GROUND, true)).toBe(OCCLUSION_SEEN);

        fill(H * 0.97);
        expect(test3(depth, GROUND, false)).toBe(OCCLUSION_HIDDEN);
    });

    test("it isn't known for a point out of the frame of the depth", () => {
        const { depth } = createDepth(lookDown(), H * 0.5);

        // Two half screens to the right, and to the left
        expect(test3(depth, [2 * H, 0, R])).toBe(OCCLUSION_UNKNOWN);
        expect(test3(depth, [-2 * H, 0, R])).toBe(OCCLUSION_UNKNOWN);
        // Under the frame
        expect(test3(depth, [0, -2 * H, R])).toBe(OCCLUSION_UNKNOWN);
        // Behind the camera
        expect(test3(depth, [0, 0, R + 2 * H])).toBe(OCCLUSION_UNKNOWN);
    });

    test("a point a bit out of the frame at a side is seen when the terrain at the edge is about as far", () => {
        const { depth, put } = createDepth(lookDown(), H);

        // 5 percent of the half screen out of it
        const right = [1.05 * H, 0, R],
            left = [-1.05 * H, 0, R];

        expect(test3(depth, right)).toBe(OCCLUSION_SEEN);
        expect(test3(depth, left)).toBe(OCCLUSION_SEEN);

        // A mountain at the edge
        put(WIDTH - 1, PY, H * 0.5);
        expect(test3(depth, right)).toBe(OCCLUSION_HIDDEN);
        expect(test3(depth, left)).toBe(OCCLUSION_SEEN);

        // A bit farther it is the same ground still
        put(WIDTH - 1, PY, H * 1.2);
        expect(test3(depth, right)).toBe(OCCLUSION_SEEN);

        // Much farther, and the sky: the point is on something that isn't in the frame
        put(WIDTH - 1, PY, H * 1.6);
        expect(test3(depth, right)).toBe(OCCLUSION_HIDDEN);

        put(WIDTH - 1, PY, Infinity);
        expect(test3(depth, right)).toBe(OCCLUSION_HIDDEN);

        put(0, PY, H * 0.5);
        expect(test3(depth, left)).toBe(OCCLUSION_HIDDEN);
    });

    test("a point a bit under the frame is tested by its last row, a point over the frame isn't known", () => {
        const { depth, put } = createDepth(lookDown(), H);

        const under = [0, -1.05 * H, R],
            over = [0, 1.05 * H, R];

        expect(test3(depth, under)).toBe(OCCLUSION_SEEN);

        put(PX, 0, H * 0.5);
        expect(test3(depth, under)).toBe(OCCLUSION_HIDDEN);

        put(PX, HEIGHT - 1, H * 0.5);
        expect(test3(depth, over)).toBe(OCCLUSION_UNKNOWN);
    });
});

describe("captureDepthCamera", () => {
    test("takes the eye, the view and what the depth of every frustum is made of", () => {
        const view = Array.from({ length: 16 }, (v, i) => i + 1);
        const out = createDepthCamera();

        captureDepthCamera(
            {
                eye: { x: 1, y: 2, z: 3 },
                getViewMatrix: () => view,
                frustums: [
                    { projectionMatrix: { _m: reverse(5) } },
                    { projectionMatrix: { _m: classic(10, 20) } },
                    { projectionMatrix: { _m: classic(20, 40) } },
                    { projectionMatrix: { _m: classic(40, 80) } },
                    { projectionMatrix: { _m: classic(80, 160) } }
                ],
                depthZeroToOne: true
            },
            out
        );

        expect([out.eyeX, out.eyeY, out.eyeZ]).toEqual([1, 2, 3]);
        expect(Array.from(out.view)).toEqual(view);
        expect(Array.from(out.projection)).toEqual(reverse(5));
        expect(out.frustumCount).toBe(5);
        expect(Array.from(out.frustums.subarray(0, 8))).toEqual([0, -1, 5, 0, -3, -1, -40, 0]);
        expect(out.zeroToOne).toBe(true);
    });
});

describe("TerrainOcclusion", () => {
    function createEnv({ webgl = true } = {}) {
        const { gl, calls } = createGL();
        const handler = createHandler(webgl ? gl : null);

        // What the frame buffer of the engine takes of its handler
        handler.framebufferStack.current = () => ({ data: null });
        handler.createEmptyTexture2DExt = () => ({ texture: true });

        // The engine has the program that packs the depth
        handler.programs.depthPack = { activate: vi.fn(), uniforms: locations(), attributes: locations() };

        const handlers = [];

        const camera = {
            eye: { x: 1, y: 2, z: 3 },
            getViewMatrix: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            frustums: [{ projectionMatrix: { _m: reverse(5) } }],
            depthZeroToOne: true,
            reverseDepthActive: true,
            isOrthographic: false
        };

        const renderer = {
            handler,
            events: {
                on: (name, callback) => name === "postdraw" && handlers.push(callback),
                off: (name, callback) => handlers.splice(handlers.indexOf(callback), 1)
            },
            depthFramebuffer: { width: 8, height: 4, textures: ["frustums", "depth"] },
            screenFramePositionBuffer: { corners: true },
            requestRedraw: vi.fn()
        };

        const planet = { renderer, camera };

        // A frame is drawn
        const frame = () => handlers.slice().forEach((cb) => cb());

        // The pixels come
        const read = () => new Promise((resolve) => setTimeout(resolve, 0));

        const drawCount = () => names(calls).filter((n) => n === "drawArrays").length;

        return { planet, renderer, camera, calls, handlers, frame, read, drawCount };
    }

    test("isn't attached without WebGL", () => {
        const { planet, handlers } = createEnv({ webgl: false });
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);

        expect(occlusion.isAttached).toBe(false);
        expect(handlers.length).toBe(0);
    });

    test("reads the depth the engine has drawn when it is asked for, after the frame", async () => {
        const { planet, renderer, calls, frame, read, drawCount } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        expect(occlusion.isAttached).toBe(true);

        // Nobody has asked
        frame();
        expect(drawCount()).toBe(0);

        occlusion.request();
        expect(drawCount()).toBe(0);

        frame();
        expect(drawCount()).toBe(1);
        expect(occlusion.isReading).toBe(true);

        // The textures of the depth frame buffer of the engine are packed
        const bound = calls.filter((c) => c[0] === "bindTexture").map((c) => c[2]);
        expect(bound).toContain("frustums");
        expect(bound).toContain("depth");
        expect(names(calls)).toContain("readPixels");

        // The depth before stays until the pixels have come
        expect(occlusion.stamp).toBe(0);
        expect(occlusion.depth.data).toBe(null);

        await read();

        expect(occlusion.isReading).toBe(false);
        expect(occlusion.stamp).toBe(1);
        expect(occlusion.depth.data.length).toBe(8 * 4 * 4);
        expect(occlusion.depth.width).toBe(8);
        expect(occlusion.depth.height).toBe(4);
        expect(occlusion.depth.camera.eyeZ).toBe(3);
        expect(renderer.requestRedraw).toHaveBeenCalled();
    });

    test("the depth has the camera of the frame it was drawn in", async () => {
        const { planet, camera, frame, read } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();

        // The camera has moved while the pixels were coming
        camera.eye = { x: 10, y: 20, z: 30 };
        await read();

        expect(occlusion.depth.camera.eyeZ).toBe(3);

        occlusion.request();
        frame();

        // The read that is going on doesn't change the depth that is there
        expect(occlusion.depth.camera.eyeZ).toBe(3);

        await read();
        expect(occlusion.depth.camera.eyeZ).toBe(30);
        expect(occlusion.stamp).toBe(2);
    });

    test("reads one depth at a time", async () => {
        const { planet, frame, read, drawCount } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();

        occlusion.request();
        frame();
        frame();
        expect(drawCount()).toBe(1);

        await read();

        // What was asked for meanwhile is read then
        frame();
        expect(drawCount()).toBe(2);

        await read();
        frame();
        expect(drawCount()).toBe(2);
    });

    test("doesn't read the depth of the classic perspective", async () => {
        const { planet, camera, frame, read, drawCount } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();
        await read();
        expect(occlusion.depth.data).not.toBe(null);

        camera.reverseDepthActive = false;
        occlusion.request();
        frame();

        expect(drawCount()).toBe(1);
        expect(occlusion.isReading).toBe(false);
        // Nothing is hidden by a depth of another projection
        expect(occlusion.depth.data).toBe(null);

        // Without perspective the depth is fine
        camera.isOrthographic = true;
        occlusion.request();
        frame();
        expect(drawCount()).toBe(2);
    });

    test("makes its frame buffer again when the one of the engine has another size", async () => {
        const { planet, renderer, frame, read } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();
        await read();

        renderer.depthFramebuffer = { width: 16, height: 8, textures: ["frustums", "depth"] };
        occlusion.request();
        frame();

        // The depth of the size before is of no use
        expect(occlusion.depth.data).toBe(null);

        await read();
        expect(occlusion.depth.width).toBe(16);
        expect(occlusion.depth.height).toBe(8);
        expect(occlusion.depth.data.length).toBe(16 * 8 * 4);
    });

    test("detach stops reading, frees the frame buffer and forgets the depth", async () => {
        const { planet, calls, handlers, frame, read, drawCount } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();
        await read();

        occlusion.detach();

        expect(occlusion.isAttached).toBe(false);
        expect(handlers.length).toBe(0);
        expect(occlusion.depth.data).toBe(null);
        expect(names(calls)).toContain("deleteFramebuffer");

        occlusion.request();
        frame();
        expect(drawCount()).toBe(1);
    });

    test("a depth that comes after detach is dropped", async () => {
        const { planet, renderer, frame, read } = createEnv();
        const occlusion = new TerrainOcclusion();

        occlusion.attach(planet);
        occlusion.request();
        frame();
        occlusion.detach();

        await read();

        expect(occlusion.stamp).toBe(0);
        expect(occlusion.depth.data).toBe(null);
        expect(occlusion.isReading).toBe(false);
        expect(renderer.requestRedraw).not.toHaveBeenCalled();
    });
});
