import { MAX32 } from "../../math";
import { Vec3 } from "../../math/Vec3";
import { depthRange, DEPTH_RANGE_MAX_FRUSTUMS, DEPTH_RANGE_TILES } from "../../shaders/depthRange";
import { Framebuffer } from "../../webgl/Framebuffer";
import type { Renderer } from "../Renderer";

/**
 * Nearest and farthest view depth, along the camera forward, of the drawn geometry in each screen tile.
 * Read at the end of a frame while the renderer "depthrange" event has handlers.
 * @class
 *
 * @example
 * renderer.events.on("depthrange", (depthRange) => {
 *     let range = [0, 0];
 *     if (depthRange.getRange(range)) {
 *         console.log("nearest", range[0], "farthest", range[1]);
 *     }
 * });
 */
export class DepthRange {
    /** Geometry farther from the camera is left out. */
    public maxDistance: number;

    /** Camera position and direction of the frame the depths were read in. */
    public readonly eye: Vec3;
    public readonly forward: Vec3;
    public readonly up: Vec3;

    /** Nearest and farthest view depth of each tile, 4 numbers a tile, row by row from the bottom; farthest < 0 when empty. */
    public tiles: Float32Array;
    public columns: number;
    public rows: number;

    /** Side of a tile, in depth buffer pixels. */
    public tileSize: number;

    protected _renderer: Renderer;
    protected _framebuffers: Framebuffer[];
    protected _inverseProjections: Float32Array;

    constructor(renderer: Renderer) {
        this.maxDistance = MAX32;
        this.eye = new Vec3();
        this.forward = new Vec3();
        this.up = new Vec3();
        this.tiles = new Float32Array(0);
        this.columns = 0;
        this.rows = 0;
        this.tileSize = 1;

        this._renderer = renderer;
        this._framebuffers = [];
        this._inverseProjections = new Float32Array(DEPTH_RANGE_MAX_FRUSTUMS * 16);
    }

    public init() {
        this._renderer.handler.addProgram(depthRange());
    }

    public frame() {
        let events = this._renderer.events;

        if (events.depthrange!.handlers.length > 0) {
            this._read();
            events.dispatch(events.depthrange, this);
        }
    }

    /**
     * Nearest and farthest view depth of the whole screen. False when nothing is drawn or no frame was read yet.
     * @param {number[]} out - Receives [nearest, farthest].
     */
    public getRange(out: number[]): boolean {
        let tiles = this.tiles;

        out[0] = Infinity;
        out[1] = -Infinity;

        for (let i = 0; i < tiles.length; i += 4) {
            if (tiles[i + 1] >= 0.0) {
                out[0] = Math.min(out[0], tiles[i]);
                out[1] = Math.max(out[1], tiles[i + 1]);
            }
        }

        return out[0] <= out[1];
    }

    public destroy() {
        this._deleteFramebuffers();
    }

    /** Folds the depth buffer down to the screen tiles and reads them back. */
    protected _read() {
        const r = this._renderer,
            h = r.handler,
            gl = h.gl!,
            p = h.programs.depthRange,
            d = r.depthFramebuffer!,
            camera = r.activeCamera,
            frustums = camera.frustums;

        this._ensureFramebuffers(d.width, d.height);

        let frustumCount = Math.min(frustums.length, DEPTH_RANGE_MAX_FRUSTUMS);

        for (let i = 0; i < frustumCount; i++) {
            this._inverseProjections.set(frustums[i].inverseProjectionMatrix._m, i * 16);
        }

        gl.disable(gl.BLEND);
        gl.bindBuffer(gl.ARRAY_BUFFER, r.screenFramePositionBuffer!);
        gl.vertexAttribPointer(p.attributes.corners, 2, gl.FLOAT, false, 0, 0);

        p.activate();

        gl.uniformMatrix4fv(p.uniforms.inverseProjections, false, this._inverseProjections);
        gl.uniform1i(p.uniforms.frustumCount, frustumCount);
        gl.uniform2f(p.uniforms.depthSize, d.width, d.height);
        gl.uniform1i(p.uniforms.depthZeroToOne, camera.depthZeroToOne ? 1 : 0);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, d.textures[0]);
        gl.uniform1i(p.uniforms.frustumTexture, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, d.textures[1]);
        gl.uniform1i(p.uniforms.depthTexture, 1);

        gl.uniform1i(p.uniforms.sourceTexture, 2);
        gl.uniform1i(p.uniforms.tileSize, this.tileSize);
        gl.uniform1f(p.uniforms.maxDistance, this.maxDistance);

        let sourceWidth = d.width;
        let sourceHeight = d.height;
        let framebuffers = this._framebuffers;

        for (let i = 0; i < framebuffers.length; i++) {
            let fb = framebuffers[i];

            if (i > 0) {
                gl.activeTexture(gl.TEXTURE2);
                gl.bindTexture(gl.TEXTURE_2D, framebuffers[i - 1].textures[0]);
            }

            gl.uniform1i(p.uniforms.fromDepth, i === 0 ? 1 : 0);
            gl.uniform1i(p.uniforms.axis, i);
            gl.uniform2i(p.uniforms.sourceSize, sourceWidth, sourceHeight);

            fb.activate();
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            fb.deactivate();

            sourceWidth = fb.width;
            sourceHeight = fb.height;
        }

        gl.enable(gl.BLEND);

        framebuffers[framebuffers.length - 1].readAllPixels(this.tiles);
        this.eye.copy(camera.eye);
        this.forward.copy(camera.getForward());
        this.up.copy(camera.getUp());
    }

    protected _ensureFramebuffers(width: number, height: number) {
        let framebuffers = this._framebuffers;
        let tileSize = Math.ceil(Math.max(width, height) / DEPTH_RANGE_TILES);
        let columns = Math.ceil(width / tileSize);
        let rows = Math.ceil(height / tileSize);

        this.tileSize = tileSize;

        if (framebuffers.length && framebuffers[0].height === height && framebuffers[0].width === columns) {
            return;
        }

        this._deleteFramebuffers();

        this.columns = columns;
        this.rows = rows;
        this.tiles = new Float32Array(columns * rows * 4);

        for (let h of [height, rows]) {
            let fb = new Framebuffer(this._renderer.handler, {
                width: columns,
                height: h,
                targets: [{ internalFormat: "RGBA32F", filter: "NEAREST" }],
                useDepth: false
            });

            fb.init();
            framebuffers.push(fb);
        }
    }

    protected _deleteFramebuffers() {
        this._framebuffers.forEach((fb) => fb.destroy());
        this._framebuffers.length = 0;
    }
}
