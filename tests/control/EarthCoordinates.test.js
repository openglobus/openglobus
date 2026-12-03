import { EarthCoordinates } from "../../src/control/EarthCoordinates";
import { createEvents } from "../../src/Events";

test("remove detaches the camera listeners", () => {
    const renderer = {
        controls: {},
        isInitialized: () => true,
        bottomRightContainer: () => document.createElement("div"),
        getInnerContainer: () => document.createElement("div"),
        events: createEvents(["mousemove", "mousestop"])
    };
    const control = new EarthCoordinates();
    control.planet = { camera: { events: createEvents(["moveend"]) } };
    control.addTo(renderer);

    const moveend = control.planet.camera.events.moveend;
    expect(moveend.handlers.length).toBe(2);

    control.remove();

    expect(moveend.handlers.length).toBe(0);
});
