import { Object3d } from "../../src/Object3d.ts";

const FACE = "f 1 2 3\n";

async function read(text) {
    const [object3d] = await Object3d.readFileObj({ name: "test.obj", stream: () => new Response(text).body });
    return object3d;
}

describe("objParser", () => {
    test("reads vertices with positions only", async () => {
        const object3d = await read("v 0 0 0\nv 1 0 0\nv 0 1 0\n" + FACE);

        expect(object3d.vertices).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    });

    test("keeps vertex colors out of the positions", async () => {
        const object3d = await read("v 0 0 0 0.8 0.2 0.1\nv 1 0 0 0.8 0.2 0.1\nv 0 1 0 0.8 0.2 0.1\n" + FACE);

        expect(object3d.vertices).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
        expect(object3d.numVertices).toBe(3);
    });

    test("keeps the w coordinate out of the positions", async () => {
        const object3d = await read("v 0 0 0 1.0\nv 1 0 0 1.0\nv 0 1 0 1.0\n" + FACE);

        expect(object3d.vertices).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    });
});
