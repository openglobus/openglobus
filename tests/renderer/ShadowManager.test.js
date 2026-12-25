import { ShadowManager, MAX_SHADOW_MAPS } from "../../src/renderer/shadows/ShadowManager";
import { ShadowMap } from "../../src/renderer/shadows/ShadowMap";
import { DepthCamera } from "../../src/renderer/depthCamera/DepthCamera";

/**
 * jsdom has no webgl2 context, so the manager runs on a stub gl and a stub depth camera handler.
 */
function createManager() {
    const renderer = {
        handler: {
            gl: {
                FRAMEBUFFER_COMPLETE: 1,
                deleteTexture: vi.fn(),
                createFramebuffer: () => ({}),
                bindFramebuffer: () => {},
                deleteFramebuffer: () => {},
                createRenderbuffer: vi.fn(() => ({})),
                bindRenderbuffer: () => {},
                renderbufferStorage: () => {},
                framebufferRenderbuffer: () => {},
                deleteRenderbuffer: vi.fn()
            },
            floatTextureFilter: "NEAREST",
            createEmptyTexture2DArrayExt: () => ({}),
            setProgramDefine: vi.fn()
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
        addProgram: vi.fn(),
        requestRedraw: vi.fn()
    };
    return { renderer, manager: new ShadowManager(renderer) };
}

function createShadowMap(params = {}) {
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
    return new ShadowMap({ depthCamera });
}

describe("ShadowManager.add", () => {
    beforeEach(() => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("registers the camera and takes a slot", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap();

        expect(manager.add(shadowMap)).toBe(shadowMap.id);
        expect(renderer.depthCameraHandler.add).toHaveBeenCalledTimes(1);
        expect(shadowMap.slot).not.toBe(-1);
        expect(manager.active).toEqual([shadowMap]);
    });

    test("frees the own texture of the camera once it is drawn into the layer", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap();
        const texture = shadowMap.depthTexture;

        manager.add(shadowMap);

        expect(renderer.handler.gl.deleteTexture).toHaveBeenCalledWith(texture);
        expect(shadowMap.depthTexture).toBeNull();
    });

    test("the maps share one depth buffer", () => {
        const { renderer, manager } = createManager();
        const maps = [createShadowMap(), createShadowMap()];
        maps.forEach((shadowMap) => manager.add(shadowMap));

        const { createRenderbuffer } = renderer.handler.gl;
        expect(createRenderbuffer).toHaveBeenCalledTimes(1);
        const depthRenderbuffer = createRenderbuffer.mock.results[0].value;
        maps.forEach(({ depthCamera }) =>
            expect(depthCamera.sharedDepthFramebuffer.depthRenderbuffer).toBe(depthRenderbuffer)
        );

        manager.remove(maps[0]);
        expect(maps[0].depthCamera.sharedDepthFramebuffer).toBeNull();
    });

    test("the shared depth buffer is there when the camera is initialized", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap();
        renderer.depthCameraHandler.add.mockImplementation((depthCamera) => {
            expect(depthCamera.sharedDepthFramebuffer.depthRenderbuffer).not.toBeNull();
        });

        manager.add(shadowMap);

        expect(renderer.depthCameraHandler.add).toHaveBeenCalledTimes(1);
    });

    test("before the renderer is initialized the camera is not registered", () => {
        const { renderer, manager } = createManager();
        renderer.depthCameraHandler.initialized = false;
        const shadowMap = createShadowMap();

        expect(manager.add(shadowMap)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
        expect(shadowMap.depthCamera._handlerIndex).toBe(-1);
    });

    test("a non square frame is refused before the camera is registered", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap({ width: 256, height: 128 });

        expect(manager.add(shadowMap)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
    });

    test("a size other than the one of the depth array is refused before the camera is registered", () => {
        const { renderer, manager } = createManager();
        manager.add(createShadowMap({ width: 512, height: 512 }));
        renderer.depthCameraHandler.add.mockClear();

        const other = createShadowMap({ width: 1024, height: 1024 });

        expect(manager.add(other)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
    });

    test("no free layer is refused before the camera is registered", () => {
        const { renderer, manager } = createManager();
        for (let i = 0; i < MAX_SHADOW_MAPS; i++) {
            manager.add(createShadowMap());
        }
        renderer.depthCameraHandler.add.mockClear();

        expect(manager.add(createShadowMap())).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
    });

    test("a failed layer binding takes back the camera the manager has registered", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap();
        shadowMap.depthCamera.framebuffer._fbo = null;

        expect(manager.add(shadowMap)).toBe(-1);
        expect(renderer.depthCameraHandler.remove).toHaveBeenCalledWith(shadowMap.depthCamera);
        expect(shadowMap.depthCamera._handlerIndex).toBe(-1);
        expect(shadowMap.slot).toBe(-1);
        expect(manager.active).toEqual([]);

        // The slot is given back
        expect(manager.add(createShadowMap())).not.toBe(-1);
    });

    test("a failed layer binding keeps a camera the caller has registered", () => {
        const { renderer, manager } = createManager();
        const shadowMap = createShadowMap();
        shadowMap.depthCamera._handlerIndex = 3;
        shadowMap.depthCamera.framebuffer._fbo = null;

        expect(manager.add(shadowMap)).toBe(-1);
        expect(renderer.depthCameraHandler.add).not.toHaveBeenCalled();
        expect(renderer.depthCameraHandler.remove).not.toHaveBeenCalled();
        expect(shadowMap.depthCamera._handlerIndex).toBe(3);
        expect(shadowMap.depthTexture).not.toBeNull();
    });
});

describe("ShadowManager.setSize", () => {
    function createSizedShadowMap(size) {
        const shadowMap = createShadowMap({ width: size, height: size });
        shadowMap.depthCamera.setSize = vi.fn((width, height) => {
            // The camera takes the shared depth buffer here, it has to be resized before.
            expect(shadowMap.depthCamera.sharedDepthFramebuffer.width).toBe(width);
            shadowMap.depthCamera.width = width;
            shadowMap.depthCamera.height = height;
        });
        return shadowMap;
    }

    test("resizes all the maps and gives each its own layer", () => {
        const { renderer, manager } = createManager();
        const maps = [0, 1, 2, 3].map(() => createSizedShadowMap(512));
        maps.forEach((shadowMap) => manager.add(shadowMap));
        manager.remove(maps[1]);
        const texture = manager.depthArrayTexture;

        manager.setSize(1024);

        const left = [maps[0], maps[2], maps[3]];
        left.forEach((shadowMap) => expect(shadowMap.depthCamera.setSize).toHaveBeenCalledWith(1024, 1024));
        expect(renderer.handler.gl.deleteTexture).toHaveBeenCalledWith(texture);
        expect(manager.depthArrayTexture).not.toBe(texture);

        const { createRenderbuffer, deleteRenderbuffer } = renderer.handler.gl;
        const [before, after] = createRenderbuffer.mock.results.map((result) => result.value);
        expect(deleteRenderbuffer.mock.lastCall[0]).toBe(before);
        left.forEach(({ depthCamera }) => expect(depthCamera.sharedDepthFramebuffer.depthRenderbuffer).toBe(after));

        const added = createSizedShadowMap(1024);
        expect(manager.add(added)).toBe(added.id);
        expect(new Set([...left, added].map((shadowMap) => shadowMap.slot)).size).toBe(4);
    });

    test("an empty manager takes maps of another size", () => {
        const { manager } = createManager();
        const shadowMap = createSizedShadowMap(512);
        manager.add(shadowMap);
        manager.remove(shadowMap);

        const other = createSizedShadowMap(1024);

        expect(manager.add(other)).toBe(other.id);
    });
});

describe("ShadowManager.remove", () => {
    test("frees the shared texture and depth buffer with the last map", () => {
        const { renderer, manager } = createManager();
        const maps = [createShadowMap(), createShadowMap()];
        maps.forEach((shadowMap) => manager.add(shadowMap));
        const texture = manager.depthArrayTexture;

        const { createRenderbuffer, deleteRenderbuffer } = renderer.handler.gl;
        deleteRenderbuffer.mockClear();

        manager.remove(maps[0]);
        expect(manager.depthArrayTexture).toBe(texture);
        expect(deleteRenderbuffer).not.toHaveBeenCalled();

        manager.remove(maps[1]);
        expect(manager.depthArrayTexture).toBeNull();
        expect(renderer.handler.gl.deleteTexture).toHaveBeenCalledWith(texture);
        expect(deleteRenderbuffer.mock.lastCall[0]).toBe(createRenderbuffer.mock.results[0].value);
    });
});

describe("ShadowManager.method", () => {
    test("sets the shader define", () => {
        const { renderer, manager } = createManager();
        manager.method = "HARD";

        expect(renderer.handler.setProgramDefine).toHaveBeenCalledWith("SHADOW_METHOD", "SHADOW_METHOD_HARD");
        expect(renderer.requestRedraw).toHaveBeenCalled();
    });
});
