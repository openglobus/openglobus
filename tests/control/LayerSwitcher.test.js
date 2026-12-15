import { LayerSwitcher } from "../../src/control/LayerSwitcher";
import { Layer } from "../../src/layer/Layer";
import { EmptyTerrain } from "../../src/terrain/EmptyTerrain";

function addTerrain(terrain) {
    const control = new LayerSwitcher();
    const setTerrain = vi.fn();
    control.planet = { terrain: null, setTerrain };
    control.$terrains = document.createElement("div");
    control.addTerrain(terrain);

    return { button: control.$terrains.querySelector("button"), setTerrain };
}

test("a double click on a terrain button flies to the terrain extent", () => {
    const terrain = new EmptyTerrain();
    const flyExtent = vi.spyOn(terrain, "flyExtent").mockImplementation(() => {});
    const { button } = addTerrain(terrain);

    button.dispatchEvent(new MouseEvent("dblclick"));

    expect(flyExtent).toHaveBeenCalledTimes(1);
});

test("a click on a terrain button activates it and does not fly", () => {
    const terrain = new EmptyTerrain();
    const flyExtent = vi.spyOn(terrain, "flyExtent").mockImplementation(() => {});
    const { button, setTerrain } = addTerrain(terrain);

    button.dispatchEvent(new MouseEvent("click"));

    expect(setTerrain).toHaveBeenCalledWith(terrain);
    expect(flyExtent).not.toHaveBeenCalled();
});

describe.each([
    ["terrain", (name) => new EmptyTerrain({ name }), "addTerrain", "removeTerrain"],
    ["layer", (name) => new Layer(name), "addLayer", "removeLayer"]
])("a %s button", (_, create, add, remove) => {
    test("follows the name until it is removed", () => {
        const control = new LayerSwitcher();
        control.planet = { terrain: null };
        control.$terrains = control.$overlays = document.createElement("div");

        const model = create("First name");
        control[add](model);

        const button = control.$terrains.querySelector("button");
        const label = button.querySelector(".og-layerSwitcher__name");
        expect([button.title, label.textContent]).toEqual(["First name", "First name"]);

        model.name = "Second name";
        expect([button.title, label.textContent]).toEqual(["Second name", "Second name"]);

        control[remove](model);
        model.name = "Third name";
        expect([button.title, label.textContent]).toEqual(["Second name", "Second name"]);
    });
});
