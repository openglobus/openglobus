import { MVTLineRenderer } from "../src/drape/MVTLineRenderer";
import { LINE_PROGRAM } from "../src/drape/shaders";
import { GEOMETRY_EXTENT } from "../src/tile/geometry";
import { createDrape, createSegment, LINE_RULES } from "./drapeFixtures";
import { createGL, createHandler, draws, names, uniform } from "./glMock";

function createPlanet() {
    const { gl, calls } = createGL();
    const handler = createHandler(gl);
    const handlers = new Map();

    const camera = {
        currentFrustumIndex: 0,
        slope: 1,
        reverseDepthActive: true,
        eye: { x: 100, y: 200, z: 300 },
        getViewMatrix: () => new Float32Array(16),
        getProjectionMatrix: () => new Float32Array(16)
    };

    const renderer = {
        activeCamera: camera,
        handler,
        events: {
            on: vi.fn((name, callback) => handlers.set(callback, name)),
            off: vi.fn((name, callback) => handlers.delete(callback))
        },
        enableBlendOneSrcAlpha: vi.fn(),
        enableBlendDefault: vi.fn()
    };

    // The renderer event of the pass, as the engine dispatches it
    const pass = () => handlers.forEach((name, callback) => name === "postforwardpass" && callback());

    // A planet of the radii 4000 and 3000 with the horizon sphere 1000 under it
    const ellipsoid = { _invRadii2: { x: 1 / 4000 ** 2, y: 1 / 4000 ** 2, z: 1 / 3000 ** 2 } };

    return { planet: { renderer, ellipsoid }, renderer, camera, gl, calls, handler, handlers, pass };
}

function createRenderer(env, rules = LINE_RULES) {
    const r = new MVTLineRenderer();
    r.setRules(rules);
    r.attach(env.planet);
    return r;
}

// A vector tile of the zoom 8 on the terrain tile
const draw = (drape, segment) => ({ drape, tileZ: 8, tileX: 0, tileY: 0, segment });

const frame = (env, r, list, zoom = 9, number = 1) => {
    r.setFrame(list, list.length, zoom, number);
    env.calls.length = 0;
    env.pass();
};

describe("MVTLineRenderer", () => {
    test("adds its program once for the renderer and listens to the pass before the labels", () => {
        const env = createPlanet();
        const a = createRenderer(env),
            b = createRenderer(env);

        a.attach(env.planet);

        expect(env.handler.added).toEqual([LINE_PROGRAM]);
        expect(a.isAttached).toBe(true);

        const [first, second] = env.renderer.events.on.mock.calls;
        expect(first[0]).toBe("postforwardpass");
        // Two layers are two handlers
        expect(first[1]).not.toBe(second[1]);
        // After the planet, before the label renderer of the layer
        expect(first[3]).toBeGreaterThan(0);
        expect(first[3]).toBeLessThan(1000);
        expect(b.isAttached).toBe(true);
    });

    test("waits for the WebGL context", () => {
        const env = createPlanet();
        env.handler.gl = null;
        const r = new MVTLineRenderer();
        r.attach(env.planet);
        expect(r.isAttached).toBe(false);
    });

    test("draws the rules of a tile on the terrain tile, in their order", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();

        frame(env, r, [draw(drape, createSegment(8, 0, 0))]);

        // The roads, then the border
        const d = draws(env.calls);
        expect(d.length).toBe(2);
        expect(d[0]).toEqual(["drawElements", "TRIANGLES", drape.lines[0].indexes.length, "UNSIGNED_INT", 0]);
        expect(r.drawCalls).toBe(2);
        expect(drape.usedFrame).toBe(1);

        // Width at the zoom 9, as wide lines have a half width
        expect(uniform(env.calls, "u_halfWidth")).toEqual([[1], [1]]);
        // White at a half: premultiplied, then the red border
        expect(uniform(env.calls, "u_color")).toEqual([
            [0.5, 0.5, 0.5, 0.5],
            [1, 0, 0, 1]
        ]);
        // Only the border is dashed
        expect(uniform(env.calls, "u_dash")).toEqual([
            [0, 0],
            [3, 2]
        ]);
    });

    test("evaluates the rules at the zoom of the frame", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();

        // The border starts at the zoom 4
        frame(env, r, [draw(drape, createSegment(8, 0, 0))], 3);
        expect(draws(env.calls).length).toBe(1);
        expect(r.isRuleDrawn(0)).toBe(true);
        expect(r.isRuleDrawn(1)).toBe(false);
        expect(r.isRuleDrawn(7)).toBe(false);

        // The roads are a pixel wide up to the zoom 8, three from the zoom 10
        expect(uniform(env.calls, "u_halfWidth")).toEqual([[0.5]]);
        frame(env, r, [draw(drape, createSegment(8, 0, 0))], 12, 2);
        expect(uniform(env.calls, "u_halfWidth")[0]).toEqual([1.5]);
    });

    test("a line thinner than a device pixel is a pixel wide and fainter", () => {
        const env = createPlanet();
        const r = createRenderer(env, [{ layer: "transportation", width: 0.2 }]);

        frame(env, r, [draw(createDrape([{ layer: "transportation", width: 0.2 }]), createSegment(8, 0, 0))]);

        // The canvas has 1.25 device pixels in a css one
        expect(uniform(env.calls, "u_edge")).toEqual([[0.8]]);
        expect(uniform(env.calls, "u_halfWidth")).toEqual([[0.4]]);
        expect(uniform(env.calls, "u_thin")).toEqual([[0.25]]);
    });

    test("puts the surface of the terrain tile in a texture, once", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();
        const segment = createSegment(8, 0, 0, 4);

        frame(env, r, [draw(drape, segment)]);

        const upload = env.calls.find((c) => c[0] === "texImage2D");
        expect(upload.slice(1, 9)).toEqual(["TEXTURE_2D", 0, "RGB32F", 5, 5, 0, "RGB", "FLOAT"]);
        // Its points as they are in the terrain tile
        expect(Array.from(upload[9].slice(0, 6))).toEqual([0, 0, 0, 1, 0, 0]);
        expect(uniform(env.calls, "u_gridCells")).toEqual([[4]]);
        // The tile center from the camera
        expect(uniform(env.calls, "u_centerRTE")).toEqual([[900, 1800, 2700]]);

        frame(env, r, [draw(drape, segment)], 9, 2);
        expect(names(env.calls)).not.toContain("texImage2D");
        expect(draws(env.calls).length).toBe(2);
    });

    test("gives the shader the planet and the camera for hiding the lines behind the horizon", () => {
        const env = createPlanet();
        const r = createRenderer(env);

        // Twice the radius of the horizon sphere over its pole
        env.camera.eye = { x: 0, y: 0, z: 6000 };
        frame(env, r, [draw(createDrape(), createSegment(8, 0, 0))]);

        const [invRadii] = uniform(env.calls, "u_invRadii");
        expect(invRadii[0]).toBeCloseTo(1 / 3000, 12);
        expect(invRadii[1]).toBeCloseTo(1 / 3000, 12);
        expect(invRadii[2]).toBeCloseTo(1 / 2000, 12);

        const [eye] = uniform(env.calls, "u_eyeSphere");
        expect(eye[0]).toBe(0);
        expect(eye[1]).toBe(0);
        expect(eye[2]).toBeCloseTo(3, 12);

        // The tangent from three radii away
        expect(uniform(env.calls, "u_eyeHorizon")[0][0]).toBeCloseTo(Math.sqrt(8), 12);

        // A camera under the sphere has no horizon of its own
        env.camera.eye = { x: 100, y: 200, z: 300 };
        frame(env, r, [draw(createDrape(), createSegment(8, 0, 0))], 9, 2);
        expect(uniform(env.calls, "u_eyeHorizon")).toEqual([[0]]);
    });

    test("fades the lines out near the horizon it is given", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const list = [draw(createDrape(), createSegment(8, 0, 0))];

        // Without a horizon every line is whole: the fade is under any angle
        frame(env, r, list);
        expect(uniform(env.calls, "u_fade")).toEqual([[-3, -2, 0]]);

        const horizon = { x: 0, y: 1, z: 0, minDrop: 500, fadeFrom: 0.05, fadeTo: 0.2 };
        r.setFrame(list, list.length, 9, 2, horizon);
        env.calls.length = 0;
        env.pass();

        expect(uniform(env.calls, "u_up")).toEqual([[0, 1, 0]]);
        expect(uniform(env.calls, "u_fade")).toEqual([[0.05, 0.2, 500]]);

        // A horizon with nothing to fade
        r.setFrame(list, list.length, 9, 3, { ...horizon, fadeFrom: -3, fadeTo: -3 });
        env.calls.length = 0;
        env.pass();
        expect(uniform(env.calls, "u_fade")).toEqual([[-3, -2, 0]]);
    });

    test("takes the surface again when the terrain tile gets other vertices", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();
        const segment = createSegment(8, 0, 0, 4);

        frame(env, r, [draw(drape, segment)]);

        // The elevations are loaded
        segment.renderVertices = segment.renderVertices.slice();
        frame(env, r, [draw(drape, segment)], 9, 2);
        expect(names(env.calls).filter((n) => n === "texImage2D").length).toBe(1);
        expect(names(env.calls)).not.toContain("createTexture");

        // A neighbour tile moves the points of the common border, in place
        segment.renderVertices[2] = 50;
        frame(env, r, [draw(drape, segment)], 9, 3);
        expect(names(env.calls).filter((n) => n === "texImage2D").length).toBe(1);

        // A tile without vertices isn't drawn
        segment.renderVertices = null;
        frame(env, r, [draw(drape, segment)], 9, 4);
        expect(draws(env.calls).length).toBe(0);
    });

    test("takes a part of the points of a dense terrain grid", () => {
        const env = createPlanet();
        const r = createRenderer(env);

        frame(env, r, [draw(createDrape(), createSegment(8, 0, 0, 256))]);

        const upload = env.calls.find((c) => c[0] === "texImage2D");
        // Every fourth point: 64 cells
        expect(upload.slice(4, 6)).toEqual([65, 65]);
        expect(Array.from(upload[9].slice(3, 6))).toEqual([4, 0, 0]);
        expect(uniform(env.calls, "u_gridCells")).toEqual([[64]]);
    });

    test("a terrain tile deeper than the vector tile draws its part of it", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();

        // The south-east quarter of the tile: only the border is there
        frame(env, r, [draw(drape, createSegment(9, 1, 1))]);

        expect(draws(env.calls).length).toBe(1);
        expect(uniform(env.calls, "u_uvScale")).toEqual([[2 / GEOMETRY_EXTENT]]);
        expect(uniform(env.calls, "u_uvOffset")).toEqual([[-1, -1]]);
        expect(uniform(env.calls, "u_color")).toEqual([[1, 0, 0, 1]]);

        // The north-west quarter has the roads
        frame(env, r, [draw(drape, createSegment(9, 0, 0))], 9, 2);
        expect(draws(env.calls).length).toBe(1);
        expect(uniform(env.calls, "u_uvOffset")).toEqual([[0, 0]]);

        // Nothing in the north-east one, its surface isn't even taken
        frame(env, r, [draw(drape, createSegment(9, 1, 0))], 9, 3);
        expect(draws(env.calls).length).toBe(0);
        expect(uniform(env.calls, "u_gridCells")).toEqual([]);
    });

    test("dashes are as long on the screen at any zoom", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const list = [draw(createDrape(), createSegment(8, 0, 0))];

        // A tile of the zoom 8 is 512 px wide at the zoom 8, twice as wide a zoom deeper
        frame(env, r, list, 8);
        expect(uniform(env.calls, "u_dashScale")).toEqual([[512 / GEOMETRY_EXTENT]]);
        frame(env, r, list, 9, 2);
        expect(uniform(env.calls, "u_dashScale")).toEqual([[1024 / GEOMETRY_EXTENT]]);
    });

    test("sets its state and gives the engine one back", () => {
        const env = createPlanet();
        const r = createRenderer(env);

        frame(env, r, [draw(createDrape(), createSegment(8, 0, 0))]);

        const n = names(env.calls);
        const before = env.calls.slice(0, n.indexOf("drawElements")),
            after = env.calls.slice(n.lastIndexOf("drawElements") + 1);

        expect(before).toContainEqual(["depthMask", false]);
        expect(before).toContainEqual(["disable", "CULL_FACE"]);
        // Looking down nothing is over the lines
        expect(before).toContainEqual(["depthFunc", "ALWAYS"]);
        expect(before).toContainEqual(["uniform2f", "viewport", 800, 600]);
        expect(env.renderer.enableBlendOneSrcAlpha).toHaveBeenCalledTimes(1);

        expect(after).toContainEqual(["depthMask", true]);
        expect(after).toContainEqual(["enable", "CULL_FACE"]);
        expect(after).toContainEqual(["depthFunc", "GREATER"]);
        expect(env.renderer.enableBlendDefault).toHaveBeenCalledTimes(1);
    });

    test("the terrain hides the lines behind it when the camera looks along the surface", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const list = [draw(createDrape(), createSegment(8, 0, 0))];

        const depthFunc = (number) => {
            frame(env, r, list, 9, number);
            return env.calls.find((c) => c[0] === "depthFunc")[1];
        };

        env.camera.slope = 0.2;
        expect(depthFunc(1)).toBe("GEQUAL");

        env.camera.reverseDepthActive = false;
        expect(depthFunc(2)).toBe("LEQUAL");

        r.depthTest = false;
        expect(depthFunc(3)).toBe("ALWAYS");
    });

    test("draws in every frustum of the frames the layer asks for", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const list = [draw(createDrape(), createSegment(8, 0, 0))];

        r.setFrame(list, 1, 9, 1);
        env.calls.length = 0;
        // The farthest frustum first, the nearest is the last
        env.camera.currentFrustumIndex = 1;
        env.pass();
        env.camera.currentFrustumIndex = 0;
        env.pass();
        expect(draws(env.calls).length).toBe(4);

        // The layer wasn't collected in the next frame
        env.pass();
        expect(draws(env.calls).length).toBe(4);

        // Only the draws of the frame count, the array is of the layer and is longer
        r.setFrame(list, 0, 9, 2);
        env.calls.length = 0;
        env.pass();
        expect(draws(env.calls).length).toBe(0);
    });

    test("frees the surfaces of the terrain tiles that aren't drawn anymore", () => {
        const env = createPlanet();
        const r = createRenderer(env);
        const drape = createDrape();
        const a = createSegment(8, 0, 0),
            b = createSegment(8, 0, 0);

        frame(env, r, [draw(drape, a), draw(drape, b)], 9, 1);

        // Only the second one is drawn from now on
        frame(env, r, [draw(drape, b)], 9, 239);
        env.calls.length = 0;
        r.setFrame([draw(drape, b)], 1, 9, 240);

        expect(names(env.calls).filter((n) => n === "deleteTexture").length).toBe(1);

        // The first one takes its surface again when it is back
        frame(env, r, [draw(drape, a)], 9, 241);
        expect(names(env.calls)).toContain("texImage2D");
    });

    test("detach frees the surfaces and the handler", () => {
        const env = createPlanet();
        const r = createRenderer(env);

        frame(env, r, [draw(createDrape(), createSegment(8, 0, 0))]);

        env.calls.length = 0;
        r.detach();

        expect(r.isAttached).toBe(false);
        expect(names(env.calls).filter((n) => n === "deleteTexture").length).toBe(1);
        expect(env.handlers.size).toBe(0);

        r.detach();
        env.pass();
        expect(draws(env.calls).length).toBe(0);
    });
});
