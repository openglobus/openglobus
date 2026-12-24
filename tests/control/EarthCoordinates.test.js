import { EarthCoordinates } from "../../src/control/EarthCoordinates";
import { createEvents } from "../../src/Events";
import { LonLat } from "../../src/LonLat";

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

test.each([
    [12.5, -73.5, "12°30'0\"", "73°30'0\""],
    [-33.8688, 151.2093, "33°52'8\"", "151°12'33\""],
    [12.9999, -73.9999, "13°0'0\"", "74°0'0\""],
    [59.9999, 179.99999, "60°0'0\"", "180°0'0\""],
    [0, 0, "0°0'0\"", "0°0'0\""]
])("shows %s, %s in degrees, minutes and seconds", (lat, lon, latText, lonText) => {
    const control = new EarthCoordinates();
    for (const el of ["_latSideEl", "_lonSideEl", "_latValEl", "_lonValEl"]) {
        control[el] = document.createElement("div");
    }

    control._SHOW_DEGREE(new LonLat(lon, lat));

    expect(control._latValEl.textContent).toBe(latText);
    expect(control._lonValEl.textContent).toBe(lonText);
});
