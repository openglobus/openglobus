import { Entity } from "../src/entity/Entity";
import { EntityCollection } from "../src/entity/EntityCollection";
import { Layer } from "../src/layer/Layer";
import { Vector } from "../src/layer/Vector";
import { EmptyTerrain } from "../src/terrain/EmptyTerrain";
import { GlobusTerrain } from "../src/terrain/GlobusTerrain";
import { RgbTerrain } from "../src/terrain/RgbTerrain";

describe.each([
    ["Layer", (name) => new Layer(name), "noname"],
    ["Vector", (name) => new Vector(name), "noname"],
    ["EmptyTerrain", (name) => new EmptyTerrain({ name }), "empty"],
    ["GlobusTerrain", (name) => new GlobusTerrain(name), "openglobus"],
    ["RgbTerrain", (name) => new RgbTerrain(name), "RgbTerrain"]
])("%s name", (_, create, defaultName) => {
    test("comes from the constructor", () => {
        expect(create("first").name).toBe("first");
        expect(create().name).toBe(defaultName);
    });

    test("triggers changename only when it changes", () => {
        const obj = create("first");
        const names = [];
        obj.events.on("changename", (e) => {
            expect(e).toBe(obj);
            names.push(e.name);
        });

        obj.name = "first";
        expect(names).toEqual([]);

        obj.name = "second";
        expect(obj.name).toBe("second");
        expect(names).toEqual(["second"]);
    });
});

test("GlobusTerrain.setName triggers changename", () => {
    const terrain = new GlobusTerrain("first");
    const callback = vi.fn();
    terrain.events.on("changename", callback);
    terrain.setName("second");
    expect(callback).toHaveBeenCalledTimes(1);
});

describe("Entity name", () => {
    test("changes without a layer and a collection", () => {
        const entity = new Entity({ name: "first" });
        entity.name = "second";
        expect(entity.name).toBe("second");
    });

    test.each([
        ["Vector", () => new Vector("layer")],
        ["EntityCollection", () => new EntityCollection()]
    ])("triggers entitychangename of %s", (_, create) => {
        const owner = create();
        const child = new Entity({ name: "child" });
        const entity = new Entity({ name: "parent" });
        entity.appendChild(child);
        owner.add(entity);

        const renamed = [];
        const changename = vi.fn();
        owner.events.on("entitychangename", (e) => renamed.push(e));
        owner.events.on("changename", changename);

        entity.name = "parent";
        expect(renamed).toEqual([]);

        entity.name = "new parent";
        child.name = "new child";
        expect(renamed.length).toBe(2);
        expect(renamed[0]).toBe(entity);
        expect(renamed[1]).toBe(child);
        expect(changename).not.toHaveBeenCalled();

        owner.removeEntity(entity);
        entity.name = "removed";
        expect(renamed.length).toBe(2);
    });
});
