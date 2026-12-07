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
