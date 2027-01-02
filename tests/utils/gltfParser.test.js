import { Gltf } from "../../src/utils/gltf/gltfParser";
import { GeoObject } from "../../src/entity/geoObject/GeoObject";
import { LINEAR, srgbToLinear } from "../../src/utils/colorSpace";

function triangle(baseColorFactor) {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    return {
        bin: [positions.buffer],
        gltf: {
            asset: { version: "2.0" },
            scenes: [{ nodes: [0] }],
            nodes: [{ mesh: 0 }],
            meshes: [{ name: "Triangle", primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
            materials: [{ name: "paint", pbrMetallicRoughness: { baseColorFactor } }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
            bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
            buffers: [{ byteLength: positions.byteLength }]
        }
    };
}

describe("Gltf", () => {
    test("keeps the base color as authored and marks it linear", () => {
        const factor = [0.8, 0.22, 0.018, 0.5];
        const [object3d] = new Gltf(triangle(factor)).getObjects3d();

        expect(Array.from(object3d.color)).toEqual(Array.from(new Float32Array(factor)));
        expect(object3d.colorSpace).toBe(LINEAR);
    });

    test("renders the authored base color, so a geo object does not darken it twice", () => {
        const factor = [0.8, 0.22, 0.018, 0.5];
        const [object3d] = new Gltf(triangle(factor)).getObjects3d();
        const color = new GeoObject({ object3d })._color;

        // GeoObjectHandler uploads srgbToLinear of the geo object color
        expect(srgbToLinear(color.x)).toBeCloseTo(factor[0], 5);
        expect(srgbToLinear(color.y)).toBeCloseTo(factor[1], 5);
        expect(srgbToLinear(color.z)).toBeCloseTo(factor[2], 5);
        expect(color.w).toBeCloseTo(factor[3], 5);
    });

    test("keeps the texture coordinates of the accessor 0", () => {
        const texCoords = new Float32Array([0, 0, 1, 0, 0, 1]);
        const data = triangle([1, 1, 1, 1]);

        // The texture coordinates go first, the positions after them
        data.bin.unshift(texCoords.buffer);
        data.gltf.buffers.unshift({ byteLength: texCoords.byteLength });
        data.gltf.bufferViews = [
            { buffer: 0, byteLength: texCoords.byteLength },
            { buffer: 1, byteLength: data.bin[1].byteLength }
        ];
        data.gltf.accessors[0].bufferView = 1;
        data.gltf.accessors.unshift({ bufferView: 0, componentType: 5126, count: 3, type: "VEC2" });
        data.gltf.meshes[0].primitives[0].attributes = { TEXCOORD_0: 0, POSITION: 1 };

        const [primitive] = new Gltf(data).meshes[0].primitives;

        expect(Array.from(primitive.texCoords)).toEqual(Array.from(texCoords));
        expect(Array.from(primitive.vertices)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    });

    test.each([
        ["full transmission", undefined, { transmissionFactor: 1 }, 0.05],
        ["partial transmission", [1, 1, 1, 1], { transmissionFactor: 0.5 }, 0.525],
        ["an authored opacity that is lower", [1, 1, 1, 0.02], { transmissionFactor: 1 }, 0.02],
        ["the default transmission", [1, 1, 1, 1], {}, 1],
        ["a transmission texture", [1, 1, 1, 1], { transmissionFactor: 1, transmissionTexture: { index: 0 } }, 1]
    ])("opacity of glass with %s", (name, factor, transmission, opacity) => {
        const data = triangle(factor);
        data.gltf.materials[0].extensions = { KHR_materials_transmission: transmission };
        const [object3d] = new Gltf(data).getObjects3d();

        expect(new GeoObject({ object3d }).getOpacity()).toBeCloseTo(opacity, 5);
    });

    test("makes a batch of a model with several parts, a model of one part stays instanced", () => {
        const data = triangle([1, 1, 1, 1]);

        // A house with a door, and a stone beside it
        data.gltf.scenes = [{ nodes: [0, 2] }];
        data.gltf.nodes = [{ name: "house", mesh: 0, children: [1] }, { name: "door", mesh: 0 }, { name: "stone", mesh: 0 }];

        const [house, stone] = new Gltf(data).toEntities();
        const door = house.childEntities[0].childEntities.find((entity) => entity.name === "door");

        expect([house, door, stone].map((entity) => entity.batch)).toEqual([true, false, false]);
        expect(door.getBatchRoot()).toBe(house);
    });
});
