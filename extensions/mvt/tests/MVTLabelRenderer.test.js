import { MVTLabelRenderer } from "../src/labels/MVTLabelRenderer";
import { LABEL_PICKING_PROGRAM, LABEL_PROGRAM } from "../src/labels/shaders";
import { createFakeAtlas } from "./fakeAtlas";
import { createLabel, shapeLabel } from "./labelFactory";

const atlas = createFakeAtlas();

function createState(text, options = {}) {
    const label = createLabel(text, options);
    shapeLabel(label, atlas);
    return { key: text, label, t0: 0, from: 0, target: 1, fade: 1, anchor: "center", dot: false, pass: 1 };
}

// WebGL context that records its calls. A constant is its own name.
function createGL() {
    const calls = [];
    const gl = new Proxy(
        {},
        {
            get: (target, name) => {
                if (typeof name !== "string") {
                    return undefined;
                }
                if (name === name.toUpperCase()) {
                    return name;
                }
                return (...args) => {
                    calls.push([name, ...args]);
                    return name.startsWith("create") ? { buffer: calls.length } : undefined;
                };
            }
        }
    );
    return { gl, calls };
}

// A variable location is its name
const locations = () => new Proxy({}, { get: (target, name) => name });

function createPlanet() {
    const { gl, calls } = createGL();
    const added = [];
    const handlers = new Map();

    const camera = {
        currentFrustumIndex: 0,
        slope: 1,
        reverseDepthActive: true,
        eyeHigh: new Float32Array(3),
        eyeLow: new Float32Array(3),
        frustum: { depthOffsetNear: 1 },
        getViewMatrix: () => new Float32Array(16),
        getProjectionMatrix: () => new Float32Array(16)
    };

    const renderer = {
        activeCamera: camera,
        handler: {
            gl,
            canvas: { width: 1000, height: 750, clientWidth: 800, clientHeight: 600 },
            programs: {},
            // As the engine handler, the program is known by its name
            addProgram(program) {
                added.push(program.name);
                this.programs[program.name] = {
                    name: program.name,
                    activate: vi.fn(),
                    uniforms: locations(),
                    attributes: locations()
                };
            }
        },
        events: {
            on: vi.fn((name, callback) => handlers.set(callback, name)),
            off: vi.fn((name, callback) => handlers.delete(callback))
        },
        fontAtlas: { textureArray: { font: true }, sdfParamsArr: new Float32Array(44) },
        addPickingCallback: vi.fn(() => 7),
        removePickingCallback: vi.fn(),
        enableBlendOneSrcAlpha: vi.fn(),
        enableBlendDefault: vi.fn()
    };

    const planet = { renderer, _planetRadius2: 4e13 };

    // The renderer event of the pass, as the engine dispatches it
    const pass = () => handlers.forEach((name, callback) => name === "postforwardpass" && callback());

    return { planet, renderer, camera, gl, calls, added, handlers, pass };
}

const names = (calls) => calls.map((c) => c[0]);
const draws = (calls) => calls.filter((c) => c[0] === "drawArraysInstanced");

describe("MVTLabelRenderer", () => {
    test("adds its programs once for the renderer and listens to the pass", () => {
        const env = createPlanet();
        const a = new MVTLabelRenderer(),
            b = new MVTLabelRenderer();

        a.attach(env.planet);
        b.attach(env.planet);
        // Attached already
        a.attach(env.planet);

        expect(env.added).toEqual([LABEL_PROGRAM, LABEL_PICKING_PROGRAM]);
        expect(a.isAttached).toBe(true);

        // Two layers are two handlers: the engine events keep a function once
        expect(env.renderer.events.on).toHaveBeenCalledTimes(2);
        const [first, second] = env.renderer.events.on.mock.calls;
        expect(first[0]).toBe("postforwardpass");
        expect(first[1]).not.toBe(second[1]);
        // After the handlers of the planet
        expect(first[3]).toBeGreaterThan(0);

        expect(env.renderer.addPickingCallback).toHaveBeenCalledTimes(2);
    });

    test("waits for the WebGL context", () => {
        const env = createPlanet();
        env.renderer.handler.gl = null;
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        expect(r.isAttached).toBe(false);
        r.attach({ renderer: null });
        expect(r.isAttached).toBe(false);
    });

    test("draws halos, then fills, in the frames the layer asks for", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        r.setLabels([createState("Riga"), createState("Oslo", { mx: 1e6 })]);

        env.calls.length = 0;
        env.pass();
        // The layer wasn't collected in this frame
        expect(draws(env.calls).length).toBe(0);

        r.requestFrame();
        env.pass();

        const d = draws(env.calls);
        expect(d.length).toBe(2);
        // A quad for each of 8 glyphs
        expect(d[0]).toEqual(["drawArraysInstanced", "TRIANGLE_STRIP", 0, 4, 8]);

        const passes = env.calls.filter((c) => c[0] === "uniform1i" && c[1] === "u_pass").map((c) => c[2]);
        expect(passes).toEqual([0, 1]);

        // Once a frame
        env.calls.length = 0;
        env.pass();
        expect(draws(env.calls).length).toBe(0);
    });

    test("draws in every frustum of the frame", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        r.setLabels([createState("Riga")]);
        r.requestFrame();

        env.calls.length = 0;
        // The farthest frustum first, the nearest is the last
        env.camera.currentFrustumIndex = 1;
        env.pass();
        env.camera.currentFrustumIndex = 0;
        env.pass();
        expect(draws(env.calls).length).toBe(4);

        env.pass();
        expect(draws(env.calls).length).toBe(4);
    });

    test("sets its state and gives the engine one back", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        r.setLabels([createState("Riga")]);
        r.requestFrame();

        env.calls.length = 0;
        env.pass();

        const n = names(env.calls);
        const firstDraw = n.indexOf("drawArraysInstanced"),
            lastDraw = n.lastIndexOf("drawArraysInstanced");

        const before = env.calls.slice(0, firstDraw),
            after = env.calls.slice(lastDraw + 1);

        expect(before).toContainEqual(["depthMask", false]);
        expect(before).toContainEqual(["disable", "CULL_FACE"]);
        expect(before).toContainEqual(["depthFunc", "ALWAYS"]);
        expect(env.renderer.enableBlendOneSrcAlpha).toHaveBeenCalledTimes(1);

        expect(after).toContainEqual(["depthMask", true]);
        expect(after).toContainEqual(["enable", "CULL_FACE"]);
        // Reversed depth of the camera
        expect(after).toContainEqual(["depthFunc", "GREATER"]);
        expect(env.renderer.enableBlendDefault).toHaveBeenCalledTimes(1);

        // Sizes are css pixels, the canvas has 1.25 device pixels in one
        expect(before).toContainEqual(["uniform2f", "viewport", 800, 600]);
        expect(before).toContainEqual(["uniform1f", "pixelRatio", 1.25]);
        expect(before).toContainEqual(["uniform1f", "opacity", 1]);
        expect(before).toContainEqual(["uniform1f", "planetRadius2", 4e13]);
        expect(before).toContainEqual(["bindTexture", "TEXTURE_2D_ARRAY", env.renderer.fontAtlas.textureArray]);
    });

    test("tests the depth only when it is asked to, and the camera looks along the surface", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        r.setLabels([createState("Riga")]);

        const depthFunc = () => {
            env.calls.length = 0;
            r.requestFrame();
            env.pass();
            return env.calls.find((c) => c[0] === "depthFunc")[1];
        };

        env.camera.slope = 0.2;
        expect(depthFunc()).toBe("ALWAYS");

        r.depthTest = true;
        expect(depthFunc()).toBe("GEQUAL");

        env.camera.reverseDepthActive = false;
        expect(depthFunc()).toBe("LEQUAL");

        // Looking down nothing is in front of a label
        env.camera.slope = 0.9;
        expect(depthFunc()).toBe("ALWAYS");
    });

    test("draws nothing without labels, opacity or the font texture", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);

        const drawn = () => {
            env.calls.length = 0;
            r.requestFrame();
            env.pass();
            return draws(env.calls).length;
        };

        expect(drawn()).toBe(0);

        r.setLabels([createState("Riga")]);
        expect(drawn()).toBe(2);

        r.opacity = 0;
        expect(drawn()).toBe(0);
        r.opacity = 1;

        env.renderer.fontAtlas.textureArray = null;
        expect(drawn()).toBe(0);
    });

    test("uploads the labels when they change, sizes and opacities apart from the rest", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);

        const uploads = () => {
            env.calls.length = 0;
            r.requestFrame();
            env.pass();
            return names(env.calls).filter((n) => n === "bufferData" || n === "bufferSubData");
        };

        const riga = createState("Riga");
        r.setLabels([riga]);
        // New buffers: the labels and their sizes
        expect(uploads()).toEqual(["bufferData", "bufferData"]);

        expect(uploads()).toEqual([]);

        // A fade writes the small buffer only
        riga.fade = 0.5;
        r.updateDynamic();
        expect(uploads()).toEqual(["bufferSubData"]);
        expect(r.buffers.dynamicData[1]).toBe(0.5);

        // The same capacity is written in place
        r.setLabels([riga, createState("Oslo", { mx: 1e6 })]);
        expect(uploads()).toEqual(["bufferSubData", "bufferSubData"]);
    });

    test("draws picking boxes in the picking pass", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);

        const [sender, callback] = env.renderer.addPickingCallback.mock.calls[0];
        expect(sender).toBe(r);

        const riga = createState("Riga"),
            oslo = createState("Oslo", { mx: 1e6 });
        riga.label.picking = { _pickingColorU: new Float32Array([0.1, 0.2, 0.3]) };
        r.setLabels([riga, oslo]);

        env.calls.length = 0;
        callback.call(sender);

        // Only the label with a picking color
        expect(draws(env.calls)).toEqual([["drawArraysInstanced", "TRIANGLE_STRIP", 0, 4, 1]]);
        expect(env.renderer.handler.programs[LABEL_PICKING_PROGRAM].activate).toHaveBeenCalled();
        expect(names(env.calls)).toContain("bufferData");

        r.pickingEnabled = false;
        env.calls.length = 0;
        callback.call(sender);
        expect(draws(env.calls).length).toBe(0);
    });

    test("detach frees the buffers and the handlers, and the renderer can be attached again", () => {
        const env = createPlanet();
        const r = new MVTLabelRenderer();
        r.attach(env.planet);
        r.setLabels([createState("Riga")]);

        env.calls.length = 0;
        r.detach();

        expect(r.isAttached).toBe(false);
        expect(names(env.calls).filter((n) => n === "deleteBuffer").length).toBe(4);
        expect(env.renderer.events.off).toHaveBeenCalledWith(
            "postforwardpass",
            env.renderer.events.on.mock.calls[0][1]
        );
        expect(env.renderer.removePickingCallback).toHaveBeenCalledWith(7);
        expect(env.handlers.size).toBe(0);

        // Nothing happens without a renderer
        r.detach();
        r.requestFrame();
        env.pass();

        r.attach(env.planet);
        r.requestFrame();
        env.calls.length = 0;
        env.pass();
        // The labels are still packed, they go to the new buffers
        expect(draws(env.calls).length).toBe(2);
        expect(names(env.calls).filter((n) => n === "bufferData").length).toBe(2);
    });
});
