import { CanvasTiles, EquiangularCubeQuadTreeStrategy, Globe, moon, control } from "../../lib/og.es.js";
import craters from "./extension.js";

const ground = new CanvasTiles("Ground", {
    isBaseLayer: true,
    drawTile: (material, applyCanvas) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#9a958d";
        ctx.fillRect(0, 0, 16, 16);
        applyCanvas(canvas);
    }
});

const globe = new Globe({
    target: "earth",
    name: "Moon",
    ellipsoid: moon,
    quadTreeStrategyPrototype: EquiangularCubeQuadTreeStrategy,
    layers: [ground],
    atmosphereEnabled: false,
    nightTextureSrc: null,
    specularTextureSrc: null,
    viewExtent: [-15, -15, 15, 15]
});

// No sky on the Moon
globe.renderer.controls.SimpleSkyBackground.deactivate();
globe.planet.addControl(new control.ToggleWireframe());

// The extension only gives the terrain class
const { exports } = await globe.extensions.add(craters);
globe.planet.setTerrain(new exports.CratersTerrain("Craters", { count: 20000 }));

window.globe = globe;
