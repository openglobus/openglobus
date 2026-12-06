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
