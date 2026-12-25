/*
 * Copyright 2026 Michael Gevlich
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { PlanetCamera } from "../../camera/PlanetCamera";
import { RADIANS_HALF } from "../../math";
import { Vec3 } from "../../math/Vec3";

/** Share by which the seen depths are widened, for the view having moved since they were read. */
const DEPTH_MARGIN = 0.1;

export interface ILightSpaceBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
}

/**
 * What the camera sees, terrain and objects alike, as screen tiles with the nearest
 * and farthest view depth in each, read by the renderer a few frames ago.
 * Boxes the part of it between two view depths along the light axes.
 * @class
 */
export class ViewDepthTiles {
    public camera: PlanetCamera | null;

    /** The depths are not read yet, or were read in another view. */
    public isOutdated: boolean;

    /** View depths of everything seen. */
    public near: number;
    public far: number;

    /** Light space axes the boxes are taken along, from the camera eye. */
    public readonly right: Vec3;
    public readonly up: Vec3;
    public readonly forward: Vec3;

    /** Box getBounds() took last, and the nearest view depth in it. */
    public readonly bounds: ILightSpaceBounds;
    public nearestDepth: number;

    /** Nearest and farthest view depth at the tile corners, taken over the tiles around. */
    protected _near: Float64Array;
    protected _far: Float64Array;

    /** Light space origin and step per unit of view depth of the rays through the tile corners, x, y, z each. */
    protected _rays: Float64Array;

    constructor() {
        this.camera = null;
        this.isOutdated = false;
        this.near = 0.0;
        this.far = 0.0;
        this.right = new Vec3();
        this.up = new Vec3();
        this.forward = new Vec3();
        this.bounds = { minX: 0.0, maxX: 0.0, minY: 0.0, maxY: 0.0, minZ: 0.0, maxZ: 0.0 };
        this.nearestDepth = Infinity;

        this._near = new Float64Array(0);
        this._far = new Float64Array(0);
        this._rays = new Float64Array(0);
    }

    /**
     * Takes the last read tiles for the view of the camera.
     *
     * @param {PlanetCamera} camera - Main camera.
     * @param {Vec3} forward - Light direction.
     * @param {Vec3} up - Light space up axis.
     * @returns {boolean} - False when nothing was seen.
     */
    public update(camera: PlanetCamera, forward: Vec3, up: Vec3): boolean {
        let renderer = camera.planet.renderer;

        if (!renderer) {
            return false;
        }

        let depthRange = renderer.depthRange;
        let step = depthRange.eye.distance(camera.eye);
        let turn = getAngle(depthRange.forward, camera.getForward()) + getAngle(depthRange.up, camera.getUp());

        this.isOutdated = step > 0.0 || turn > 0.0;

        let range = [0.0, 0.0];

        if (!depthRange.getRange(range)) {
            return false;
        }

        this.camera = camera;
        this.near = Math.max(range[0] * (1.0 - DEPTH_MARGIN) - step, 0.0);
        this.far = range[1] * (1.0 + DEPTH_MARGIN) + step;
        this.forward.copy(forward);
        this.up.copy(up);
        this.right.copy(forward.cross(up));

        this._updateDepths(step, turn);
        this._updateRays();

        return true;
    }

    /**
     * Boxes what is seen between two view depths into bounds. False when nothing is.
     * @public
     */
    public getBounds(nearDepth: number, farDepth: number): boolean {
        let nears = this._near;
        let fars = this._far;
        let rays = this._rays;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        let nearest = Infinity;

        for (let i = 0, r = 0; i < nears.length; i++, r += 6) {
            let near = nears[i] > nearDepth ? nears[i] : nearDepth;
            let far = fars[i] < farDepth ? fars[i] : farDepth;

            if (near > far) {
                continue;
            }

            let x0 = rays[r] + rays[r + 3] * near;
            let x1 = rays[r] + rays[r + 3] * far;
            let y0 = rays[r + 1] + rays[r + 4] * near;
            let y1 = rays[r + 1] + rays[r + 4] * far;
            let z0 = rays[r + 2] + rays[r + 5] * near;
            let z1 = rays[r + 2] + rays[r + 5] * far;

            if (near < nearest) nearest = near;
            if (x0 < minX) minX = x0;
            if (x1 < minX) minX = x1;
            if (x0 > maxX) maxX = x0;
            if (x1 > maxX) maxX = x1;
            if (y0 < minY) minY = y0;
            if (y1 < minY) minY = y1;
            if (y0 > maxY) maxY = y0;
            if (y1 > maxY) maxY = y1;
            if (z0 < minZ) minZ = z0;
            if (z1 < minZ) minZ = z1;
            if (z0 > maxZ) maxZ = z0;
            if (z1 > maxZ) maxZ = z1;
        }

        let bounds = this.bounds;

        bounds.minX = minX;
        bounds.maxX = maxX;
        bounds.minY = minY;
        bounds.maxY = maxY;
        bounds.minZ = minZ;
        bounds.maxZ = maxZ;
        this.nearestDepth = nearest;

        return nearest < Infinity;
    }

    /**
     * Each corner takes in as many tiles around as the view turned by since
     * the depths were read, and one more.
     */
    protected _updateDepths(step: number, turn: number): void {
        let camera = this.camera!;
        let renderer = camera.planet.renderer!;
        let { tiles, columns, rows } = renderer.depthRange;
        let count = (columns + 1) * (rows + 1);

        if (this._near.length !== count) {
            this._near = new Float64Array(count);
            this._far = new Float64Array(count);
            this._rays = new Float64Array(count * 6);
        }

        this._near.fill(Infinity);
        this._far.fill(-Infinity);

        let shift = turn > 0.0 ? rows : 0.0;

        if (!camera.isOrthographic) {
            let tanY = Math.tan(camera.viewAngle * RADIANS_HALF);
            let tanX = (tanY * camera.width) / camera.height;
            shift = (turn * (1.0 + tanX * tanX) * rows) / (2.0 * tanY);
        }

        let radius = Math.min(Math.max(Math.ceil(shift), 1), Math.max(columns, rows));

        for (let j = 0, k = 0; j < rows; j++) {
            for (let i = 0; i < columns; i++, k += 4) {
                if (tiles[k + 1] < 0.0) {
                    continue;
                }

                let near = tiles[k] * (1.0 - DEPTH_MARGIN) - step;
                let far = tiles[k + 1] * (1.0 + DEPTH_MARGIN) + step;

                for (let b = Math.max(j - radius, 0); b <= Math.min(j + radius + 1, rows); b++) {
                    for (let a = Math.max(i - radius, 0); a <= Math.min(i + radius + 1, columns); a++) {
                        let c = b * (columns + 1) + a;

                        this._near[c] = Math.min(this._near[c], near);
                        this._far[c] = Math.max(this._far[c], far);
                    }
                }
            }
        }
    }

    protected _updateRays(): void {
        let camera = this.camera!;
        let renderer = camera.planet.renderer!;
        let { columns, rows, tileSize } = renderer.depthRange;
        let frustum = camera.frustums[0];
        let p = frustum.projectionMatrix._m;
        let r = camera.getRight();
        let u = camera.getUp();
        let f = camera.getForward();
        let axes = [this.right, this.up, this.forward];
        let tileX = (2.0 * tileSize) / renderer.depthFramebuffer!.width;
        let tileY = (2.0 * tileSize) / renderer.depthFramebuffer!.height;

        for (let a = 0; a < 3; a++) {
            let ar = axes[a].dot(r);
            let au = axes[a].dot(u);
            let af = axes[a].dot(f);

            for (let j = 0, k = a; j <= rows; j++) {
                let y = Math.min(j * tileY - 1.0, 1.0);

                for (let i = 0; i <= columns; i++, k += 6) {
                    let x = Math.min(i * tileX - 1.0, 1.0);

                    if (camera.isOrthographic) {
                        this._rays[k] = (ar * (x - p[12])) / p[0] + (au * (y - p[13])) / p[5];
                        this._rays[k + 3] = af;
                    } else {
                        this._rays[k] = 0.0;
                        this._rays[k + 3] = (ar * (x + p[8])) / p[0] + (au * (y + p[9])) / p[5] + af;
                    }
                }
            }
        }
    }
}

function getAngle(a: Vec3, b: Vec3): number {
    return 2.0 * Math.asin(Math.min(a.distance(b) * 0.5, 1.0));
}
