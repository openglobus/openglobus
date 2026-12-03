import { ExtensionHost } from "../../src/extensions/ExtensionHost";
import { defineExtension } from "../../src/extensions/registry";
import { Planet } from "../../src/scene/Planet";
import { Ray } from "../../src/math/Ray";
import { Vec3 } from "../../src/math/Vec3";

// The same as extensions/raycast-picking, an extension patches a planet method in plain code
const raycast = defineExtension({
    id: "demo.raycast-picking",
    extensionApi: "^1",
    activate(host) {
        for (const planet of Object.values(host.renderer.scenes)) {
            planet.getDistanceFromPixel = function (px) {
                const t = this.getRayDistanceTerrain(this.renderer.activeCamera.getRay(px.x, px.y));
                return t !== Infinity ? t : this.getDistanceFromPixelEllipsoid(px) || 0;
            };
        }
    },
    deactivate(host) {
        for (const planet of Object.values(host.renderer.scenes)) {
            delete planet.getDistanceFromPixel;
        }
    }
});

test("terrain pixel helpers go through the patched getDistanceFromPixel, removing restores it", async () => {
    const planet = new Planet();
    const eye = new Vec3(planet.ellipsoid.equatorialSize + 1000, 0, 0);
    const getRay = () => new Ray(eye, new Vec3(-1, 0, 0));
    const depthDistance = vi.fn(() => 1000);

    planet.camera = { getRay };
    planet.renderer = {
        scenes: { earth: planet },
        activeCamera: { getRay },
        events: { mouseState: { x: 0, y: 0 } },
        getDistanceFromPixel: depthDistance
    };
    planet.getRayDistanceTerrain = () => 900;

    const host = new ExtensionHost(planet.renderer);
    host.init();
    await host.add(raycast);

    expect(planet.getCartesianFromPixelTerrain({ x: 0, y: 0 }).x).toBeCloseTo(planet.ellipsoid.equatorialSize + 100);
    expect(planet.getLonLatFromPixelTerrain({ x: 0, y: 0 }).height).toBeCloseTo(100);
    expect(planet.getCartesianFromMouseTerrain().x).toBeCloseTo(planet.ellipsoid.equatorialSize + 100);
    expect(depthDistance).not.toHaveBeenCalled();

    await host.remove("demo.raycast-picking");
    expect(Object.hasOwn(planet, "getDistanceFromPixel")).toBe(false);
    expect(planet.getLonLatFromPixelTerrain({ x: 0, y: 0 }).height).toBeCloseTo(0);
    expect(depthDistance).toHaveBeenCalled();
});
