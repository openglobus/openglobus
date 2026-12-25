import { XYZ } from "../../src/layer/XYZ";

/** A branch of nodes from the zoom 0 down, one tile a zoom, the first child each time. */
function createBranch(layer, zooms) {
    const planet = { transparentTexture: "transparent", renderer: { requestRedraw: vi.fn() } };
    const nodes = [];

    for (let z = 0; z < zooms; z++) {
        const segment = { planet, tileZoom: z, tileX: 0, tileY: 0, initialized: true, passReady: true, materials: [] };
        const node = { nodeId: z + 1, segment, parentNode: nodes[z - 1] || null };
        segment.node = node;
        nodes.push(node);
    }

    return nodes.map((node) => (node.segment.materials[layer.__id] = layer.createMaterial(node.segment)));
}

function load(material, texture) {
    if (texture) {
        material.applyTexture(texture);
    } else {
        material.textureNotExists();
    }
}

describe("A tile finer than maxNativeZoom", () => {
    let layer;

    beforeEach(() => {
        layer = new XYZ("tiles", { maxNativeZoom: 1 });
        layer.loadMaterial = vi.fn();
    });

    test("waits for the native tile, then is ready with its texture", () => {
        const [root, native, , fine] = createBranch(layer, 4);

        load(root, "root");
        layer.applyMaterial(fine);

        expect(fine.isReady).toBe(false);
        expect(fine.texture).toBe("root");
        expect(layer.loadMaterial.mock.calls.map((c) => c[0])).toEqual([native]);

        load(native, "native");

        expect(layer.applyMaterial(fine)).toEqual([0, 0, 0.25, 0.25]);
        expect(fine.isReady).toBe(true);
        expect(fine.textureExists).toBe(false);
        expect(fine.texture).toBe("native");
        expect(layer.loadMaterial).toHaveBeenCalledTimes(1);
    });

    test("is ready with a coarser texture when there is no native tile", () => {
        const [root, native, fine] = createBranch(layer, 3);

        load(root, "root");
        load(native, null);

        expect(layer.applyMaterial(fine)).toEqual([0, 0, 0.25, 0.25]);
        expect(fine.isReady).toBe(true);
        expect(fine.texture).toBe("root");
    });

    test("waits while a coarser tile is not loaded", () => {
        const [root, native, fine] = createBranch(layer, 3);

        load(native, "native");
        layer.applyMaterial(fine);

        expect(fine.isReady).toBe(false);
        expect(layer.loadMaterial.mock.calls.map((c) => c[0])).toEqual([root]);
    });
});

test("a tile of maxNativeZoom loads its own texture", () => {
    const layer = new XYZ("tiles", { maxNativeZoom: 1 });
    layer.loadMaterial = vi.fn();
    const [root, native] = createBranch(layer, 2);

    load(root, "root");
    layer.applyMaterial(native);

    expect(native.isReady).toBe(false);
    expect(layer.loadMaterial.mock.calls.map((c) => c[0])).toEqual([native]);
});
