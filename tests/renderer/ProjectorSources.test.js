import { Projector } from "../../src/renderer/projectors/Projector";
import { DepthCamera } from "../../src/renderer/depthCamera/DepthCamera";
import {
    ProjectorManager,
    assignSourceSlots,
    MAX_FORWARD_PROJECTOR_SOURCES
} from "../../src/renderer/projectors/ProjectorManager";

/**
 * jsdom has no webgl2 context, so the manager runs on a stub gl that only records texture calls.
 */
function createManager() {
    const gl = {
        FRAMEBUFFER_COMPLETE: 1,
        TEXTURE_2D: 2,
        createTexture: vi.fn(() => ({})),
        deleteTexture: vi.fn(),
        bindTexture: vi.fn(),
        texParameteri: vi.fn(),
        pixelStorei: vi.fn(),
        texImage2D: vi.fn(),
        texSubImage2D: vi.fn()
    };
    const renderer = {
        handler: {
            gl,
            floatTextureFilter: "NEAREST",
            idleMode: true,
            createEmptyTexture2DArrayExt: () => ({})
        },
        depthCameraHandler: {
            initialized: true,
            add: vi.fn((depthCamera) => {
                depthCamera._handlerIndex = 0;
            }),
            remove: vi.fn((depthCamera) => {
                depthCamera._handlerIndex = -1;
            })
        },
        requestRedraw: vi.fn()
    };
    return { gl, renderer, manager: new ProjectorManager(renderer) };
}

function createDepthCamera(params) {
    const depthCamera = new DepthCamera(params);
    depthCamera._initialized = true;
    depthCamera.framebuffer = {
        _fbo: {},
        width: depthCamera.width,
        height: depthCamera.height,
        textures: [{}],
        activate: () => {},
        deactivate: () => {},
        bindOutputTextureLayer: () => {},
        bindOutputTexture: () => {},
        validateComplete: () => true
    };
    return depthCamera;
}

function createProjector(params = {}) {
    return new Projector({ depthCamera: createDepthCamera(), ...params });
}

function createCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

describe("Projector source params", () => {
    test("the last declared of image/video/texture is active", () => {
        const image = createCanvas(4, 4);
        const video = document.createElement("video");

        expect(createProjector({ image, video }).source).toBe(video);
        expect(createProjector({ video, image }).source).toBe(image);
        expect(createProjector({ image, video: undefined }).source).toBe(image);
    });

    test("without a source the projector is color only", () => {
        const projector = createProjector({ color: "red" });
        expect(projector.source).toBe(null);
        expect(projector._sourceIndex).toBe(-1);
    });

    test("source kind detection", () => {
        expect(Projector.getSourceKind(document.createElement("video"))).toBe("video");
        expect(Projector.getSourceKind(createCanvas(1, 1))).toBe("image");
    });
});

describe("assignSourceSlots", () => {
    const ready = () => true;

    function assign(sourceIndices, isReady = ready) {
        const slots = new Int32Array(sourceIndices.length);
        const slotSources = new Int32Array(MAX_FORWARD_PROJECTOR_SOURCES);
        const used = assignSourceSlots(
            sourceIndices,
            sourceIndices.length,
            isReady,
            MAX_FORWARD_PROJECTOR_SOURCES,
            slots,
            slotSources
        );
        return { slots: Array.from(slots), slotSources: Array.from(slotSources).slice(0, used), used };
    }

    test("distinct sources past the cap fall back to color", () => {
        const { slots, slotSources } = assign([0, 1, 2, 3, 4]);
        expect(slots).toEqual([0, 1, 2, -1, -1]);
        expect(slotSources).toEqual([0, 1, 2]);
    });

    test("projectors sharing a source share its slot", () => {
        const { slots, used } = assign([5, 5, 5, 5]);
        expect(slots).toEqual([0, 0, 0, 0]);
        expect(used).toBe(1);
    });

    test("color projectors and not uploaded sources get no slot", () => {
        const { slots, slotSources } = assign([-1, 7, 2, -1], (index) => index !== 7);
        expect(slots).toEqual([-1, -1, 0, -1]);
        expect(slotSources).toEqual([2]);
    });
});

describe("ProjectorManager sources", () => {
    test("projectors sharing a source upload it once into one texture", () => {
        const { gl, manager } = createManager();
        const canvas = createCanvas(320, 240);
        const a = createProjector({ image: canvas });
        const b = createProjector({ image: canvas });

        manager.add(a);
        manager.add(b);
        manager.updateSources();

        expect(a._sourceIndex).toBe(b._sourceIndex);
        expect(gl.createTexture).toHaveBeenCalledTimes(1);
        expect(gl.texImage2D).toHaveBeenCalledTimes(1);
    });

    test("each source gets its own texture, uploaded once and again when assigned after drawing", () => {
        const { gl, manager } = createManager();
        const small = createCanvas(512, 512);
        const smallProjector = createProjector({ image: small });

        manager.add(smallProjector);
        manager.add(createProjector({ image: createCanvas(1920, 1080) }));
        manager.add(createProjector());
        manager.updateSources();

        expect(gl.createTexture).toHaveBeenCalledTimes(2);
        expect(gl.texImage2D).toHaveBeenCalledTimes(2);

        manager.updateSources();
        expect(gl.texImage2D).toHaveBeenCalledTimes(2);

        small.width = 256;
        smallProjector.source = small;
        manager.updateSources();
        expect(gl.texImage2D).toHaveBeenCalledTimes(3);
        expect(gl.texSubImage2D).not.toHaveBeenCalled();
        expect(gl.createTexture).toHaveBeenCalledTimes(2);
    });

    test("disabled projectors do not upload", () => {
        const { gl, manager } = createManager();
        manager.add(createProjector({ image: createCanvas(8, 8), enabled: false }));
        manager.updateSources();
        expect(gl.texImage2D).not.toHaveBeenCalled();
    });

    test("the texture is deleted when the last projector using it goes away", () => {
        const { gl, manager } = createManager();
        const canvas = createCanvas(16, 16);
        const a = createProjector({ image: canvas });
        const b = createProjector({ image: canvas });
        manager.add(a);
        manager.add(b);
        manager.updateSources();

        manager.remove(a);
        expect(gl.deleteTexture).not.toHaveBeenCalled();

        b.source = null;
        expect(b._sourceIndex).toBe(-1);
        expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    });

    test("a disabled source frees its texture and is uploaded again when enabled", () => {
        const { gl, manager } = createManager();
        const canvas = createCanvas(16, 16);
        const projector = createProjector({ image: canvas });
        manager.add(projector);
        manager.updateSources();

        projector.sourceEnabled = false;
        expect(projector.source).toBe(canvas);
        expect(projector._sourceIndex).toBe(-1);
        expect(gl.deleteTexture).toHaveBeenCalledTimes(1);

        manager.updateSources();
        expect(gl.texImage2D).toHaveBeenCalledTimes(1);

        projector.sourceEnabled = true;
        expect(projector._sourceIndex).not.toBe(-1);
        manager.updateSources();
        expect(gl.createTexture).toHaveBeenCalledTimes(2);
        expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    });

    test("a source assigned or added while disabled waits for enabling", () => {
        const { gl, manager } = createManager();
        const projector = createProjector({ image: createCanvas(8, 8), sourceEnabled: false });
        manager.add(projector);
        expect(projector._sourceIndex).toBe(-1);

        const canvas = createCanvas(16, 16);
        projector.source = canvas;
        manager.updateSources();
        expect(projector._sourceIndex).toBe(-1);
        expect(gl.createTexture).not.toHaveBeenCalled();

        projector.sourceEnabled = true;
        manager.updateSources();
        expect(manager._sources[projector._sourceIndex].source).toBe(canvas);
    });

    test("a source that fails to upload falls back to color and is retried when assigned again", () => {
        const { gl, manager } = createManager();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        gl.texImage2D.mockImplementationOnce(() => {
            throw new DOMException("Tainted canvases may not be loaded.", "SecurityError");
        });
        const canvas = createCanvas(16, 16);
        const projector = createProjector({ image: canvas });
        manager.add(projector);

        expect(() => manager.updateSources()).not.toThrow();
        expect(manager._isSourceReady(projector._sourceIndex)).toBe(false);
        expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
        expect(gl.pixelStorei).toHaveBeenLastCalledWith(gl.UNPACK_FLIP_Y_WEBGL, false);
        expect(warn).toHaveBeenCalledTimes(1);

        manager.updateSources();
        expect(gl.texImage2D).toHaveBeenCalledTimes(1);

        projector.source = canvas;
        manager.updateSources();
        expect(gl.texImage2D).toHaveBeenCalledTimes(2);
        expect(manager._isSourceReady(projector._sourceIndex)).toBe(true);

        warn.mockRestore();
    });

    test("idle mode: changing the source requests a frame", () => {
        const { renderer, manager } = createManager();
        const projector = createProjector();
        manager.add(projector);
        renderer.requestRedraw.mockClear();

        projector.source = createCanvas(8, 8);
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(1);

        projector.sourceEnabled = false;
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(2);
    });

    test("idle mode: projector changes request a frame", () => {
        const { renderer, manager } = createManager();
        const projector = createProjector();
        manager.add(projector);
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(1);

        projector.enabled = false;
        projector.setColor(1, 0, 0);
        projector.setOpacity(0.5);
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(4);

        manager.remove(projector);
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(5);
    });

    test("idle mode: a new video frame requests a frame", () => {
        const { renderer, manager } = createManager();
        const video = document.createElement("video");
        let onFrame = null;
        video.requestVideoFrameCallback = vi.fn((callback) => {
            onFrame = callback;
            return 1;
        });
        video.cancelVideoFrameCallback = vi.fn();
        const projector = createProjector({ video });
        manager.add(projector);
        renderer.requestRedraw.mockClear();

        onFrame();
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(1);

        projector.enabled = false;
        renderer.requestRedraw.mockClear();
        onFrame();
        expect(renderer.requestRedraw).not.toHaveBeenCalled();
        expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(3);
    });

    test("idle mode: only a playing video without requestVideoFrameCallback keeps requesting frames", () => {
        const { renderer, manager } = createManager();
        const video = document.createElement("video");
        manager.add(createProjector({ video }));
        manager.add(createProjector({ image: createCanvas(8, 8) }));
        manager.add(createProjector());
        renderer.requestRedraw.mockClear();

        manager.checkRedraw();
        expect(renderer.requestRedraw).not.toHaveBeenCalled();

        Object.defineProperty(video, "paused", { value: false });
        manager.checkRedraw();
        expect(renderer.requestRedraw).toHaveBeenCalledTimes(1);
    });

    test("a user texture is bound as is and never deleted", () => {
        globalThis.WebGLTexture ??= class WebGLTexture {};
        const { gl, manager } = createManager();
        const texture = new WebGLTexture();
        const projector = createProjector({ texture });

        manager.add(projector);
        manager.updateSources();
        manager.remove(projector);

        expect(gl.texImage2D).not.toHaveBeenCalled();
        expect(gl.deleteTexture).not.toHaveBeenCalled();
    });

    test("projectors with a source go first on equal priority", () => {
        const { manager } = createManager();
        const color = createProjector();
        const sourced = createProjector({ image: createCanvas(4, 4) });
        const high = createProjector({ priority: 1 });

        manager.add(color);
        manager.add(sourced);
        manager.add(high);

        expect(manager.active).toEqual([high, sourced, color]);
    });
});

describe("ProjectorManager.add failures", () => {
    test("before the renderer is initialized the camera is not registered", () => {
        const { renderer, manager } = createManager();
        renderer.depthCameraHandler.initialized = false;
        const projector = createProjector();

        expect(manager.add(projector)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
        expect(projector.depthCamera._handlerIndex).toBe(-1);
    });

    test("a non square frame is refused before the camera is registered", () => {
        const { renderer, manager } = createManager();
        const projector = new Projector({ depthCamera: createDepthCamera({ width: 256, height: 128 }) });

        expect(manager.add(projector)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
    });

    test("a failed layer binding takes back the camera the manager has registered", () => {
        const { renderer, manager } = createManager();
        const projector = createProjector();
        projector.depthCamera.framebuffer._fbo = null;

        expect(manager.add(projector)).toBe(-1);
        expect(renderer.depthCameraHandler.remove).toHaveBeenCalledWith(projector.depthCamera);
        expect(projector.depthCamera._handlerIndex).toBe(-1);
        expect(projector._slot).toBe(-1);
    });

    test("a failed layer binding keeps a camera the caller has registered", () => {
        const { renderer, manager } = createManager();
        const projector = createProjector();
        projector.depthCamera._handlerIndex = 3;
        projector.depthCamera.framebuffer._fbo = null;

        expect(manager.add(projector)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
        expect(renderer.depthCameraHandler.remove).not.toHaveBeenCalled();
        expect(projector.depthCamera._handlerIndex).toBe(3);
    });
});
