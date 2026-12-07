import { defineExtension } from "../../lib/og.es.js";

// Terrain picking by a ray against the rendered segments instead of the depth buffer
function getDistanceFromPixel(px) {
    const ray = this.renderer.activeCamera.getRay(px.x, px.y);
    const t = this.getRayDistanceTerrain(ray);
    return t !== Infinity ? t : this.getDistanceFromPixelEllipsoid(px) || 0;
}

export default defineExtension({
    id: "demo.raycast-picking",
    version: "1.0.0",
    extensionApi: "^1",

    activate(host) {
        const planet = host.globe?.planet;
        if (planet) {
            planet.getDistanceFromPixel = getDistanceFromPixel;
        }
    },

    deactivate(host) {
        const planet = host.globe?.planet;
        if (planet) {
            // Back to Planet.prototype.getDistanceFromPixel
            delete planet.getDistanceFromPixel;
        }
    }
});
