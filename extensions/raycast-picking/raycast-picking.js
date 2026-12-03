import { Globe, GlobusRgbTerrain, OpenStreetMap } from "../../lib/og.es.js";
import raycast from "./extension.js";

const globe = new Globe({
    target: "earth",
    terrain: new GlobusRgbTerrain(),
    layers: [new OpenStreetMap()],
    viewExtent: [7.55, 45.9, 7.75, 46.02]
});

const output = document.getElementById("output");

document.querySelectorAll("input[name=mode]").forEach((input) => {
    input.onchange = () => {
        if (input.value === "raycast") {
            globe.extensions.add(raycast);
        } else {
            globe.extensions.remove(raycast.id);
        }
    };
});

globe.renderer.events.on("mousemove", (e) => {
    const lonLat = globe.planet.getLonLatFromPixelTerrain(e);
    output.textContent = lonLat
        ? `lon ${lonLat.lon.toFixed(6)}, lat ${lonLat.lat.toFixed(6)}, height ${lonLat.height.toFixed(1)} m`
        : "-";
});

window.globe = globe;
