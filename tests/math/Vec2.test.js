import { Vec2 } from "../../src/math/Vec2";

describe("Vec2.projToRay", () => {
    test("returns the point on the ray, not the offset from its origin", () => {
        const p = new Vec2(12, 8).projToRay(new Vec2(10, 5), new Vec2(1, 0));

        expect([p.x, p.y]).toEqual([12, 5]);
    });

    test("projects onto a diagonal ray", () => {
        const p = new Vec2(0, 4).projToRay(new Vec2(1, 1), new Vec2(1, 1));

        expect(p.x).toBeCloseTo(2);
        expect(p.y).toBeCloseTo(2);
    });
});

describe("Vec2 slerp", () => {
    test("interpolates the direction and leaves both vectors as they are", () => {
        const a = new Vec2(1, 0),
            b = new Vec2(0, 1);

        const res = a.slerp(b, 0.5);

        expect(res.x).toBeCloseTo(Math.SQRT1_2, 12);
        expect(res.y).toBeCloseTo(Math.SQRT1_2, 12);
        expect(a).toEqual(new Vec2(1, 0));
        expect(b).toEqual(new Vec2(0, 1));
    });
});

describe("Vec2.angle", () => {
    test("returns about 0 and PI, not NaN, for parallel and opposite vectors", () => {
        // a.dot(b) / sqrt(a.length2() * b.length2()) rounds to 1.0000000000000002 here
        expect(Vec2.angle(new Vec2(0.1, 0.5), new Vec2(0.3, 1.5))).toBeCloseTo(0, 15);
        expect(Vec2.angle(new Vec2(0.1, 0.5), new Vec2(-0.3, -1.5))).toBeCloseTo(Math.PI, 15);
    });

    test("returns the angle between other vectors", () => {
        expect(Vec2.angle(new Vec2(1, 0), new Vec2(0, 1))).toBeCloseTo(Math.PI / 2, 15);
        expect(Vec2.angle(new Vec2(0, 1), new Vec2(1, 0))).toBeCloseTo(Math.PI / 2, 15);
        expect(Vec2.angle(new Vec2(1, 0), new Vec2(1, 1))).toBeCloseTo(Math.PI / 4, 15);
        expect(Vec2.angle(new Vec2(2, 0), new Vec2(-1, 1))).toBeCloseTo((3 * Math.PI) / 4, 15);
    });
});
