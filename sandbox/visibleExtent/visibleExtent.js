import { CanvasTiles, Extent, Globe, LonLat, OpenStreetMap } from "../../lib/og.es.js";

const EXTENTS = {
    europe: new Extent(new LonLat(-10, 35), new LonLat(30, 60)),
    antimeridian: new Extent(new LonLat(160, -30), new LonLat(200, 10)),
    "north pole": new Extent(new LonLat(-180, 80), new LonLat(180, 90)),
    none: null
};

const grid = new CanvasTiles("grid", {
    isBaseLayer: false,
    drawTile: (material, applyCanvas) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(255, 140, 0, 0.55)";
        ctx.fillRect(0, 0, 256, 256);
        ctx.strokeStyle = "black";
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, 256, 256);
        applyCanvas(canvas);
    }
});

const globe = new Globe({
    target: "globus",
    name: "Earth",
    layers: [new OpenStreetMap(), grid]
});

const { exports: visibleExtent } = await globe.extensions.load(
    "https://cdn.jsdelivr.net/npm/@openglobus/ext-visible-extent/dist/index.js"
);

window.visibleExtent = visibleExtent;

const panel = document.getElementById("panel");
for (const name in EXTENTS) {
    const label = document.createElement("label");
    label.innerHTML = `<input type="radio" name="extent" value="${name}"> ${name}`;
    label.firstChild.onchange = () => {
        visibleExtent.set(grid, EXTENTS[name]);
        if (EXTENTS[name]) globe.planet.flyExtent(EXTENTS[name]);
    };
    panel.appendChild(label);
}
panel.querySelector("input").click();
