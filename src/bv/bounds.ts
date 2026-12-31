import type { Quat } from "../math/Quat";
import { Vec3 } from "../math/Vec3";
import type { NumberArray6 } from "./Sphere";

export const EMPTY_BOUNDS: NumberArray6 = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

const __center__ = new Vec3();
const __halfX__ = new Vec3();
const __halfY__ = new Vec3();
const __halfZ__ = new Vec3();

/**
 * Returns true if all sides of the bounds are the same.
 * @param {NumberArray6} a - Bounds [minX, minY, minZ, maxX, maxY, maxZ].
 * @param {NumberArray6} b - Bounds to compare with.
 * @returns {boolean} -
 */
export function isEqualBounds(a: NumberArray6, b: NumberArray6): boolean {
    for (let i = 0; i < 6; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * Grows the bounds to hold other ones.
 * @param {NumberArray6} bounds - Bounds to grow.
 * @param {NumberArray6} other - Bounds to hold.
 */
export function extendBounds(bounds: NumberArray6, other: NumberArray6) {
    for (let i = 0; i < 3; i++) {
        if (other[i] < bounds[i]) bounds[i] = other[i];
        if (other[i + 3] > bounds[i + 3]) bounds[i + 3] = other[i + 3];
    }
}

/**
 * Returns true if a part held a side of the bounds and does not reach it any more, so the bounds can become smaller.
 * @param {NumberArray6} bounds - Bounds of all parts.
 * @param {NumberArray6} prev - Previous bounds of the part.
 * @param {NumberArray6} next - New bounds of the part.
 * @returns {boolean} -
 */
export function isSideLeft(bounds: NumberArray6, prev: NumberArray6, next: NumberArray6): boolean {
    for (let i = 0; i < 3; i++) {
        if (prev[i] === bounds[i] && next[i] > bounds[i]) {
            return true;
        }

        if (prev[i + 3] === bounds[i + 3] && next[i + 3] < bounds[i + 3]) {
            return true;
        }
    }
    return false;
}

/**
 * Returns the bounds of a turned and moved box.
 * @param {NumberArray6} b - Bounds of the box.
 * @param {Quat} rotation - Rotation of the box.
 * @param {Vec3} offset - Offset after the rotation.
 * @returns {NumberArray6} -
 */
export function transformBounds(b: NumberArray6, rotation: Quat, offset: Vec3): NumberArray6 {
    const c = __center__.set((b[0] + b[3]) * 0.5, (b[1] + b[4]) * 0.5, (b[2] + b[5]) * 0.5),
        x = __halfX__.set((b[3] - b[0]) * 0.5, 0, 0),
        y = __halfY__.set(0, (b[4] - b[1]) * 0.5, 0),
        z = __halfZ__.set(0, 0, (b[5] - b[2]) * 0.5);

    rotation.mulVec3Res(c, c).addA(offset);
    rotation.mulVec3Res(x, x);
    rotation.mulVec3Res(y, y);
    rotation.mulVec3Res(z, z);

    const sx = Math.abs(x.x) + Math.abs(y.x) + Math.abs(z.x),
        sy = Math.abs(x.y) + Math.abs(y.y) + Math.abs(z.y),
        sz = Math.abs(x.z) + Math.abs(y.z) + Math.abs(z.z);

    return [c.x - sx, c.y - sy, c.z - sz, c.x + sx, c.y + sy, c.z + sz];
}
