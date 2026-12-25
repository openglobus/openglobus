import type { Planet, Renderer, ShaderProgram } from "@openglobus/og";
import type { ILabelState } from "./label";
import {
    DYNAMIC_FLOATS,
    DYNAMIC_STRIDE,
    LabelBuffers,
    OFFSET_COLOR,
    OFFSET_HALO,
    OFFSET_OFFSET,
    OFFSET_PLANE,
    OFFSET_POS_HIGH,
    OFFSET_POS_LOW,
    OFFSET_STYLE,
    OFFSET_TURN,
    OFFSET_UV,
    PICKING_STRIDE,
    STATIC_STRIDE
} from "./labelBuffers";
import { createLabelPickingProgram, createLabelProgram, LABEL_PICKING_PROGRAM, LABEL_PROGRAM } from "./shaders";

// Drawn after the planet's own handlers of the pass
const DRAW_PRIORITY = 1000;

// Quad corners as a triangle strip
const CORNERS = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);

/**
 * Draws the labels of an MVT layer: glyphs of the engine font atlas and dots, as instanced quads
 * in one buffer. Only sizes and opacities are written while the labels fade or the zoom changes,
 * the rest is repacked when the set of the drawn labels changes.
 * @class
 */
export class MVTLabelRenderer {
    public readonly buffers: LabelBuffers;

    /**
     * Opacity of all the labels.
     * @public
     * @type {number}
     */
    public opacity: number;

    /**
     * Depth offset along the camera ray in meters, negative is toward the camera.
     * @public
     * @type {number}
     */
    public depthOffset: number;

    /**
     * Label pixels are tested against the scene depth when the camera looks along the surface.
     * Off, a label is hidden only behind the horizon.
     * @public
     * @type {boolean}
     */
    public depthTest: boolean;

    public pickingEnabled: boolean;

    /**
     * Picking box scale around the label center.
     * @public
     * @type {number}
     */
    public pickingScale: number;

    protected _renderer: Renderer | null;

    protected _planet: Planet | null;

    protected _cornerBuffer: WebGLBuffer | null;

    protected _staticBuffer: WebGLBuffer | null;

    protected _dynamicBuffer: WebGLBuffer | null;

    protected _pickingBuffer: WebGLBuffer | null;

    /** Sizes of the GL buffers, bytes. */
    protected _staticSize: number;

    protected _dynamicSize: number;

    protected _pickingSize: number;

    protected _staticDirty: boolean;

    protected _dynamicDirty: boolean;

    protected _pickingDirty: boolean;

    /** The layer is drawn in the current frame. */
    protected _frame: boolean;

    protected _pickingCallbackId: number;

    // The renderer events tell handlers apart by the function, so every renderer has its own
    protected _onPostForwardPass: () => void;

    constructor() {
        this.buffers = new LabelBuffers();
        this.opacity = 1;
        this.depthOffset = 0;
        this.depthTest = false;
        this.pickingEnabled = true;
        this.pickingScale = 1;

        this._renderer = null;
        this._planet = null;
        this._cornerBuffer = null;
        this._staticBuffer = null;
        this._dynamicBuffer = null;
        this._pickingBuffer = null;
        this._staticSize = 0;
        this._dynamicSize = 0;
        this._pickingSize = 0;
        this._staticDirty = false;
        this._dynamicDirty = false;
        this._pickingDirty = false;
        this._frame = false;
        this._pickingCallbackId = -1;

        this._onPostForwardPass = () => this._draw();
    }

    public get isAttached(): boolean {
        return this._renderer !== null;
    }

    /**
     * Starts drawing with the planet renderer. The renderer has to be initialized.
     * @public
     * @param {Planet} planet - Planet of the layer.
     */
    public attach(planet: Planet) {
        const renderer = planet.renderer;

        if (this._renderer || !renderer || !renderer.handler.gl) {
            return;
        }

        const h = renderer.handler,
            gl = h.gl!;

        // The programs are shared by the layers
        if (!h.programs[LABEL_PROGRAM]) {
            h.addProgram(createLabelProgram());
        }

        if (!h.programs[LABEL_PICKING_PROGRAM]) {
            h.addProgram(createLabelPickingProgram());
        }

        this._renderer = renderer;
        this._planet = planet;

        this._cornerBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._cornerBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, CORNERS, gl.STATIC_DRAW);

        this._staticBuffer = gl.createBuffer();
        this._dynamicBuffer = gl.createBuffer();
        this._pickingBuffer = gl.createBuffer();

        gl.bindBuffer(gl.ARRAY_BUFFER, null);

        this._staticSize = this._dynamicSize = this._pickingSize = 0;
        this._staticDirty = this._dynamicDirty = this._pickingDirty = true;

        renderer.events.on("postforwardpass", this._onPostForwardPass, this, DRAW_PRIORITY);

        this._pickingCallbackId = renderer.addPickingCallback(this, this._drawPicking);
    }

    /**
     * Stops drawing and frees the GL buffers.
     * @public
     */
    public detach() {
        const renderer = this._renderer;

        if (!renderer) {
            return;
        }

        renderer.events.off("postforwardpass", this._onPostForwardPass);
        renderer.removePickingCallback(this._pickingCallbackId);

        const gl = renderer.handler.gl;

        if (gl) {
            gl.deleteBuffer(this._cornerBuffer);
            gl.deleteBuffer(this._staticBuffer);
            gl.deleteBuffer(this._dynamicBuffer);
            gl.deleteBuffer(this._pickingBuffer);
        }

        this._cornerBuffer = this._staticBuffer = this._dynamicBuffer = this._pickingBuffer = null;
        this._pickingCallbackId = -1;
        this._renderer = null;
        this._planet = null;
        this._frame = false;
    }

    /**
     * Sets the drawn labels.
     * @public
     * @param {ILabelState[]} states - Labels.
     */
    public setLabels(states: ILabelState[]) {
        this.buffers.pack(states);
        this._staticDirty = this._dynamicDirty = this._pickingDirty = true;
    }

    /**
     * Updates sizes and opacities of the drawn labels.
     * @public
     */
    public updateDynamic() {
        this.buffers.packDynamic();
        this._dynamicDirty = this._pickingDirty = true;
    }

    /**
     * Lets the labels be drawn in the current frame. The layer calls it every frame it is visible in.
     * @public
     */
    public requestFrame() {
        this._frame = true;
    }

    protected _upload(gl: WebGL2RenderingContext) {
        const b = this.buffers;

        if (this._staticDirty) {
            this._staticDirty = false;
            gl.bindBuffer(gl.ARRAY_BUFFER, this._staticBuffer);
            if (b.staticData.byteLength !== this._staticSize) {
                this._staticSize = b.staticData.byteLength;
                gl.bufferData(gl.ARRAY_BUFFER, b.staticData, gl.DYNAMIC_DRAW);
            } else {
                gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Uint8Array(b.staticData, 0, b.count * STATIC_STRIDE));
            }
        }

        if (this._dynamicDirty) {
            this._dynamicDirty = false;
            gl.bindBuffer(gl.ARRAY_BUFFER, this._dynamicBuffer);
            if (b.dynamicData.byteLength !== this._dynamicSize) {
                this._dynamicSize = b.dynamicData.byteLength;
                gl.bufferData(gl.ARRAY_BUFFER, b.dynamicData, gl.STREAM_DRAW);
            } else {
                gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.dynamicData, 0, b.count * DYNAMIC_FLOATS);
            }
        }
    }

    protected _setAnchorUniforms(gl: WebGL2RenderingContext, program: ShaderProgram) {
        const r = this._renderer!,
            cam = r.activeCamera,
            canvas = r.handler.canvas!,
            u = program.uniforms;

        gl.uniformMatrix4fv(u.viewMatrix, false, cam.getViewMatrix());
        gl.uniformMatrix4fv(u.projectionMatrix, false, cam.getProjectionMatrix());
        gl.uniform3fv(u.eyePositionHigh, cam.eyeHigh);
        gl.uniform3fv(u.eyePositionLow, cam.eyeLow);
        gl.uniform2f(u.viewport, canvas.clientWidth, canvas.clientHeight);
        gl.uniform1f(u.planetRadius2, this._planet!._planetRadius2 || 0);
        gl.uniform1f(u.depthOffset, this.depthOffset);
        gl.uniform1f(u.depthOffsetNear, cam.frustum.depthOffsetNear);
    }

    // With the depth test it is as the engine labels: seen from above nothing hides a label,
    // along the surface the scene depth does
    protected _setDepthFunc(gl: WebGL2RenderingContext) {
        const cam = this._renderer!.activeCamera;
        if (!this.depthTest || cam.slope > 0.5) {
            gl.depthFunc(gl.ALWAYS);
        } else {
            gl.depthFunc(cam.reverseDepthActive ? gl.GEQUAL : gl.LEQUAL);
        }
    }

    protected _restoreDepthFunc(gl: WebGL2RenderingContext) {
        gl.depthFunc(this._renderer!.activeCamera.reverseDepthActive ? gl.GREATER : gl.LESS);
    }

    protected _draw() {
        const r = this._renderer;

        if (!r || !this._frame) {
            return;
        }

        // The nearest frustum is drawn last
        if (r.activeCamera.currentFrustumIndex === 0) {
            this._frame = false;
        }

        const b = this.buffers;
        const fontTexture = r.fontAtlas.textureArray;
        const program = r.handler.programs[LABEL_PROGRAM];

        if (!b.count || !(this.opacity > 0) || !fontTexture || !program) {
            return;
        }

        const gl = r.handler.gl!,
            canvas = r.handler.canvas!;

        program.activate();

        this._upload(gl);

        const u = program.uniforms,
            a = program.attributes;

        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);
        this._setDepthFunc(gl);
        r.enableBlendOneSrcAlpha();

        this._setAnchorUniforms(gl, program);

        gl.uniform1f(u.opacity, this.opacity);
        gl.uniform1f(u.pixelRatio, canvas.clientWidth ? canvas.width / canvas.clientWidth : 1);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, fontTexture);
        gl.uniform1i(u.fontTextureArr, 0);
        gl.uniform4fv(u.sdfParamsArr, r.fontAtlas.sdfParamsArr);

        gl.bindBuffer(gl.ARRAY_BUFFER, this._cornerBuffer);
        gl.vertexAttribPointer(a.a_corner, 2, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, this._staticBuffer);
        gl.vertexAttribPointer(a.a_posHigh, 3, gl.FLOAT, false, STATIC_STRIDE, OFFSET_POS_HIGH);
        gl.vertexAttribPointer(a.a_posLow, 3, gl.FLOAT, false, STATIC_STRIDE, OFFSET_POS_LOW);
        gl.vertexAttribPointer(a.a_plane, 4, gl.FLOAT, false, STATIC_STRIDE, OFFSET_PLANE);
        gl.vertexAttribPointer(a.a_uv, 4, gl.FLOAT, false, STATIC_STRIDE, OFFSET_UV);
        gl.vertexAttribPointer(a.a_offset, 4, gl.FLOAT, false, STATIC_STRIDE, OFFSET_OFFSET);
        gl.vertexAttribPointer(a.a_style, 4, gl.FLOAT, false, STATIC_STRIDE, OFFSET_STYLE);
        gl.vertexAttribPointer(a.a_color, 4, gl.UNSIGNED_BYTE, true, STATIC_STRIDE, OFFSET_COLOR);
        gl.vertexAttribPointer(a.a_halo, 4, gl.UNSIGNED_BYTE, true, STATIC_STRIDE, OFFSET_HALO);

        gl.bindBuffer(gl.ARRAY_BUFFER, this._dynamicBuffer);
        gl.vertexAttribPointer(a.a_dyn, 2, gl.FLOAT, false, DYNAMIC_STRIDE, 0);
        gl.vertexAttribPointer(a.a_turn, 3, gl.FLOAT, false, DYNAMIC_STRIDE, OFFSET_TURN);

        // Halos and dot rings, then fills over them
        gl.uniform1i(u.u_pass, 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);

        gl.uniform1i(u.u_pass, 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);

        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);

        r.enableBlendDefault();
        this._restoreDepthFunc(gl);
        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
    }

    /**
     * Draws the label boxes with their picking colors, the renderer calls it in the picking pass.
     * @protected
     */
    protected _drawPicking() {
        const r = this._renderer;
        const b = this.buffers;

        if (!r || !this.pickingEnabled || !(this.opacity > 0) || !b.count) {
            return;
        }

        const program = r.handler.programs[LABEL_PICKING_PROGRAM];

        if (!program) {
            return;
        }

        const gl = r.handler.gl!;

        if (this._pickingDirty) {
            this._pickingDirty = false;
            b.packPicking(this.pickingScale);
            gl.bindBuffer(gl.ARRAY_BUFFER, this._pickingBuffer);
            if (b.pickingData.byteLength !== this._pickingSize) {
                this._pickingSize = b.pickingData.byteLength;
                gl.bufferData(gl.ARRAY_BUFFER, b.pickingData, gl.DYNAMIC_DRAW);
            } else {
                gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.pickingData, 0, b.pickingCount * 13);
            }
        }

        if (!b.pickingCount) {
            return;
        }

        program.activate();

        const a = program.attributes;

        gl.disable(gl.CULL_FACE);
        gl.depthMask(false);
        this._setDepthFunc(gl);

        this._setAnchorUniforms(gl, program);

        gl.bindBuffer(gl.ARRAY_BUFFER, this._cornerBuffer);
        gl.vertexAttribPointer(a.a_corner, 2, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, this._pickingBuffer);
        gl.vertexAttribPointer(a.a_posHigh, 3, gl.FLOAT, false, PICKING_STRIDE, 0);
        gl.vertexAttribPointer(a.a_posLow, 3, gl.FLOAT, false, PICKING_STRIDE, 12);
        gl.vertexAttribPointer(a.a_box, 4, gl.FLOAT, false, PICKING_STRIDE, 24);
        gl.vertexAttribPointer(a.a_pickingColor, 3, gl.FLOAT, false, PICKING_STRIDE, 40);

        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.pickingCount);

        gl.bindBuffer(gl.ARRAY_BUFFER, null);

        this._restoreDepthFunc(gl);
        gl.depthMask(true);
        gl.enable(gl.CULL_FACE);
    }
}
