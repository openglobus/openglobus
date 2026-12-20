import { Plane } from "../../src/math/Plane";
import { Vec3 } from "../../src/math/Vec3";
import { Line3 } from "../../src/math/Line3";

describe("Plane.getProjectionPoint", () => {
    test("lands on the plane when the normal is not unit length", () => {
        const plane = new Plane(new Vec3(0, 0, 1), new Vec3(0, 0, 2));
        const vh = new Vec3();

        const res = plane.getProjectionPoint(new Vec3(5, -3, 4), vh);

        expect([res.x, res.y, res.z]).toEqual([5, -3, 1]);
        expect([vh.x, vh.y, vh.z]).toEqual([0, 0, 3]);
    });

    test("lands on a plane built from three points", () => {
        const plane = Plane.fromPoints(new Vec3(0, 0, 2), new Vec3(3, 0, 2), new Vec3(0, 3, 2));

        const res = plane.getProjectionPoint(new Vec3(1, 1, 7));

        expect(res.x).toBeCloseTo(1, 12);
        expect(res.y).toBeCloseTo(1, 12);
        expect(res.z).toBeCloseTo(2, 12);
    });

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

    test("works for a plane built from three points", () => {
        const plane = Plane.fromPoints(new Vec3(0, 0, 1), new Vec3(2, 0, 1), new Vec3(0, 1, 1));

        expect(plane.distance(new Vec3(5, -3, 4))).toBe(3);
    });
});

describe("Plane.getIntersection", () => {
    const DISJOINT = 0;
    const COINCIDE = 1;
    const INTERSECT = 2;

    test("finds the line where two planes from small triangles cross", () => {
        // fromPoints keeps the cross product as the normal, so these normals are 1e-6 long
        const xy = Plane.fromPoints(new Vec3(0, 0, 0), new Vec3(1e-3, 0, 0), new Vec3(0, 1e-3, 0));
        const yz = Plane.fromPoints(new Vec3(0, 0, 0), new Vec3(0, 1e-3, 0), new Vec3(0, 0, 1e-3));
        const line = new Line3();

        expect(xy.getIntersection(xy, yz, line)).toBe(INTERSECT);
        const dir = line.p1.sub(line.p0).normalize();
        expect(Math.abs(dir.y)).toBeCloseTo(1, 12);
        expect(line.p0.x).toBeCloseTo(0, 12);
        expect(line.p0.z).toBeCloseTo(0, 12);
    });

    test("tells parallel planes apart from coinciding ones", () => {
        const n = new Vec3(1, 1, 1);
        const a = new Plane(new Vec3(1, 0, 0), n);
        const same = new Plane(new Vec3(0.1, 0.7, 0.2), n);
        const shifted = new Plane(new Vec3(2, 0, 0), n);
        const line = new Line3();

        expect(a.getIntersection(a, same, line)).toBe(COINCIDE);
        expect(a.getIntersection(a, shifted, line)).toBe(DISJOINT);
    });

    test("does not intersect a plane from three collinear points", () => {
        // the cross product of collinear points is zero, so this plane has no normal
        const flat = Plane.fromPoints(new Vec3(0, 0, 0), new Vec3(1, 1, 1), new Vec3(2, 2, 2));
        const xy = new Plane(new Vec3(0, 0, 0), new Vec3(0, 0, 1));
        const line = new Line3();

        expect(flat.getIntersection(flat, xy, line)).not.toBe(INTERSECT);
        expect(line.p0.x).not.toBeNaN();
        expect(line.p1.x).not.toBeNaN();
    });

    test("keeps parallel planes 1 m apart disjoint when their points are far apart", () => {
        const n = new Vec3(0, 0, 1);
        const a = new Plane(new Vec3(0, 0, 0), n);
        const b = new Plane(new Vec3(200000, 0, 1), n);
        const line = new Line3();

        expect(a.getIntersection(a, b, line)).toBe(DISJOINT);
        expect(a.getIntersection(a, new Plane(new Vec3(200000, 0, 0), n), line)).toBe(COINCIDE);
    });

    test("still intersects unit-normal planes", () => {
        const a = new Plane(new Vec3(0, 0, 3), new Vec3(0, 0, 1));
        const b = new Plane(new Vec3(2, 0, 0), new Vec3(1, 0, 0));
        const line = new Line3();

        expect(a.getIntersection(a, b, line)).toBe(INTERSECT);
        expect(line.p0.x).toBeCloseTo(2, 12);
        expect(line.p0.z).toBeCloseTo(3, 12);
    });
});
