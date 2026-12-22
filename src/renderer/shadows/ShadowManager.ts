import { cons } from "../../cons";
import type { DepthCamera } from "../depthCamera/DepthCamera";
import { Framebuffer } from "../../webgl/Framebuffer";
import type { ShaderProgram } from "../../webgl/ShaderProgram";
import type { Renderer } from "../Renderer";
import { DEFAULT_SHADOW_TEXTURE_UNIT_START } from "../textureUnits";
import { ShadowMap } from "./ShadowMap";

export const MAX_SHADOW_MAPS = 8;
export const SHADOW_METHODS = ["HARD", "PCF", "PCF_DISK"] as const;
export type ShadowMethod = (typeof SHADOW_METHODS)[number];

export class ShadowManager {
    protected _renderer: Renderer;
    protected _method: ShadowMethod;
    protected _shadowMaps: ShadowMap[];
    protected _activeShadowMaps: ShadowMap[];

    protected _viewProjData: Float32Array;
    protected _eyeRelData: Float32Array;
    protected _paramsData: Float32Array;
    protected _depthRangeData: Float32Array;
    protected _layerData: Int32Array;
    protected _updateActiveShadowMaps: boolean;

    protected _depthArrayTexture: WebGLTexture | null;

    //
    // One depth buffer for all shadow maps. Saves video memory.
    //
    protected _sharedDepthFramebuffer: Framebuffer | null;

    protected _depthSize: number;
    protected _freeSlots: number[];

    constructor(renderer: Renderer) {
        this._renderer = renderer;
        this._method = "PCF";
        this._shadowMaps = [];
        this._activeShadowMaps = [];

        this._viewProjData = new Float32Array(MAX_SHADOW_MAPS * 16);
        this._eyeRelData = new Float32Array(MAX_SHADOW_MAPS * 3);
        this._paramsData = new Float32Array(MAX_SHADOW_MAPS * 4);
        this._depthRangeData = new Float32Array(MAX_SHADOW_MAPS * 3);
        this._layerData = new Int32Array(MAX_SHADOW_MAPS);
        this._updateActiveShadowMaps = true;

        this._depthArrayTexture = null;
        this._sharedDepthFramebuffer = null;
        this._depthSize = 0;
        this._freeSlots = [];
    }

    /**
     * Shadow filter, sets SHADOW_METHOD of the shaders.
     * @public
     * @type {ShadowMethod}
     */
    public get method(): ShadowMethod {
        return this._method;
    }

    public set method(method: ShadowMethod) {
        if (method === this._method) {
            return;
        }

        this._method = method;
        this._renderer.handler.setProgramDefine("SHADOW_METHOD", `SHADOW_METHOD_${method}`);
        this._renderer.requestRedraw();
    }

    public get activeCount(): number {
        return this._getActiveShadowMaps().length;
    }

    public get depthArrayTexture(): WebGLTexture | null {
        return this._depthArrayTexture;
    }

    public get active(): ShadowMap[] {
        return this._getActiveShadowMaps().slice();
    }

    public add(shadowMap: ShadowMap): number {
        if (shadowMap._slot !== -1) return shadowMap.id;

        const depthCameraHandler = this._renderer.depthCameraHandler;
        const depthCamera = shadowMap.depthCamera;

        if (!depthCameraHandler.initialized) {
            console.warn("ShadowManager.add(): the renderer must be initialized before add()");
            return -1;
        }

        if (this._freeSlots.length === 0 && this._shadowMaps.length >= MAX_SHADOW_MAPS) {
            console.warn(`ShadowManager.add(): max shadow map layers (${MAX_SHADOW_MAPS}) reached`);
            return -1;
        }

        const size = depthCamera.width;
        if (size !== depthCamera.height) {
            console.warn(`ShadowManager.add(): shadow map framebuffer must be square (${size}x${depthCamera.height})`);
            return -1;
        }

        if (!this._ensureDepthArrayTexture(size)) {
            return -1;
        }

        const registered = depthCamera._handlerIndex === -1;
        if (registered) {
            depthCamera.sharedDepthFramebuffer = this._sharedDepthFramebuffer;
            depthCameraHandler.add(depthCamera);
        }

        shadowMap._slot = this._freeSlots.pop()!;
        shadowMap._manager = this;

        if (!this._rebindFramebufferToLayer(shadowMap)) {
            this._restoreFramebufferAttachment(shadowMap);

            this._freeSlots.push(shadowMap._slot);

            shadowMap._slot = -1;
            shadowMap._manager = null;

            if (depthCamera.shadowMap === shadowMap) {
                depthCamera.shadowMap = null;
            }

            if (registered) {
                depthCameraHandler.remove(depthCamera);
            }

            return -1;
        }

        this._shadowMaps.push(shadowMap);
        this._updateActiveShadowMaps = true;
        return shadowMap.id;
    }

    protected _rebindFramebufferToLayer(shadowMap: ShadowMap): boolean {
        const gl = this._renderer.handler.gl;
        if (!gl) return false;

        const fb = shadowMap.depthCamera.framebuffer;
        if (!fb._fbo) return false;

        fb.activate();
        fb.bindOutputTextureLayer(this._depthArrayTexture, shadowMap._slot);
        const status = fb.checkStatus();
        fb.deactivate();

        if (status !== gl.FRAMEBUFFER_COMPLETE) {
            console.warn(`ShadowManager._rebindFramebufferToLayer(): framebuffer incomplete after framebufferTextureLayer
                (status=${fb.statusToText(status)}, slot=${shadowMap._slot}). Check float color-buffer support for RGBA32F.`);
            return false;
        }

        gl.deleteTexture(shadowMap.depthTexture);
        fb.textures = [];

        return true;
    }

    protected _restoreFramebufferAttachment(shadowMap: ShadowMap): void {
        shadowMap.depthCamera.sharedDepthFramebuffer = null;

        const gl = this._renderer.handler.gl;
        if (!gl) return;

        const fb = shadowMap.depthCamera.framebuffer;
        if (!fb._fbo) return;

        const orig = shadowMap.depthTexture;
        fb.activate();
        if (orig) {
            fb.bindOutputTexture(orig);
        } else {
            fb.bindOutputTextureLayer(null, 0);
        }
        fb.deactivate();
    }

    public update(shadowMap: ShadowMap): boolean {
        const index = this._shadowMaps.findIndex((s) => s.id === shadowMap.id);
        if (index === -1) return false;
        this._shadowMaps[index] = shadowMap;
        this._updateActiveShadowMaps = true;
        return true;
    }

    /**
     * Sets the size of all the shadow maps, they share one texture.
     * @param {number} size - Side of a shadow map, in texels.
     */
    public setSize(size: number): void {
        if (!this._shadowMaps.length || size === this._depthSize) {
            return;
        }

        this._deleteDepthArrayTexture();

        if (!this._createDepthArrayTexture(size)) {
            return;
        }

        for (let i = 0; i < this._shadowMaps.length; i++) {
            const shadowMap = this._shadowMaps[i];
            shadowMap._slot = i;
            shadowMap.depthCamera.setSize(size, size);
            this._rebindFramebufferToLayer(shadowMap);
        }

        this._renderer.requestRedraw();
    }

    public getByDepthCamera(depthCamera: DepthCamera): ShadowMap | null {
        for (let i = 0; i < this._shadowMaps.length; i++) {
            if (this._shadowMaps[i].depthCamera === depthCamera) {
                return this._shadowMaps[i];
            }
        }

        return null;
    }

    public remove(shadowMap: ShadowMap): boolean {
        const index = this._shadowMaps.findIndex((s) => s.id === shadowMap.id);
        if (index === -1) return false;

        this._restoreFramebufferAttachment(shadowMap);

        if (shadowMap._slot !== -1) {
            this._freeSlots.push(shadowMap._slot);
            shadowMap._slot = -1;
            shadowMap._manager = null;
        }

        if (shadowMap.depthCamera.shadowMap === shadowMap) {
            shadowMap.depthCamera.shadowMap = null;
        }

        this._shadowMaps.splice(index, 1);
        this._updateActiveShadowMaps = true;

        this._renderer.depthCameraHandler.remove(shadowMap.depthCamera);

        if (!this._shadowMaps.length) {
            this._deleteDepthArrayTexture();
        }

        return true;
    }

    public clear(): void {
        for (let i = 0; i < this._shadowMaps.length; i++) {
            const s = this._shadowMaps[i];
            this._restoreFramebufferAttachment(s);
            s._slot = -1;
            s._manager = null;
            if (s.depthCamera.shadowMap === s) {
                s.depthCamera.shadowMap = null;
            }
            this._renderer.depthCameraHandler.remove(s.depthCamera);
        }
        this._shadowMaps.length = 0;
        this._activeShadowMaps.length = 0;
        this._updateActiveShadowMaps = false;
        this._deleteDepthArrayTexture();

        this._freeSlots.length = 0;
        for (let i = MAX_SHADOW_MAPS - 1; i >= 0; i--) {
            this._freeSlots.push(i);
        }
    }

    public dispose(): void {
        this.clear();
        this._freeSlots.length = 0;
    }

    public bindForward(program: ShaderProgram, textureUnitStart: number = DEFAULT_SHADOW_TEXTURE_UNIT_START): number {
        const gl = this._renderer.handler.gl;
        if (!gl) return 0;

        const u = program.uniforms!;
        const active = this._getActiveShadowMaps();
        const total = active.length;

        if (total === 0) {
            gl.uniform1i(u.u_shadowMapCount!, 0);
            gl.uniform1i(u.u_shadowMapDepthArray!, textureUnitStart);
            return 0;
        }

        const size = total > MAX_SHADOW_MAPS ? MAX_SHADOW_MAPS : total;
        const activeCameraEye = this._renderer.activeCamera.eye;

        for (let i = 0; i < size; i++) {
            const sm = active[i];
            const camera = sm.depthCamera.camera;
            const frustum = camera.frustums[0];
            const mOffset = i * 16;
            const eOffset = i * 3;
            const vOffset = i * 4;

            this._viewProjData.set(camera.getProjectionViewRTEMatrix(), mOffset);

            this._eyeRelData[eOffset] = camera.eye.x - activeCameraEye.x;
            this._eyeRelData[eOffset + 1] = camera.eye.y - activeCameraEye.y;
            this._eyeRelData[eOffset + 2] = camera.eye.z - activeCameraEye.z;

            const rOffset = i * 3;

            this._paramsData[vOffset] = sm.depthCamera.depthBiasWorld;
            this._paramsData[vOffset + 1] = sm.depthCamera.normalBias;
            this._paramsData[vOffset + 2] = 0.0;
            this._paramsData[vOffset + 3] = camera.isOrthographic ? 1.0 : 0.0;

            this._depthRangeData[rOffset] = frustum.near;
            this._depthRangeData[rOffset + 1] = frustum.far;
            this._depthRangeData[rOffset + 2] = sm.depthCamera.texelScale;

            this._layerData[i] = sm._slot;
        }

        gl.uniform1i(u.u_shadowMapCount!, size);
        gl.uniform3f(u.u_shadowMapCameraEye!, activeCameraEye.x, activeCameraEye.y, activeCameraEye.z);
        gl.uniform1iv(u.u_shadowMapLayer!, this._layerData);
        gl.uniformMatrix4fv(u.u_shadowMapViewProjRTE!, false, this._viewProjData);
        gl.uniform3fv(u.u_shadowMapEyeRel!, this._eyeRelData);
        gl.uniform4fv(u.u_shadowMapParams!, this._paramsData);
        gl.uniform3fv(u.u_shadowMapDepthRange!, this._depthRangeData);

        gl.activeTexture(gl.TEXTURE0 + textureUnitStart);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this._depthArrayTexture);
        gl.uniform1i(u.u_shadowMapDepthArray!, textureUnitStart);
        gl.activeTexture(gl.TEXTURE0);

        return size;
    }

    public bindDeferred(
        program: ShaderProgram,
        textureUnitStart: number = DEFAULT_SHADOW_TEXTURE_UNIT_START,
        shadowMapIndex: number = 0
    ): number {
        const gl = this._renderer.handler.gl;
        if (!gl) return 0;

        const u = program.uniforms!;
        const active = this._getActiveShadowMaps();
        const total = active.length;

        if (total === 0 || shadowMapIndex < 0 || shadowMapIndex >= total) {
            gl.uniform1i(u.u_shadowMapCount!, 0);
            gl.uniform1i(u.u_shadowMapDepthArray!, textureUnitStart);
            return 0;
        }

        const sm = active[shadowMapIndex];
        const camera = sm.depthCamera.camera;
        const frustum = camera.frustums[0];
        const activeCameraEye = this._renderer.activeCamera.eye;
        const pvRTE = camera.getProjectionViewRTEMatrix();

        gl.uniform1i(u.u_shadowMapCount, 1);
        gl.uniform3f(u.u_shadowMapCameraEye, activeCameraEye.x, activeCameraEye.y, activeCameraEye.z);
        gl.uniform1i(u.u_shadowMapLayer, sm._slot);
        gl.uniformMatrix4fv(u.u_shadowMapViewProjRTE, false, pvRTE);
        gl.uniform3f(
            u.u_shadowMapEyeRel,
            camera.eye.x - activeCameraEye.x,
            camera.eye.y - activeCameraEye.y,
            camera.eye.z - activeCameraEye.z
        );
        gl.uniform4f(
            u.u_shadowMapParams,
            sm.depthCamera.depthBiasWorld,
            sm.depthCamera.normalBias,
            0.0,
            camera.isOrthographic ? 1.0 : 0.0
        );
        gl.uniform3f(u.u_shadowMapDepthRange, frustum.near, frustum.far, sm.depthCamera.texelScale);
        gl.activeTexture(gl.TEXTURE0 + textureUnitStart);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this._depthArrayTexture);
        gl.uniform1i(u.u_shadowMapDepthArray!, textureUnitStart);
        gl.activeTexture(gl.TEXTURE0);

        return 1;
    }

    protected _deleteDepthArrayTexture(): void {
        if (this._depthArrayTexture) {
            this._renderer.handler.gl?.deleteTexture(this._depthArrayTexture);
        }
        this._sharedDepthFramebuffer?.destroy();
        this._depthArrayTexture = null;
        this._depthSize = 0;
    }

    protected _ensureDepthArrayTexture(size: number): boolean {
        if (!this._shadowMaps.length && this._depthSize !== size) {
            this._deleteDepthArrayTexture();
        }

        if (this._depthArrayTexture) {
            if (this._depthSize !== size) {
                cons.logWrn(
                    `ShadowManager: depth array texture size mismatch (have ${this._depthSize}, got ${size}). ` +
                        `All shadow maps must share the same framebuffer size.`
                );
                return false;
            }
            return true;
        }

        return this._createDepthArrayTexture(size);
    }

    protected _createDepthArrayTexture(size: number): boolean {
        const h = this._renderer.handler;
        if (!h.gl) return false;

        const tex = h.createEmptyTexture2DArrayExt(
            size,
            size,
            MAX_SHADOW_MAPS,
            h.floatTextureFilter,
            "R32F",
            "CLAMP_TO_EDGE",
            1
        );

        if (!tex) return false;

        if (!this._sharedDepthFramebuffer) {
            this._sharedDepthFramebuffer = new Framebuffer(h, {
                width: size,
                height: size,
                depthComponent: this._renderer.depthComponent,
                targets: []
            });
        }

        this._sharedDepthFramebuffer.setSize(size, size);

        this._depthArrayTexture = tex;
        this._depthSize = size;
        this._freeSlots.length = 0;
        for (let i = MAX_SHADOW_MAPS - 1; i >= this._shadowMaps.length; i--) {
            this._freeSlots.push(i);
        }
        return true;
    }

    protected _collectActiveShadowMaps(): ShadowMap[] {
        const active: ShadowMap[] = [];

        for (let i = 0; i < this._shadowMaps.length; i++) {
            const shadowMap = this._shadowMaps[i];
            if (!shadowMap.enabled) continue;

            active.push(shadowMap);
        }

        return active;
    }

    protected _getActiveShadowMaps(): ShadowMap[] {
        if (!this._updateActiveShadowMaps) return this._activeShadowMaps;

        this._activeShadowMaps = this._collectActiveShadowMaps();
        this._updateActiveShadowMaps = false;

        return this._activeShadowMaps;
    }
}
