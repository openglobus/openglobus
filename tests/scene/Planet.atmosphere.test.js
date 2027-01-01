import { LonLat } from "../../src/LonLat";
import { Vec3 } from "../../src/math/Vec3";
import { Planet } from "../../src/scene/Planet";

function expectOpacityParameters(actual, expected) {
    expected.forEach((value, index) => {
        expect(actual[index]).toBeCloseTo(value);
    });
}

test("atmosphere opacity parameters interpolate linearly with camera altitude", () => {
    const planet = new Planet();

    planet.camera.maxAltitude = 3500000;
    planet.atmosphereMaxOpacity = 1.2;
    planet.atmosphereMinOpacity = 0.5;
    planet.atmosphereOpacityCurveShift = 2.0;

    planet.camera.getHeight = () => 1500000;
    planet._updateAtmosphereMaxMinOpacity();
    expectOpacityParameters(planet._atmosphereCurrentMaxMinOpacity, [1.2, 0.1, 0.0]);

    planet.camera.getHeight = () => 2500000;
    planet._updateAtmosphereMaxMinOpacity();
    expectOpacityParameters(planet._atmosphereCurrentMaxMinOpacity, [1.2, 0.3, 1.0]);

    planet.camera.getHeight = () => 3500000;
    planet._updateAtmosphereMaxMinOpacity();
    expectOpacityParameters(planet._atmosphereCurrentMaxMinOpacity, [1.2, 0.5, 2.0]);
});

test("sky background is hidden only when the ground fills the screen", () => {
    const planet = new Planet();
    const camera = planet.camera;
    const isHidden = () => planet._atmosphere._isBackgroundHidden(camera);

    camera.setLonLat(new LonLat(5, 52, 3000));
    camera.update();
    expect(isHidden()).toBe(true);

    camera.isOrthographic = true;
    expect(isHidden()).toBe(false);
    camera.isOrthographic = false;

    // To the horizon
    camera.setLonLat(new LonLat(5, 52, 3000), new LonLat(5, 53, 0));
    camera.update();
    expect(isHidden()).toBe(false);

    // The planet is smaller than the screen
    camera.setLonLat(new LonLat(5, 52, 20000000));
    camera.update();
    expect(isHidden()).toBe(false);

    // The planet is smaller than the discard depth
    const parameters = planet._atmosphere.parameters;
    planet._atmosphere.setParameters({ ...parameters, BOTTOM_RADIUS: 200000, EQUATORIAL_RADIUS: 200000 });
    camera.setViewAngle(10);
    camera.set(new Vec3(201000, 0, 0), new Vec3());
    camera.update();
    expect(isHidden()).toBe(false);
});
