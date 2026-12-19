import type { Planet, Renderer, Segment } from "@openglobus/og";
import { parseColor } from "../labels/label";
import { evaluateZoomValue } from "../labels/styleValue";
import type { MVTZoomValue } from "../labels/types";
import type { IMVTDecodedGeometryLayer } from "../tile/decodeMVTFeatures";
import { GEOMETRY_EXTENT, LINE_STEP, LINE_VERTEX_BYTES, maskHasBox } from "../tile/geometry";
import { createLineProgram, LINE_PROGRAM } from "./shaders";
import { getIndexBuffer, getVertexBuffer } from "./tileBuffers";
import type { ITileDrape } from "./tileBuffers";
import type { IMVTLineRule } from "./types";

/**
 * A vector tile drawn on a terrain tile. The terrain tile is the vector tile or a part of it.
 */
export interface ILineDraw {
    drape: ITileDrape;
    tileZ: number;
    tileX: number;
    tileY: number;
    segment: Segment;
}

/**
 * Where the lines fade out near the horizon: seen under the horizontal plane of the camera at the angle
 * with the sine fadeFrom a line is gone, from fadeTo on it is whole.
 */
export interface ILineHorizon {
    /** Up at the camera. */
    x: number;
    y: number;
    z: number;
    /** A point is taken as being this much under the camera at least, meters: a near one doesn't fade. */
    minDrop: number;
    fadeFrom: number;
    fadeTo: number;
}

/**
 * Surface of a terrain tile in a texture: its grid points from its center.
 */
interface ISegmentGrid {
    texture: WebGLTexture;
    /** Vertices of the terrain tile the texture was made of. */
    vertices: Float64Array;
    gridSize: number;
    /** Cells along a side of the texture grid. */
    cells: number;
    /** Tells the vertices changed in place: neighbor tiles move the points of their common border. */
    signature: number;
    usedFrame: number;
}

interface IResolvedLineRule {
    minZoom: number;
    maxZoom: number;
    /** Linear color, not premultiplied. */
    r: number;
    g: number;
    b: number;
    a: number;
    opacity: MVTZoomValue | undefined;
    width: MVTZoomValue | undefined;
    dashOn: number;
    dashOff: number;
    /** Width in pixels and opacity at the style zoom of the frame, zero when the rule isn't drawn. */
    frameWidth: number;
    frameAlpha: number;
}

// Drawn after the planet's own handlers of the pass, before the labels
const DRAW_PRIORITY = 500;

// The grid of a terrain tile has more cells on the first zooms, where the planet is round in a tile.
// A line needs less of them.
const MAX_GRID_CELLS = 64;

// Frames the surface texture of a terrain tile is kept after its last draw
const GRID_FRAMES = 180;

// A line is this part of its distance closer to the camera than the terrain, and a few meters at least.
// The surface between the grid points is taken a bit differently than the terrain triangles go.
const DEPTH_BIAS = 0.004;
const DEPTH_MIN = 4;

// The planet that hides the lines behind the horizon is this much under the ellipsoid, meters: the ground
// may be under the ellipsoid, and the numbers of a point right on the sphere would be too rough.
// It lets a line through for about a hundred kilometers behind the horizon, which is seen edge-on there.
const HORIZON_DEPTH = 1000;

const NO_PROPERTIES = {};

function toLinear(byte: number): number {
    return Math.pow(byte / 255, 2.2);
}

function getSignature(v: Float64Array, gridSize: number): number {
    const side = gridSize + 1,
        step = Math.max(1, gridSize >> 3);
    let s = 0;
    // Points of the four borders
    for (let i = 0; i <= gridSize; i += step) {
        const top = i * 3,
            bottom = (gridSize * side + i) * 3,
            left = i * side * 3,
            right = (i * side + gridSize) * 3;
        s += v[top] + v[top + 1] + v[top + 2];
        s += v[bottom] + v[bottom + 1] + v[bottom + 2];
        s += v[left] + v[left + 1] + v[left + 2];
        s += v[right] + v[right + 1] + v[right + 2];
    }
    return s;
}

/**
 * Draws the lines of vector tiles on the terrain, as lines and not as a picture of them: every frame,
 * on the screen, with the width in pixels at the zoom of the frame. They are as sharp at any zoom
 * and don't change with the terrain tiles under them.
 *
 * A terrain tile gives the surface: its grid points go to a texture, a line vertex takes its place
 * on the surface from it. The lines of a vector tile are drawn once for every terrain tile over it,
 * each draw keeps what is inside its terrain tile.
 * @class
 */
export class MVTLineRenderer {
    /**
     * Opacity of all the lines.
     * @public
     * @type {number}
     */
    public opacity: number;

    /**
     * The terrain hides the lines behind it when the camera looks along the surface.
     * @public
     * @type {boolean}
     */
    public depthTest: boolean;

    protected _renderer: Renderer | null;

    protected _planet: Planet | null;

    protected _rules: IResolvedLineRule[];

    protected _draws: ILineDraw[];

    protected _drawCount: number;

    protected _styleZoom: number;

    protected _horizon: ILineHorizon | null;

    protected _frameNumber: number;

    /** The layer is drawn in the current frame. */
    protected _frame: boolean;

    protected _grids: Map<Segment, ISegmentGrid>;

    /** Draw calls of the last frame. */
    public drawCalls: number;

    // The renderer events tell handlers apart by the function, so every renderer has its own
    protected _onPostForwardPass: () => void;

    constructor() {
        this.opacity = 1;
        this.depthTest = true;
        this.drawCalls = 0;
        this._renderer = null;
        this._planet = null;
        this._rules = [];
        this._draws = [];
        this._drawCount = 0;
        this._styleZoom = 0;
        this._horizon = null;
        this._frameNumber = 0;
        this._frame = false;
        this._grids = new Map();
        this._onPostForwardPass = () => this._draw();
    }

    public get isAttached(): boolean {
        return this._renderer !== null;
    }

    /**
     * Sets the rules the lines are drawn with. The draws of a tile refer to them by index.
     * @public
     */
    public setRules(rules: IMVTLineRule[]) {
        this._rules = rules.map((rule) => {
            const c = parseColor(rule.color, "#ffffff");
            return {
                minZoom: rule.minZoom ?? -Infinity,
                maxZoom: rule.maxZoom ?? Infinity,
                r: toLinear(c[0]),
                g: toLinear(c[1]),
                b: toLinear(c[2]),
                a: c[3] / 255,
                opacity: rule.opacity,
                width: rule.width,
                dashOn: rule.dash ? Math.max(0, rule.dash[0]) : 0,
                dashOff: rule.dash ? Math.max(0, rule.dash[1]) : 0,
                frameWidth: 0,
                frameAlpha: 0
            };
        });
    }

    /**
     * Starts drawing with the planet renderer. The renderer has to be initialized.
     * @public
     */
    public attach(planet: Planet) {
        const renderer = planet.renderer;

        if (this._renderer || !renderer || !renderer.handler.gl) {
            return;
        }

        // The program is shared by the layers
        if (!renderer.handler.programs[LINE_PROGRAM]) {
            renderer.handler.addProgram(createLineProgram());
        }

        this._renderer = renderer;
        this._planet = planet;

        renderer.events.on("postforwardpass", this._onPostForwardPass, this, DRAW_PRIORITY);
    }

    /**
     * Stops drawing and frees the surface textures.
     * @public
     */
    public detach() {
        const renderer = this._renderer;

        if (!renderer) {
            return;
        }

        renderer.events.off("postforwardpass", this._onPostForwardPass);

        const gl = renderer.handler.gl;

        if (gl) {
            this._grids.forEach((g) => gl.deleteTexture(g.texture));
        }

        this._grids.clear();
        this._renderer = null;
        this._planet = null;
        this._frame = false;
        this._drawCount = 0;
    }

    /**
     * Sets what is drawn in the frame. The layer calls it every frame it is visible in.
     * @public
     * @param {ILineDraw[]} draws - Vector tiles on the terrain tiles they are drawn on. The array is read
     * when the frame is drawn, so it is the array of the layer and isn't copied.
     * @param {number} count - Draws in the array.
     * @param {number} styleZoom - Zoom the rules are evaluated at.
     * @param {number} frame - Frame number.
     * @param {ILineHorizon | null} [horizon] - Where the lines fade out near the horizon, read when the frame
     * is drawn. Without it they don't.
     */
    public setFrame(
        draws: ILineDraw[],
        count: number,
        styleZoom: number,
        frame: number,
        horizon: ILineHorizon | null = null
    ) {
        this._draws = draws;
        this._drawCount = count;
        this._styleZoom = styleZoom;
        this._horizon = horizon;
        this._frameNumber = frame;
        this._frame = true;

        const rules = this._rules;

        for (let i = 0; i < rules.length; i++) {
            const r = rules[i];
            if (styleZoom >= r.minZoom && styleZoom < r.maxZoom) {
                r.frameWidth = evaluateZoomValue(r.width, NO_PROPERTIES, styleZoom, 1);
                r.frameAlpha = r.a * evaluateZoomValue(r.opacity, NO_PROPERTIES, styleZoom, 1) * this.opacity;
            } else {
                r.frameWidth = 0;
                r.frameAlpha = 0;
            }
        }

        if (frame % 60 === 0) {
            this._releaseGrids(frame);
        }
    }

    /**
     * Whether a rule draws something in the frame.
     * @public
     * @param {number} rule - Rule index.
     * @returns {boolean} -
     */
    public isRuleDrawn(rule: number): boolean {
        const r = this._rules[rule];
        return !!r && r.frameWidth > 0 && r.frameAlpha > 0;
    }

    protected _releaseGrids(frame: number) {
        const gl = this._renderer && this._renderer.handler.gl;

        if (!gl) {
            return;
        }

        this._grids.forEach((g, segment) => {
            if (frame - g.usedFrame > GRID_FRAMES) {
                gl.deleteTexture(g.texture);
                this._grids.delete(segment);
            }
        });
    }

    /**
     * Returns the surface texture of the terrain tile, null while the tile has no vertices.
     * @protected
     */
    protected _getGrid(gl: WebGL2RenderingContext, segment: Segment): ISegmentGrid | null {
        const v = segment.renderVertices,
            gridSize = segment.gridSize;

        if (!v || !(gridSize >= 1) || v.length < (gridSize + 1) * (gridSize + 1) * 3) {
            return null;
        }

        let g = this._grids.get(segment);

        const signature = getSignature(v, gridSize);

        if (g && g.vertices === v && g.gridSize === gridSize && g.signature === signature) {
            g.usedFrame = this._frameNumber;
            return g;
        }

        // Every step-th point of the grid
        let step = 1;
        while (gridSize / step > MAX_GRID_CELLS && gridSize % (step * 2) === 0) {
            step *= 2;
        }

        const cells = gridSize / step,
            side = cells + 1,
            srcSide = gridSize + 1;

        const data = new Float32Array(side * side * 3);

        let k = 0;
        for (let row = 0; row < side; row++) {
            for (let col = 0; col < side; col++) {
                const s = (row * step * srcSide + col * step) * 3;
                data[k++] = v[s];
                data[k++] = v[s + 1];
                data[k++] = v[s + 2];
            }
        }

        const texture = g ? g.texture : gl.createTexture()!;

        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, side, side, 0, gl.RGB, gl.FLOAT, data);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

        if (!g) {
            g = { texture, vertices: v, gridSize, cells, signature, usedFrame: this._frameNumber };
            this._grids.set(segment, g);
        } else {
            g.vertices = v;
            g.gridSize = gridSize;
            g.cells = cells;
            g.signature = signature;
            g.usedFrame = this._frameNumber;
        }

        return g;
    }

    protected _draw() {
        const r = this._renderer;

        if (!r || !this._frame) {
            return;
        }

        const cam = r.activeCamera;

        // The nearest frustum is drawn last
        const lastFrustum = cam.currentFrustumIndex === 0;

        if (lastFrustum) {
            this._frame = false;
        }

        const program = r.handler.programs[LINE_PROGRAM];
        const count = this._drawCount;

        this.drawCalls = 0;

        if (!count || !program) {
            return;
        }

        const gl = r.handler.gl!,
            canvas = r.handler.canvas!,
            rules = this._rules,
            draws = this._draws,
            styleZoom = this._styleZoom,
            frame = this._frameNumber;

        program.activate();

        const u = program.uniforms,
            a = program.attributes;

        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);

        // As the engine labels: seen from above nothing is over the lines
        if (!this.depthTest || cam.slope > 0.5) {
            gl.depthFunc(gl.ALWAYS);
        } else {
            gl.depthFunc(cam.reverseDepthActive ? gl.GEQUAL : gl.LEQUAL);
        }

        // Premultiplied colors
        r.enableBlendOneSrcAlpha();

        const width = canvas.clientWidth || canvas.width,
            height = canvas.clientHeight || canvas.height,
            pixelRatio = canvas.clientWidth ? canvas.width / canvas.clientWidth : 1;

        // The smooth edge is a device pixel wide
        const edge = 1 / Math.max(1, pixelRatio);

        gl.uniformMatrix4fv(u.viewMatrix, false, cam.getViewMatrix());
        gl.uniformMatrix4fv(u.projectionMatrix, false, cam.getProjectionMatrix());
        gl.uniform2f(u.viewport, width, height);
        gl.uniform1f(u.u_edge, edge);
        gl.uniform1f(u.u_depthBias, DEPTH_BIAS);
        gl.uniform1f(u.u_depthMin, DEPTH_MIN);

        const eye = cam.eye;

        // Meters to the units the planet is a sphere of the radius 1 in
        const r2 = this._planet!.ellipsoid._invRadii2;
        const ix = 1 / (1 / Math.sqrt(r2.x) - HORIZON_DEPTH),
            iy = 1 / (1 / Math.sqrt(r2.y) - HORIZON_DEPTH),
            iz = 1 / (1 / Math.sqrt(r2.z) - HORIZON_DEPTH);
        const ex = eye.x * ix,
            ey = eye.y * iy,
            ez = eye.z * iz;

        const horizon = this._horizon;

        if (horizon && horizon.fadeTo > horizon.fadeFrom) {
            gl.uniform3f(u.u_up, horizon.x, horizon.y, horizon.z);
            gl.uniform3f(u.u_fade, horizon.fadeFrom, horizon.fadeTo, horizon.minDrop);
        } else {
            // Every line is whole
            gl.uniform3f(u.u_up, 0, 0, 1);
            gl.uniform3f(u.u_fade, -3, -2, 0);
        }

        gl.uniform3f(u.u_invRadii, ix, iy, iz);
        gl.uniform3f(u.u_eyeSphere, ex, ey, ez);
        gl.uniform1f(u.u_eyeHorizon, Math.sqrt(Math.max(0, ex * ex + ey * ey + ez * ez - 1)));

        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(u.u_grid, 0);

        let calls = 0;

        for (let i = 0; i < count; i++) {
            const draw = draws[i],
                drape = draw.drape,
                lines = drape.lines,
                segment = draw.segment;

            if (!lines.length) {
                continue;
            }

            const grid = this._getGrid(gl, segment);

            if (!grid) {
                continue;
            }

            // The mesh coordinates of the vector tile to the terrain tile
            const s = Math.pow(2, segment.tileZoom - draw.tileZ),
                uvScale = s / GEOMETRY_EXTENT,
                uvOffsetX = draw.tileX * s - segment.tileX,
                uvOffsetY = draw.tileY * s - segment.tileY;

            // The terrain tile in the mesh coordinates
            const size = GEOMETRY_EXTENT / s,
                x0 = -uvOffsetX * size,
                y0 = -uvOffsetY * size;

            // A piece of a line that crosses the border has its other end at most a step out of the tile
            const margin = LINE_STEP * uvScale * 1.5;

            // Pixels in a mesh unit: a vector tile is 512 px wide at its zoom
            const dashScale = (512 * Math.pow(2, styleZoom - draw.tileZ)) / GEOMETRY_EXTENT;

            let bound = false,
                layer: IMVTDecodedGeometryLayer | null = null;

            for (let j = 0; j < lines.length; j++) {
                const d = lines[j],
                    rule = rules[d.rule];

                if (!rule || !(rule.frameWidth > 0) || !(rule.frameAlpha > 0)) {
                    continue;
                }

                // Nothing of the rule in this part of the vector tile
                const m = (rule.frameWidth * 0.5 + 2) / Math.max(dashScale, 1e-9);
                if (!maskHasBox(d.mask, x0 - m, y0 - m, x0 + size + m, y0 + size + m)) {
                    continue;
                }

                if (!bound) {
                    bound = true;

                    const c = segment._relativeCenter;

                    gl.bindTexture(gl.TEXTURE_2D, grid.texture);
                    gl.uniform1f(u.u_gridCells, grid.cells);
                    gl.uniform1f(u.u_uvScale, uvScale);
                    gl.uniform2f(u.u_uvOffset, uvOffsetX, uvOffsetY);
                    gl.uniform1f(u.u_margin, margin);
                    gl.uniform3f(u.u_centerRTE, c.x - eye.x, c.y - eye.y, c.z - eye.z);
                    gl.uniform1f(u.u_dashScale, dashScale);
                }

                if (layer !== d.layer) {
                    layer = d.layer;
                    gl.bindBuffer(gl.ARRAY_BUFFER, getVertexBuffer(gl, drape, layer));
                    gl.vertexAttribPointer(a.a_pos, 2, gl.SHORT, false, LINE_VERTEX_BYTES, 0);
                    gl.vertexAttribPointer(a.a_ext, 4, gl.BYTE, false, LINE_VERTEX_BYTES, 4);
                    gl.vertexAttribPointer(a.a_dist, 1, gl.FLOAT, false, LINE_VERTEX_BYTES, 8);
                }

                const w = rule.frameWidth,
                    alpha = rule.frameAlpha;

                gl.uniform4f(u.u_color, rule.r * alpha, rule.g * alpha, rule.b * alpha, alpha);
                // A line thinner than a pixel is a pixel wide and fainter
                gl.uniform1f(u.u_halfWidth, Math.max(w, edge) * 0.5);
                gl.uniform1f(u.u_thin, Math.min(w / edge, 1));
                gl.uniform2f(u.u_dash, rule.dashOn, rule.dashOff);

                gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, getIndexBuffer(gl, drape, d.indexes));
                gl.drawElements(gl.TRIANGLES, d.indexes.length, gl.UNSIGNED_INT, 0);

                calls++;
            }

            if (bound) {
                drape.usedFrame = frame;
            }
        }

        this.drawCalls = calls;

        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

        r.enableBlendDefault();
        gl.depthFunc(cam.reverseDepthActive ? gl.GREATER : gl.LESS);
        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
    }
}
