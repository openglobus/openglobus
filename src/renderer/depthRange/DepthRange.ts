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

import { MAX32 } from "../../math";
import { Vec3 } from "../../math/Vec3";
import { depthRange, DEPTH_RANGE_MAX_FRUSTUMS } from "../../shaders/depthRange";
import { Framebuffer } from "../../webgl/Framebuffer";
import type { Renderer } from "../Renderer";

/**
 * Nearest and farthest view depth, along the camera forward, of the drawn geometry in each screen tile.
 * Read while the renderer "depthrange" event has handlers, or in the frames where requestRead() is called.
 * The depths of a frame come a few frames later.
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

    /** Tiles along the longer side of the screen. */
    public tileCount: number;

    /** Camera position and direction of the frame the depths were read in. */
    public readonly eye: Vec3;
    public readonly forward: Vec3;
    public readonly up: Vec3;

    /** Time of the frame the depths were read in, as of performance.now(). */
    public readAt: number;

    /** True when the frame the depths were read in was orthographic. */
    public isOrthographic: boolean;

    /** Nearest and farthest view depth of each tile, 4 numbers a tile, row by row from the bottom; farthest < 0 when empty. */
    public tiles: Float32Array;
    public columns: number;
    public rows: number;

    /** Side of a tile, in depth buffer pixels. */
    public tileSize: number;

    protected _renderer: Renderer;
    protected _framebuffers: Framebuffer[];
    protected _inverseProjections: Float32Array;
    protected _isReadRequested: boolean;
    protected _nearest: number;
    protected _farthest: number;

    constructor(renderer: Renderer) {
        this.maxDistance = MAX32;
        this.tileCount = 24;
        this.eye = new Vec3();
        this.forward = new Vec3();
        this.up = new Vec3();
        this.readAt = -Infinity;
        this.isOrthographic = false;
        this.tiles = new Float32Array(0);
        this.columns = 0;
        this.rows = 0;
        this.tileSize = 1;

        this._renderer = renderer;
        this._framebuffers = [];
        this._isReadRequested = false;
        this._nearest = Infinity;
        this._farthest = Infinity;
        this._inverseProjections = new Float32Array(DEPTH_RANGE_MAX_FRUSTUMS * 16);
    }

    public init() {
        this._renderer.handler.addProgram(depthRange());
    }

    /** Reads the depths of the current frame, even if nobody listens to the "depthrange" event. */
    public requestRead() {
        this._isReadRequested = true;
    }

    public frame() {
        let isActive = this._isReadRequested || this._renderer.events.depthrange!.handlers.length > 0;

        if (isActive && !this._isReading()) {
            this._read();
        }

        this._isReadRequested = false;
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

    protected _isReading(): boolean {
        let framebuffers = this._framebuffers;

        return framebuffers.length > 0 && framebuffers[framebuffers.length - 1].isReadingPixelBuffers;
    }

    protected _getTileSize(): number {
        let { width, height } = this._renderer.depthFramebuffer!;

        return Math.ceil(Math.max(width, height) / this.tileCount);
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

        let tileSize = this._getTileSize();

        this._ensureFramebuffers(Math.ceil(d.width / tileSize), d.height, Math.ceil(d.height / tileSize));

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
        gl.uniform1i(p.uniforms.tileSize, tileSize);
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

        let eye = camera.eye.clone();
        let forward = camera.getForward().clone();
        let up = camera.getUp().clone();
        let readAt = performance.now();
        let isOrthographic = camera.isOrthographic;

        framebuffers[framebuffers.length - 1].readPixelBuffersAsync((fb) => {
            if (!this._framebuffers.includes(fb)) return;

            let isGridOutdated = this.tileSize !== this._getTileSize();

            this.columns = fb.width;
            this.rows = fb.height;
            this.tileSize = tileSize;
            this.tiles = fb.getPixelBufferData() as Float32Array;
            this.eye.copy(eye);
            this.forward.copy(forward);
            this.up.copy(up);
            this.readAt = readAt;
            this.isOrthographic = isOrthographic;

            let range = [0.0, 0.0];
            this.getRange(range);

            if (isGridOutdated || range[0] !== this._nearest || range[1] !== this._farthest) {
                r.requestRedraw();
            }

            this._nearest = range[0];
            this._farthest = range[1];

            r.events.dispatch(r.events.depthrange, this);
        });
    }

    protected _ensureFramebuffers(columns: number, height: number, rows: number) {
        let framebuffers = this._framebuffers;

        if (framebuffers.length && framebuffers[0].height === height && framebuffers[0].width === columns) {
            return;
        }

        this._deleteFramebuffers();

        for (let h of [height, rows]) {
            let fb = new Framebuffer(this._renderer.handler, {
                width: columns,
                height: h,
                targets: [
                    {
                        internalFormat: "RGBA32F",
                        filter: "NEAREST",
                        readAsync: h === rows
                    }
                ],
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
