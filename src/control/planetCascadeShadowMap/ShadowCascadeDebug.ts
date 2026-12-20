import type { PlanetCamera } from "../../camera/PlanetCamera";
import type { ShadowMap } from "../../renderer/shadows/ShadowMap";
import type { ShadowCascadeFit } from "./ShadowCascadeFit";
import { Vec2 } from "../../math/Vec2";
import { Vec3 } from "../../math/Vec3";

export const SHADOW_CASCADE_DEBUG_COLORS = [
    "#ff4040",
    "#40ff40",
    "#4080ff",
    "#ffd000",
    "#ff40ff",
    "#40ffff",
    "#ff9040",
    "#ffffff"
];

const GRID_X = 96;
const GRID_Y = 54;
const FRAME_EDGE_STEPS = 16;

/**
 * Screen overlay of the cascades: solid lines where the terrain crosses a slice border, in the color of the farther
 * slice, and each map rectangle cast along the sunlight onto the height of the terrain under the camera, dashed.
 */
export class ShadowCascadeDebug {
    protected _fit: ShadowCascadeFit;
    protected _canvas: HTMLCanvasElement | null;
    protected _context: CanvasRenderingContext2D | null;
    protected _grid: Int8Array;
    protected _pixel: Vec2;
    protected _key: string;

    constructor(fit: ShadowCascadeFit) {
        this._fit = fit;
        this._canvas = null;
        this._context = null;
        this._grid = new Int8Array((GRID_X + 1) * (GRID_Y + 1));
        this._pixel = new Vec2();
        this._key = "";
    }

    public draw(shadowMaps: ShadowMap[], camera: PlanetCamera): void {
        let target = camera.planet.renderer?.handler.canvas;

        if (!target || !this._ensureCanvas(target)) {
            return;
        }

        let canvas = this._canvas!;
        let count = this._fit.cascadeCount;
        let key = this._getKey(shadowMaps, camera, target);

        if (key === this._key) {
            return;
        }

        this._key = key;

        canvas.style.left = `${target.offsetLeft}px`;
        canvas.style.top = `${target.offsetTop}px`;
        canvas.style.width = `${target.clientWidth}px`;
        canvas.style.height = `${target.clientHeight}px`;

        if (canvas.width !== target.clientWidth || canvas.height !== target.clientHeight) {
            canvas.width = target.clientWidth;
            canvas.height = target.clientHeight;
        }

        this._context!.clearRect(0, 0, canvas.width, canvas.height);

        if (count === 0) {
            return;
        }

        this._updateGrid(camera, count);
        this._drawSliceBorders();
        this._drawMapFrames(shadowMaps, camera, count);
    }

    public remove(): void {
        this._canvas?.remove();
        this._canvas = null;
        this._context = null;
        this._key = "";
    }

    protected _ensureCanvas(target: HTMLCanvasElement): boolean {
        if (this._canvas && this._canvas.parentElement === target.parentElement) {
            return true;
        }

        this.remove();

        if (!target.parentElement) {
            return false;
        }

        let canvas = document.createElement("canvas");
        canvas.style.position = "absolute";
        canvas.style.pointerEvents = "none";
        canvas.style.zIndex = "5";
        target.parentElement.appendChild(canvas);

        this._canvas = canvas;
        this._context = canvas.getContext("2d");

        return !!this._context;
    }

    protected _getKey(shadowMaps: ShadowMap[], camera: PlanetCamera, target: HTMLCanvasElement): string {
        let fit = this._fit;
        let forward = camera.getForward();
        let up = camera.getUp();
        let depths: string[] = [];
        fit.depths.forEach((d) => depths.push(d.toFixed(1)));

        let key = [
            target.clientWidth,
            target.clientHeight,
            fit.cascadeCount,
            ...depths,
            camera.eye.x.toFixed(1),
            camera.eye.y.toFixed(1),
            camera.eye.z.toFixed(1),
            forward.x.toFixed(4),
            forward.y.toFixed(4),
            forward.z.toFixed(4),
            up.x.toFixed(4),
            up.z.toFixed(4)
        ].join(",");

        for (let i = 0; i < fit.cascadeCount; i++) {
            let b = fit.fits[i].stats.orthoBounds;
            let eye = shadowMaps[i].depthCamera.camera.eye;
            key += `,${shadowMaps[i].enabled},${b.left.toFixed(1)},${b.bottom.toFixed(1)},${b.right.toFixed(1)},${eye.x.toFixed(1)},${eye.y.toFixed(1)}`;
        }

        return key;
    }

    protected _getSliceIndex(depth: number, count: number): number {
        if (!(depth > 0.0)) {
            return -1;
        }

        let depths = this._fit.depths;

        for (let i = 0; i < count; i++) {
            if (depth < depths.get(i + 1)) {
                return i;
            }
        }

        return count - 1;
    }

    protected _updateGrid(camera: PlanetCamera, count: number): void {
        let renderer = camera.planet.renderer!;
        let forward = camera.getForward();
        let pixel = this._pixel;

        for (let j = 0; j <= GRID_Y; j++) {
            for (let i = 0; i <= GRID_X; i++) {
                pixel.x = (i / GRID_X) * (camera.width - 1);
                pixel.y = (j / GRID_Y) * (camera.height - 1);

                let distance = renderer.getDistanceFromPixel(pixel);
                let index = -1;

                if (distance) {
                    let ray = camera.getRay(pixel.x, pixel.y);
                    index = this._getSliceIndex(ray.direction.dot(forward) * distance, count);
                }

                this._grid[j * (GRID_X + 1) + i] = index;
            }
        }
    }

    protected _drawSliceBorders(): void {
        let canvas = this._canvas!;
        let context = this._context!;
        let grid = this._grid;
        let cellX = canvas.width / GRID_X;
        let cellY = canvas.height / GRID_Y;
        let row = GRID_X + 1;

        context.lineWidth = 2;

        for (let j = 0; j <= GRID_Y; j++) {
            for (let i = 0; i <= GRID_X; i++) {
                let a = grid[j * row + i];

                if (a < 0) {
                    continue;
                }

                if (i < GRID_X) {
                    let b = grid[j * row + i + 1];

                    if (b >= 0 && b !== a) {
                        context.strokeStyle = SHADOW_CASCADE_DEBUG_COLORS[Math.max(a, b)];
                        context.beginPath();
                        context.moveTo((i + 0.5) * cellX, (j - 0.5) * cellY);
                        context.lineTo((i + 0.5) * cellX, (j + 0.5) * cellY);
                        context.stroke();
                    }
                }

                if (j < GRID_Y) {
                    let b = grid[(j + 1) * row + i];

                    if (b >= 0 && b !== a) {
                        context.strokeStyle = SHADOW_CASCADE_DEBUG_COLORS[Math.max(a, b)];
                        context.beginPath();
                        context.moveTo((i - 0.5) * cellX, (j + 0.5) * cellY);
                        context.lineTo((i + 0.5) * cellX, (j + 0.5) * cellY);
                        context.stroke();
                    }
                }
            }
        }
    }

    protected _drawMapFrames(shadowMaps: ShadowMap[], camera: PlanetCamera, count: number): void {
        let canvas = this._canvas!;
        let context = this._context!;
        let ellipsoid = camera.planet.ellipsoid;
        let terrainHeight = camera.getHeight() - camera.getAltitude();
        let forward = camera.getForward();
        let scaleX = canvas.width / camera.width;
        let scaleY = canvas.height / camera.height;

        context.lineWidth = 2;
        context.setLineDash([10, 6]);

        for (let i = 0; i < count; i++) {
            if (!shadowMaps[i].enabled) {
                continue;
            }

            let stats = this._fit.fits[i].stats;
            let b = stats.orthoBounds;
            let shadowCamera = shadowMaps[i].depthCamera.camera;
            let origin = shadowCamera.eye;
            let right = shadowCamera.getRight();
            let up = shadowCamera.getUp();
            let direction = shadowCamera.getForward();
            let a = ellipsoid.equatorialSize + terrainHeight;
            let c = ellipsoid.polarSize + terrainHeight;
            let corners = [b.left, b.bottom, b.right, b.bottom, b.right, b.top, b.left, b.top];
            let drawing = false;

            context.strokeStyle = SHADOW_CASCADE_DEBUG_COLORS[i];
            context.beginPath();

            for (let k = 0; k < 4; k++) {
                let x0 = corners[k * 2];
                let y0 = corners[k * 2 + 1];
                let x1 = corners[((k + 1) % 4) * 2];
                let y1 = corners[((k + 1) % 4) * 2 + 1];

                for (let j = 0; j <= FRAME_EDGE_STEPS; j++) {
                    let r = j / FRAME_EDGE_STEPS;
                    let start = origin.add(right.scaleTo(x0 + (x1 - x0) * r)).addA(up.scaleTo(y0 + (y1 - y0) * r));
                    let point = hitShell(start, direction, a, c);

                    if (!point || point.sub(camera.eye).dot(forward) <= 1.0) {
                        drawing = false;
                        continue;
                    }

                    let screen = camera.project3v(point);

                    if (drawing) {
                        context.lineTo(screen.x * scaleX, screen.y * scaleY);
                    } else {
                        context.moveTo(screen.x * scaleX, screen.y * scaleY);
                        drawing = true;
                    }
                }
            }

            context.stroke();
        }

        context.setLineDash([]);
    }
}

function hitShell(origin: Vec3, direction: Vec3, a: number, c: number): Vec3 | null {
    let ox = origin.x / a,
        oy = origin.y / a,
        oz = origin.z / c;
    let dx = direction.x / a,
        dy = direction.y / a,
        dz = direction.z / c;
    let qa = dx * dx + dy * dy + dz * dz;
    let qb = ox * dx + oy * dy + oz * dz;
    let qc = ox * ox + oy * oy + oz * oz - 1.0;
    let disc = qb * qb - qa * qc;

    if (disc < 0.0) {
        return null;
    }

    let t = (-qb - Math.sqrt(disc)) / qa;

    return t > 0.0 ? origin.add(direction.scaleTo(t)) : null;
}
