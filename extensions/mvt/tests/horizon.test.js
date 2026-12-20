import { describe, expect, test } from "vitest";
import { getHorizonDip, getHorizonMargin } from "../src/labels/horizon";

const RAD = Math.PI / 180;

const VIEW_ANGLE = 47;

// Angle under the horizon a point of flat ground is seen at: the camera looks lookDown under the horizon,
// the point is the given screen heights farther than the view center
function flatAngle(lookDown, heights) {
    const cameraHeight = 1;
    const centerDistance = cameraHeight / Math.sin(lookDown),
        centerGround = cameraHeight / Math.tan(lookDown);
    const screenHeight = 2 * centerDistance * Math.tan(VIEW_ANGLE * RAD * 0.5);
    return Math.atan2(cameraHeight, centerGround + heights * screenHeight);
}

describe("getHorizonMargin", () => {
    test("is the angle flat ground two screen heights from the view center is seen at", () => {
        for (const pitch of [50, 60, 70, 80]) {
            const lookDown = (90 - pitch) * RAD;
            expect(getHorizonMargin(lookDown, 0, VIEW_ANGLE, 2)).toBeCloseTo(flatAngle(lookDown, 2), 10);
        }
        expect(getHorizonMargin(20 * RAD, 0, VIEW_ANGLE, 3)).toBeCloseTo(flatAngle(20 * RAD, 3), 10);
    });

    test("is measured from the horizon of the planet", () => {
        // The same view center under the horizon, whatever the camera height is
        const dip = 4 * RAD;
        expect(getHorizonMargin(20 * RAD + dip, dip, VIEW_ANGLE, 2)).toBeCloseTo(
            getHorizonMargin(20 * RAD, 0, VIEW_ANGLE, 2),
            10
        );
    });

    test("hides nothing when the camera isn't tilted", () => {
        expect(getHorizonMargin(90 * RAD, 0, VIEW_ANGLE, 2)).toBe(0);
        expect(getHorizonMargin(65 * RAD, 0, VIEW_ANGLE, 2)).toBe(0);
        // A planet seen from far away has its horizon on the screen without a tilt
        expect(getHorizonMargin(90 * RAD, 67 * RAD, VIEW_ANGLE, 2)).toBe(0);
    });

    test("comes with the tilt without a jump", () => {
        let prev = 0;
        for (let pitch = 29; pitch <= 90; pitch += 0.5) {
            const margin = getHorizonMargin((90 - pitch) * RAD, 0, VIEW_ANGLE, 2);
            expect(Math.abs(margin - prev)).toBeLessThan(1 * RAD);
            prev = margin;
        }
        expect(getHorizonMargin(50 * RAD, 0, VIEW_ANGLE, 2)).toBeLessThan(flatAngle(50 * RAD, 2));
        expect(getHorizonMargin(50 * RAD, 0, VIEW_ANGLE, 2)).toBeGreaterThan(0);
    });

    test("keeps a strip under the horizon when the camera looks at it or over it", () => {
        const strip = getHorizonMargin(8 * RAD, 0, VIEW_ANGLE, 2);

        expect(strip).toBeGreaterThan(2.5 * RAD);
        expect(getHorizonMargin(3 * RAD, 0, VIEW_ANGLE, 2)).toBe(strip);
        expect(getHorizonMargin(0, 0, VIEW_ANGLE, 2)).toBe(strip);
        expect(getHorizonMargin(-20 * RAD, 0, VIEW_ANGLE, 2)).toBe(strip);
        // The horizon of a high camera is far under its horizontal plane
        expect(getHorizonMargin(10 * RAD, 20 * RAD, VIEW_ANGLE, 2)).toBe(strip);
    });

    test("a distance may be closer than the view center", () => {
        const lookDown = 30 * RAD;
        const at = (d) => getHorizonMargin(lookDown, 0, VIEW_ANGLE, d);

        // The center itself is seen 30 degrees under the horizon
        expect(at(0)).toBeCloseTo(lookDown, 10);
        expect(at(-0.2)).toBeGreaterThan(at(0));
        expect(at(-0.2)).toBeCloseTo(flatAngle(lookDown, -0.2), 10);
        expect(at(1)).toBeLessThan(at(0));
        // Never behind the camera
        expect(at(-100)).toBeLessThanOrEqual(Math.PI / 2);
    });

    test("a longer distance hides less, an infinite one nothing", () => {
        const lookDown = 20 * RAD;
        expect(getHorizonMargin(lookDown, 0, VIEW_ANGLE, 4)).toBeLessThan(getHorizonMargin(lookDown, 0, VIEW_ANGLE, 2));
        expect(getHorizonMargin(lookDown, 0, VIEW_ANGLE, Infinity)).toBe(0);
        expect(getHorizonMargin(lookDown, 0, VIEW_ANGLE, NaN)).toBe(0);
    });
});

describe("getHorizonDip", () => {
    test("is the angle to the tangent of the planet", () => {
        const radius = 6378137;
        expect(getHorizonDip(0, radius)).toBe(0);
        expect(getHorizonDip(-100, radius)).toBe(0);
        // Small heights: sqrt(2h / R)
        expect(getHorizonDip(5000, radius)).toBeCloseTo(Math.sqrt(10000 / radius), 4);
        // A planet radius away the planet is 60 degrees wide
        expect(getHorizonDip(radius, radius)).toBeCloseTo(60 * RAD, 10);
    });
});
