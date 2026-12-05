import { Plane } from "../../src/math/Plane";
import { Vec3 } from "../../src/math/Vec3";

describe("Plane.getProjectionPoint", () => {
    test("leaves the plane unchanged, so repeated projections agree", () => {
        const plane = new Plane(new Vec3(0, 0, 0), new Vec3(0, 1, 0));
        const p = new Vec3(3, 2, -1);

        const first = plane.getProjectionPoint(p);
        const second = plane.getProjectionPoint(p);

        expect([first.x, first.y, first.z]).toEqual([3, 0, -1]);
        expect([second.x, second.y, second.z]).toEqual([3, 0, -1]);
        expect([plane.n.x, plane.n.y, plane.n.z]).toEqual([0, 1, 0]);
    });

    test("writes the offset into vh without changing the plane", () => {
        const plane = new Plane(new Vec3(0, 1, 0), new Vec3(0, 1, 0));
        const vh = new Vec3();

        const res = plane.getProjectionPoint(new Vec3(1, 4, 2), vh);

        expect([res.x, res.y, res.z]).toEqual([1, 1, 2]);
        expect([vh.x, vh.y, vh.z]).toEqual([0, 3, 0]);
        expect([plane.n.x, plane.n.y, plane.n.z]).toEqual([0, 1, 0]);
    });
});

describe("Plane.distance", () => {
    test("is zero for a point on a plane that does not pass through the origin", () => {
        const plane = new Plane(new Vec3(0, 5, 0), new Vec3(0, 1, 0));

        expect(plane.distance(new Vec3(0, 5, 0))).toBe(0);
        expect(plane.distance(new Vec3(3, 8, 1))).toBe(3);
        expect(plane.distance(new Vec3(-2, 1, 4))).toBe(4);
    });

    test("does not depend on the length of the normal", () => {
        const plane = Plane.fromPoints(new Vec3(0, 0, 1), new Vec3(2, 0, 1), new Vec3(0, 1, 1));

        expect(plane.distance(new Vec3(5, -3, 4))).toBe(3);
    });
});
