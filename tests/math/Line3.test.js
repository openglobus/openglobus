import { Line3 } from "../../src/math/Line3";
import { Vec3 } from "../../src/math/Vec3";

describe("Line3.getNearestDistancePoint", () => {
    test("finds the projection onto a segment", () => {
        const line = new Line3(new Vec3(0, 0, 0), new Vec3(10, 0, 0));
        const res = new Vec3();

        expect(line.getNearestDistancePoint(new Vec3(4, 3, 0), res)).toBe(true);
        expect(res).toMatchObject({ x: 4, y: 0, z: 0 });

        expect(line.getNearestDistancePoint(new Vec3(-2, 3, 0), res)).toBe(false);
        expect(res).toMatchObject({ x: -2, y: 0, z: 0 });
    });

    test("returns the segment's only point when both ends are the same", () => {
        const line = new Line3(new Vec3(1, 2, 3), new Vec3(1, 2, 3));
        const res = new Vec3();

        expect(line.getNearestDistancePoint(new Vec3(4, 6, 3), res)).toBe(true);
        expect(res).toMatchObject({ x: 1, y: 2, z: 3 });
    });
});
