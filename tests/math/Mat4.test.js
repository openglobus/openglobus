import { ray, Ray } from '../../src/math/Ray';
import { Vec3 } from '../../src/math/Vec3';
import { Plane } from '../../src/math/Plane';
import { Mat4 } from '../../src/math/Mat4';

describe('Mat4 class', () => {

    test('Translate to position', () => {
        const mat = Mat4.identity();
        mat.translateToPosition(new Vec3(1, 2, 3));
        const pos = mat.getPosition();
        expect(pos.x).toBe(1);
        expect(pos.y).toBe(2);
        expect(pos.z).toBe(3);
    });

});

describe('Mat4 getQuat', () => {
    test('removes non-uniform scaling per column', () => {
        const mat = new Mat4().set([0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]).scale(new Vec3(2, 1, 1));
        const q = mat.getQuat();
        expect(q.x).toBeCloseTo(0, 12);
        expect(q.y).toBeCloseTo(0, 12);
        expect(q.z).toBeCloseTo(Math.SQRT1_2, 12);
        expect(q.w).toBeCloseTo(Math.SQRT1_2, 12);
    });
});
