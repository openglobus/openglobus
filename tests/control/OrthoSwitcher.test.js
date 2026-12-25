import { createEvents } from "../../src/Events";
import { OrthoSwitcher } from "../../src/control/OrthoSwitcher";

function createSwitcher(isOrthographic) {
    const camera = { isOrthographic, setTerrainCollisionActivity: vi.fn() };
    const renderer = {
        activeCamera: camera,
        events: createEvents(["projchanged"]),
        topLeftContainer: () => document.createElement("div"),
        setOrthographicProjection(isOrtho) {
            camera.isOrthographic = isOrtho;
            renderer.events.dispatch(renderer.events.projchanged, camera);
        }
    };
    const switcher = new OrthoSwitcher();
    switcher.renderer = renderer;
    switcher.planet = { camera };
    switcher.oninit();
    return { switcher, camera, renderer };
}

test("terrain collision is off in the orthographic mode", () => {
    const { switcher, camera, renderer } = createSwitcher(false);
    expect(camera.setTerrainCollisionActivity).not.toHaveBeenCalled();

    switcher._onToggle(true);
    expect(camera.setTerrainCollisionActivity).toHaveBeenLastCalledWith(false);

    renderer.setOrthographicProjection(false);
    expect(camera.setTerrainCollisionActivity).toHaveBeenLastCalledWith(true);
});

test("terrain collision is off when the control is added in the orthographic mode", () => {
    const { camera } = createSwitcher(true);
    expect(camera.setTerrainCollisionActivity).toHaveBeenCalledWith(false);
});

test("the switcher works with no planet", () => {
    const { switcher, camera } = createSwitcher(false);
    switcher.planet = null;
    switcher._onToggle(true);
    expect(switcher._toggleBtn.isActive).toBe(true);
    expect(camera.setTerrainCollisionActivity).not.toHaveBeenCalled();
});
