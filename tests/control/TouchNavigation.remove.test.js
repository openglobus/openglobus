import { TouchNavigation } from "../../src/control/TouchNavigation";
import { createEvents } from "../../src/Events";
import { Planet } from "../../src/scene/Planet";

const EVENTS = ["touchstart", "touchend", "doubletouch", "touchcancel", "touchmove", "predraw"];

function createControl() {
    const planet = new Planet();
    planet._normalMapCreator = { lock: vi.fn(), free: vi.fn() };

    const renderer = {
        controls: {},
        controlsBag: {},
        events: createEvents(EVENTS),
        isInitialized: () => true
    };

    const control = new TouchNavigation();
    control.planet = planet;
    control.addTo(renderer);

    return { control, planet, renderer };
}

const countHandlers = (renderer) => EVENTS.map((name) => renderer.events[name].handlers.length);

test("a frame drawn after the control is removed does not throw", () => {
    const { control, renderer } = createControl();

    control.remove();

    expect(() => renderer.events.dispatch(renderer.events.predraw)).not.toThrow();
    expect(countHandlers(renderer)).toEqual([0, 0, 0, 0, 0, 0]);
});

test("the control works again after it is added back", () => {
    const { control, renderer } = createControl();

    control.remove();
    control.addTo(renderer);

    expect(countHandlers(renderer)).toEqual([1, 1, 1, 1, 1, 1]);
});

test("removing the control during the inertia unlocks the tiles", () => {
    const { control, planet } = createControl();

    control.scaleRot = 1;
    control.setLock(true);
    expect(planet.layerLock.isLocked()).toBe(true);

    control.remove();

    expect(planet.layerLock.isLocked()).toBe(false);
    expect(planet.terrainLock.isLocked()).toBe(false);
    expect(planet._normalMapCreator.free).toHaveBeenCalled();
});

test("a control that was never added can be removed", () => {
    expect(() => new TouchNavigation().remove()).not.toThrow();
});
