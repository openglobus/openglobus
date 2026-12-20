import { Line2 } from "../../src/math/Line2";

describe("Line2.getIntersection", () => {
    test("intersects a vertical and a horizontal line in either order", () => {
        const vertical = new Line2(1, 0, -2);
        const horizontal = new Line2(0, 1, -3);

        expect(Line2.getIntersection(vertical, horizontal)).toMatchObject({ x: 2, y: 3 });
        expect(Line2.getIntersection(horizontal, vertical)).toMatchObject({ x: 2, y: 3 });
    });
});
