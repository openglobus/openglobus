import { Sphere } from "../../src/bv/Sphere";
import { Vec3 } from "../../src/math/Vec3";

describe("Sphere.extend", () => {
    test("holds both spheres and is not larger than needed", () => {
        const sphere = new Sphere(1, new Vec3(0, 0, 0));
        sphere.extend(new Vec3(10, 0, 0), 3);

        expect(sphere.radius).toBeCloseTo(7, 10);
        expect(sphere.center.x).toBeCloseTo(6, 10);
    });

    test("does not change when the other one is inside", () => {
        const sphere = new Sphere(5, new Vec3(1, 2, 3));
        sphere.extend(new Vec3(2, 2, 3), 1);

        expect(sphere.radius).toBe(5);
        expect(sphere.center).toEqual(new Vec3(1, 2, 3));
    });

    test("becomes the other one when it is inside of it", () => {
        const sphere = new Sphere(1, new Vec3(1, 2, 3));
        sphere.extend(new Vec3(2, 2, 3), 5);

        expect(sphere.radius).toBe(5);
        expect(sphere.center).toEqual(new Vec3(2, 2, 3));
    });

    test("an empty sphere takes the first one", () => {
        const sphere = new Sphere(-Infinity);
        sphere.extend(new Vec3(1, 2, 3), 0);
        expect(sphere.radius).toBe(0);
        expect(sphere.center).toEqual(new Vec3(1, 2, 3));

        // the same point again
        sphere.extend(new Vec3(1, 2, 3), 0);
        expect(sphere.radius).toBe(0);
        expect(sphere.center).toEqual(new Vec3(1, 2, 3));
    });
});
