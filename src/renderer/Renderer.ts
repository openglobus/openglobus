import { Camera } from "../camera/Camera";
import { Control } from "../control/Control";
import { cons } from "../cons";
import { createRendererEvents } from "./RendererEvents";
import type { IBaseInputState, RendererEventsHandler } from "./RendererEvents";
import { depth } from "../shaders/depth";
import { depthPack, DEPTH_QUERY_WINDOW, MAX_DEPTH_QUERY_POINTS } from "../shaders/depthPack";
import { EntityCollection } from "../entity/EntityCollection";
import { Framebuffer, Multisample, ShaderProgram } from "../webgl/index";
import { FontAtlas } from "../utils/FontAtlas";
import { Handler } from "../webgl/Handler";
import type { WebGLBufferExt, WebGLTextureExt } from "../webgl/Handler";
import { input } from "../input/input";
import { isEmpty } from "../utils/shared";
import { linearToSrgbArr, srgbToLinearArr } from "../utils/colorSpace";
import { LabelWorker } from "../entity/label/LabelWorker";
import { MAX_FLOAT, randomi } from "../math";
import { Scene } from "../scene/Scene";
import { screenFrame } from "../shaders/screenFrame";
import { toneMappingProgram } from "../shaders/tone_mapping/toneMapping";
import {
    LIGHTING_FEATURE_CASCADE_SHADOWS,
    LIGHTING_FEATURE_PROJECTORS,
    LIGHTING_FEATURE_SHADOW_MAPS
} from "../shaders/common/uniforms";
import type { IDeferredShadingPass } from "./IDeferredShadingPass";
import type { ITransparencyPass } from "./ITransparencyPass";
import { PhongDeferredShading } from "./PhongDeferredShading";
import { ProjectorManager } from "./projectors/ProjectorManager";
import { CascadeShadowManager } from "./cascadeShadows/CascadeShadowManager";
import { ShadowManager } from "./shadows/ShadowManager";
import { DepthCameraHandler } from "./depthCamera/DepthCameraHandler";
import { TextureResourceManager } from "../utils/TextureResourceManager";
import type { RendererTextureRequest } from "../utils/TextureResourceManager";
import { WOITPass } from "./WOITPass";
import { TextureAtlas } from "../utils/TextureAtlas";
import { Vec2 } from "../math/Vec2";
import { Vec3 } from "../math/Vec3";
import type { NumberArray3 } from "../math/Vec3";
import { Vec4 } from "../math/Vec4";
import type { NumberArray4 } from "../math/Vec4";
import type { Mat4 } from "../math/Mat4";

/** Formats of the forward and HDR render targets, see IRendererParams.hdrFormat. */
export type HdrFormat = "RGBA16F" | "RGBA8" | "SRGB8_ALPHA8";

const HDR_FORMATS: HdrFormat[] = ["RGBA16F", "RGBA8", "SRGB8_ALPHA8"];

/**
 * The hdrFormat option as a supported format, RGBA16F when it is missing or unknown.
 * @param {string} [format] - Requested format.
 * @returns {HdrFormat}
 */
export function normalizeHdrFormat(format?: string): HdrFormat {
    if (!format) return "RGBA16F";
    const upper = format.toUpperCase() as HdrFormat;
    if (HDR_FORMATS.includes(upper)) return upper;
    cons.logWrn(`Renderer: hdrFormat "${format}" is not supported, using RGBA16F`);
    return "RGBA16F";
}

export interface IRendererParams {
    controls?: Control[];
    msaa?: number;
    hdrFormat?: HdrFormat;
    autoActivate?: boolean;
    deferredDisabled?: boolean;
    fontsSrc?: string;
    gamma?: number;
    exposure?: number;
    frameOpacity?: number;
    toneMapping?: string;
    dpi?: number;
    clearColor?: [number, number, number, number];
    lightPosition?: NumberArray3;
    lightAmbient?: NumberArray3;
    lightDiffuse?: NumberArray3;
    lightSpecular?: NumberArray4;
    idleMode?: boolean;
}

interface IPickingObject {
    _pickingColor?: Vec3;
    _pickingColorU?: Float32Array;
}

interface IFrameCallbackHandler {
    id: number;
    callback: Function;
    sender: any;
}

const MSAA_DEFAULT = 0;

const PICKING_READ_INTERVAL = 200;

let __pickingCallbackCounter__ = 0;

let __depthCallbackCounter__ = 0;

let _tempDepth_ = new Float32Array(2);

let _tempPackedDepth_ = new Uint8Array(4);

let _tempDepthTexel_ = new Float32Array(2);

/**
 * How the depth buffer gets to the CPU:
 * "full"   - the whole depth framebuffer, the frustum RGBA8 and the depth RGBA16F (read as RGBA/FLOAT) attachments;
 * "packed" - the whole depth framebuffer, packed by a shader into one RGBA8 target (4 bytes per texel);
 * "query"  - only a DEPTH_QUERY_WINDOW texel window around the mouse and the texels under the touch, the screen
 *            center, Renderer.depthQueryPoints and the async request points, packed into a small RGBA8 target.
 *            It is read every frame while the pointer moves. A point that was not read gets undefined, except
 *            while a mouse button press, a wheel, a double click or a touch start is handled (a grab, a zoom
 *            take the point under the pointer there): then the point is read synchronously.
 */
export type DepthReadMode = "full" | "packed" | "query";

interface IDepthQuery {
    // depth framebuffer texel coordinates, x, y pairs
    points: Float32Array;
    // lower left texel of the window around the mouse
    windowX: number;
    windowY: number;
}

interface IDepthReadRequest {
    callback: () => void;
    points?: Vec2[];
    wholeFrame: boolean;
}

/**
 * High-level WebGL interface that runs the WebGL handler in real time.
 * @class
 * @param {Handler | string | HTMLCanvasElement} handler - WebGL handler instance or canvas target selector/element.
 * @param {IRendererParams} [params={}] - Renderer parameters:
 *     - controls: Control instances to add to the renderer
 *     - msaa: MSAA (Multi-Sample Anti-Aliasing) level
 *     - autoActivate: Start rendering automatically after creation
 *     - deferredDisabled: Disable deferred shading pipeline and render deferred objects with forward shaders
 *     - fontsSrc: Path to font resources
 *     - gamma: Gamma correction value
 *     - exposure: HDR exposure value
 *     - frameOpacity: Scene objects opacity used with transparentBackground to achieve an AR effect
 *     - toneMapping: HDR tone mapping operator
 *     - dpi: Device pixel ratio
 *     - clearColor: RGBA clear color array
 *     - lightPosition: Light position `[x, y, z]`
 *     - lightAmbient: Light ambient color `[r, g, b]`
 *     - lightDiffuse: Light diffuse color `[r, g, b]`
 *     - lightSpecular: Light specular `[r, g, b, shininess]`
 * @fires predraw - Triggered before each frame is rendered.
 * @fires resize - Triggered when the canvas is resized.
 * @fires mousemove - Triggered when the mouse moves over the canvas.
 * @fires mousestop - Triggered when the mouse stops moving.
 * @fires lclick - Triggered on left mouse button click.
 * @fires rclick - Triggered on right mouse button click.
 * @fires mclick - Triggered on middle mouse button click.
 * @fires ldblclick - Triggered on left mouse button double-click.
 * @fires rdblclick - Triggered on right mouse button double-click.
 * @fires mdblclick - Triggered on middle mouse button double-click.
 * @fires lup - Triggered when the left mouse button is released.
 * @fires rup - Triggered when the right mouse button is released.
 * @fires mup - Triggered when the middle mouse button is released.
 * @fires ldown - Triggered when the left mouse button is pressed.
 * @fires rdown - Triggered when the right mouse button is pressed.
 * @fires mdown - Triggered when the middle mouse button is pressed.
 * @fires lhold - Triggered while the left mouse button is held.
 * @fires rhold - Triggered while the right mouse button is held.
 * @fires mhold - Triggered while the middle mouse button is held.
 * @fires mousewheel - Triggered on mouse wheel scroll.
 * @fires touchstart - Triggered on touch start.
 * @fires touchend - Triggered on the touch end.
 * @fires touchcancel - Triggered on touch cancel.
 * @fires touchmove - Triggered on touch move.
 * @fires doubletouch - Triggered on double touch.
 * @fires touchleave - Triggered when touch leaves the canvas.
 * @fires touchenter - Triggered when touch enters the canvas.
 */

export interface HTMLDivElementExt extends HTMLDivElement {
    attributions?: HTMLElement;
}

class Renderer {
    /**
     * Div element with WebGL canvas. Assigned in Globe class.
     * @public
     * @type {HTMLElement | null}
     */
    public div: HTMLDivElementExt | null;

    /**
     * Where dialogs or any other external elements are put.
     */
    public uiContainer: HTMLElement | null;

    protected _topLeftContainer: HTMLDivElement;

    protected _topRightContainer: HTMLDivElement;

    protected _bottomRightContainer: HTMLDivElement;

    /**
     * WebGL handler context.
     * @public
     * @type {Handler}
     */
    public handler: Handler;

    protected _exposure: number;
    protected _gamma: number;
    protected _whitepoint: number;
    protected _toneMapping: string;
    protected _brightThreshold: number;

    /**
     * Render nodes drawing queue.
     * @public
     * @type {Array.<Scene>}
     */
    public _scenesArr: Scene[];

    /**
     * Render nodes store for the comfortable access by the node name.
     * @public
     * @type {Object.<Scene>}
     */
    public scenes: Record<string, Scene>;

    /**
     * Current active camera.
     * @public
     * @type {Camera}
     */
    public activeCamera: Camera;

    /**
     * Renderer events. Represents interface for setting events like mousemove, predraw, keypress etc.
     * @public
     * @type {RendererEvents}
     */
    public events: RendererEventsHandler;

    /**
     * Controls array.
     * @public
     * @type {Object}
     */
    public controls: Record<string, Control>;

    /**
     * Provides exchange between controls.
     * @public
     * @type {any}
     */
    public controlsBag: any;

    /**
     * Hash table for drawing objects.
     * @public
     * @type {Map<string, any>}
     */
    public colorObjects: Map<string, any>;

    /**
     * Color picking objects rendering queue.
     * @type {Function[]}
     */
    protected _pickingCallbacks: IFrameCallbackHandler[];

    /**
     * Picking objects (labels and billboards) framebuffer.
     * @public
     * @type {Framebuffer}
     */
    public pickingFramebuffer: Framebuffer | null;

    /**
     * Depth objects rendering queue.
     * @type {Function[]}
     */
    protected _depthCallbacks: IFrameCallbackHandler[];

    public depthFramebuffer: Framebuffer | null;

    protected _msaa: number;

    protected _internalFormat: string;

    protected _hdrFormat: HdrFormat;
    protected _depthComponent: string;

    protected _depthRefreshRequired: boolean;
    protected _depthReadInverseProjectionViews: Mat4[] = [];

    protected _depthReadMode: DepthReadMode = "full";

    // "packed" mode target, the depth framebuffer size
    protected _depthPackFramebuffer: Framebuffer | null = null;

    // "query" mode target, see depthPack
    protected _depthQueryFramebuffer: Framebuffer | null = null;

    // The points and the window of the last finished "query" read
    protected _depthQueryRead: IDepthQuery | null = null;

    // The "packed" or "query" target of the last finished read, readDepth takes the data from it
    protected _depthLastReadFramebuffer: Framebuffer | null = null;

    // Async depth requests, served by the read at the end of the next frame
    protected _depthReadRequests: IDepthReadRequest[] = [];

    // "query" mode: true while the input events that take the point under the pointer are handled
    protected _depthSyncAllowed: boolean = false;

    // The last synchronous "query" read, valid until the next frame is drawn
    protected _depthSyncTexel: Float32Array = new Float32Array([-1, -1]);
    protected _depthSyncData: Uint8Array = new Uint8Array(4);
    protected _depthSyncInverseProjectionViews: Mat4[] = [];

    /**
     * "query" depth read mode: the number of synchronous reads of the points that were not read.
     * @public
     * @type {number}
     */
    public depthQuerySyncReads: number = 0;

    /**
     * Extra screen points (canvas pixels) to read the depth at in the "query" depth read mode,
     * besides the mouse, the touch and the screen center.
     * @public
     * @type {Vec2[]}
     */
    public depthQueryPoints: Vec2[] = [];

    /**
     * "query" depth read mode: the number of depth requests for a point that was not read
     * (and was not read synchronously).
     * @public
     * @type {number}
     */
    public depthQueryMisses: number = 0;

    protected _pickingReadAt: number;

    // The pointer has moved since the last picking readback, it is made when the interval passes
    protected _pickingReadPending: boolean;

    /**
     * Forward render target. Without MSAA it is a texture the tone mapping reads directly;
     * with MSAA it is multisampled renderbuffers resolved into hdrFramebuffer every frame.
     */
    public forwardFramebuffer: Multisample | Framebuffer | null;
    protected hdrFramebuffer: Framebuffer | null;

    public deferredDisabled: boolean;
    protected _frameOpacity: number;
    public deferredShadingPass: IDeferredShadingPass;
    public transparencyPass: ITransparencyPass;

    protected toneMappingFramebuffer: Framebuffer | null;

    protected _initialized: boolean;

    /**
     * Texture atlas for the billboard images.
     * @public
     * @type {TextureAtlas}
     */
    public billboardsTextureAtlas: TextureAtlas;

    /**
     * Texture font atlas for the font families and styles.
     * @public
     * @type {FontAtlas}
     */
    public fontAtlas: FontAtlas;

    /**
     * Texture atlas for the rays, polylines, and strips entities.
     * @public
     * @type {TextureAtlas}
     */
    public strokeTextureAtlas: TextureAtlas;

    protected _entityCollections: EntityCollection[][];

    protected _currentOutput: string;

    public labelWorker: LabelWorker;

    public screenDepthFramebuffer: Framebuffer | null;

    public screenFramePositionBuffer: WebGLBufferExt | null;

    public screenTexture: Record<string, WebGLTexture>;

    public outputTexture: WebGLTexture | null;

    public clearColor: Float32Array;
    protected _textureResourceManager: TextureResourceManager;

    public _lightPosition: Float32Array;
    public _lightAmbient: Float32Array;
    public _lightDiffuse: Float32Array;
    public _lightSpecular: Float32Array;
    public projectors: ProjectorManager;
    public cascadeShadowManager: CascadeShadowManager;
    public shadows: ShadowManager;
    public depthCameraHandler: DepthCameraHandler;

    //public lightColor: Float32Array;
    //public lightIntensity: number;

    constructor(handler: Handler | string | HTMLCanvasElement, params: IRendererParams = {}) {
        this.div = null;
        this.uiContainer = null;
        this._topLeftContainer = document.createElement("div");
        this._topRightContainer = document.createElement("div");
        this._bottomRightContainer = document.createElement("div");
        this._topLeftContainer.classList.add("og-control-container", "og-control-container__top-left");
        this._topRightContainer.classList.add("og-control-container", "og-control-container__top-right");
        this._bottomRightContainer.classList.add("og-control-container", "og-control-container__bottom-right");

        if (handler instanceof Handler) {
            this.handler = handler;
            if (params.idleMode !== undefined) {
                this.handler.idleMode = params.idleMode;
            }
        } else {
            this.handler = new Handler(handler, {
                pixelRatio: params.dpi || window.devicePixelRatio + 0.15,
                autoActivate: true,
                idleMode: params.idleMode
            });
        }

        this.clearColor = new Float32Array(params.clearColor || [0, 0, 0, 1]);

        this._lightPosition = new Float32Array(params.lightPosition || [1, 1, 1]);
        this._lightAmbient = new Float32Array(3);
        this._lightDiffuse = new Float32Array(3);
        this._lightSpecular = new Float32Array(4);
        this.projectors = new ProjectorManager(this);
        this.cascadeShadowManager = new CascadeShadowManager(this);
        this.shadows = new ShadowManager(this);
        this.depthCameraHandler = new DepthCameraHandler(this);

        this.lightAmbient = params.lightAmbient || [0.2, 0.2, 0.2];
        this.lightDiffuse = params.lightDiffuse || [1, 1, 1];
        this.lightSpecular = params.lightSpecular || [0.00063, 0.00055, 0.00032, 18.0];

        this._exposure = params.exposure || 1;

        this._gamma = params.gamma || 2.2;

        this._whitepoint = 1.0;

        this._toneMapping = params.toneMapping || "TONE_MAPPING_REINHARD_WHITE";

        this._brightThreshold = 0.9;

        this._scenesArr = [];

        this.scenes = {};

        this.activeCamera = new Camera({
            width: this.handler.canvas?.width,
            height: this.handler.canvas?.height,
            eye: new Vec3(0, 0, 0),
            look: new Vec3(0, 0, -1),
            up: new Vec3(0, 1, 0)
        });

        this.activeCamera.onViewChange = () => this.requestRedraw();

        this.events = createRendererEvents(this);

        this.controls = {};

        if (params.controls) {
            for (let i in params.controls) {
                this.controls[params.controls[i].name] = params.controls[i];
            }
        }

        this.controlsBag = {};

        this.colorObjects = new Map<string, any>();

        this._pickingCallbacks = [];

        this.pickingFramebuffer = null;

        this._depthCallbacks = [];

        this.depthFramebuffer = null;

        this._depthRefreshRequired = false;

        this._pickingReadAt = 0;

        this._pickingReadPending = false;

        let urlParams = new URLSearchParams(location.search);
        let msaaParam = urlParams.get("og_msaa");
        if (msaaParam) {
            this._msaa = Number(urlParams.get("og_msaa"));
        } else {
            this._msaa = params.msaa != undefined ? params.msaa : MSAA_DEFAULT;
        }

        this._internalFormat = "RGBA16F";
        this._hdrFormat = normalizeHdrFormat(params.hdrFormat);
        this._depthComponent = "DEPTH_COMPONENT24";

        this.forwardFramebuffer = null;
        this.hdrFramebuffer = null;

        this.deferredDisabled = params.deferredDisabled ?? false;
        this._frameOpacity = params.frameOpacity ?? 1.0;
        this.deferredShadingPass = new PhongDeferredShading(this);
        this.transparencyPass = new WOITPass(this);

        this.toneMappingFramebuffer = null;

        this._initialized = false;

        /**
         * Texture atlas for the billboard images.
         * @public
         * @type {TextureAtlas}
         */
        this.billboardsTextureAtlas = new TextureAtlas(1024, 1024, "srgb");

        /**
         * Texture font atlas for the font families and styles.
         * @public
         * @type {FontAtlas}
         */
        this.fontAtlas = new FontAtlas(params.fontsSrc);

        /**
         * Texture atlas for the rays, polylines, and strips.
         * @public
         * @type {TextureAtlas}
         */
        this.strokeTextureAtlas = new TextureAtlas(256, 256, "srgb");

        this._entityCollections = [[]];

        this._currentOutput = "screen";

        this.labelWorker = new LabelWorker(4);

        this.screenDepthFramebuffer = null;

        this.screenFramePositionBuffer = null;

        this.screenTexture = {};

        this.outputTexture = null;
        this._textureResourceManager = new TextureResourceManager(this.handler);

        if (params.autoActivate || isEmpty(params.autoActivate)) {
            this.start();
        }
    }

    public enableBlendOneSrcAlpha() {
        let gl = this.handler.gl!;
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        //gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    public set lightAmbient(lightAmbient: NumberArray3 | Float32Array) {
        const linear = srgbToLinearArr([lightAmbient[0], lightAmbient[1], lightAmbient[2]]);
        this._lightAmbient[0] = linear[0];
        this._lightAmbient[1] = linear[1];
        this._lightAmbient[2] = linear[2];
        this.requestRedraw();
    }

    public get lightAmbient(): NumberArray3 {
        return linearToSrgbArr([this._lightAmbient[0], this._lightAmbient[1], this._lightAmbient[2]]);
    }

    public set lightDiffuse(lightDiffuse: NumberArray3 | Float32Array) {
        const linear = srgbToLinearArr([lightDiffuse[0], lightDiffuse[1], lightDiffuse[2]]);
        this._lightDiffuse[0] = linear[0];
        this._lightDiffuse[1] = linear[1];
        this._lightDiffuse[2] = linear[2];
        this.requestRedraw();
    }

    public get lightDiffuse(): NumberArray3 {
        return linearToSrgbArr([this._lightDiffuse[0], this._lightDiffuse[1], this._lightDiffuse[2]]);
    }

    public set lightSpecular(lightSpecular: NumberArray4 | Float32Array) {
        const linear = srgbToLinearArr([lightSpecular[0], lightSpecular[1], lightSpecular[2]]);
        this._lightSpecular[0] = linear[0];
        this._lightSpecular[1] = linear[1];
        this._lightSpecular[2] = linear[2];
        this._lightSpecular[3] = lightSpecular[3];
        this.requestRedraw();
    }

    public get lightSpecular(): NumberArray4 {
        const srgb = linearToSrgbArr([this._lightSpecular[0], this._lightSpecular[1], this._lightSpecular[2]]);
        return [srgb[0], srgb[1], srgb[2], this._lightSpecular[3]];
    }

    /**
     * HDR exposure.
     * @public
     * @type {number}
     */
    public set exposure(exposure: number) {
        if (this._exposure !== exposure) {
            this._exposure = exposure;
            this.requestRedraw();
        }
    }

    public get exposure(): number {
        return this._exposure;
    }

    /**
     * Gamma correction value.
     * @public
     * @type {number}
     */
    public set gamma(gamma: number) {
        if (this._gamma !== gamma) {
            this._gamma = gamma;
            this.requestRedraw();
        }
    }

    public get gamma(): number {
        return this._gamma;
    }

    /**
     * Tone mapping white point.
     * @public
     * @type {number}
     */
    public set whitepoint(whitepoint: number) {
        if (this._whitepoint !== whitepoint) {
            this._whitepoint = whitepoint;
            this.requestRedraw();
        }
    }

    public get whitepoint(): number {
        return this._whitepoint;
    }

    /**
     * Scene objects opacity used with transparentBackground to achieve an AR effect.
     * @public
     * @type {number}
     */
    public set frameOpacity(frameOpacity: number) {
        if (this._frameOpacity !== frameOpacity) {
            this._frameOpacity = frameOpacity;
            this.requestRedraw();
        }
    }

    public get frameOpacity(): number {
        return this._frameOpacity;
    }

    /**
     * Bloom bright pass threshold.
     * @public
     * @type {number}
     */
    public set brightThreshold(brightThreshold: number) {
        if (this._brightThreshold !== brightThreshold) {
            this._brightThreshold = brightThreshold;
            this.requestRedraw();
        }
    }

    public get brightThreshold(): number {
        return this._brightThreshold;
    }

    /**
     * Sets HDR tone mapping operator and recompiles tone mapping shader.
     * @public
     * @param {string} operator - Tone mapping operator name.
     */
    public setToneMapping(operator: string): this {
        if (this._toneMapping === operator) {
            return this;
        }

        this._toneMapping = operator;

        if (this.handler.programs.toneMapping) {
            this.handler.removeProgram("toneMapping");
            this.handler.addProgram(toneMappingProgram(this._toneMapping));
        }

        this.requestRedraw();

        return this;
    }

    /**
     * Returns HDR tone mapping operator.
     * @public
     * @returns {string}
     */
    public getToneMapping(): string {
        return this._toneMapping;
    }

    public enableBlendDefault() {
        let gl = this.handler.gl!;
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
    }

    public enableBlendWoit() {
        let gl = this.handler.gl!;
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    }

    /**
     * Sets depth compare and clear value for the camera (reverse-Z vs classic).
     * Pass null to restore the classic depth state:
     * depthFunc(LESS), clearDepth(1), and clip-control NEGATIVE_ONE_TO_ONE.
     */
    public applyDepthForCamera(camera: Camera | null = this.activeCamera) {
        let h = this.handler;
        let gl = h.gl;
        if (!gl) return;

        if (camera?.reverseDepthActive) {
            h.setClipControlZeroToOne(true);
            gl.depthFunc(gl.GREATER);
            gl.clearDepth(0);
        } else {
            h.setClipControlZeroToOne(false);
            gl.depthFunc(gl.LESS);
            gl.clearDepth(1);
        }
    }

    public setRelativeCenter(c?: Vec3) {
        this.events.dispatch(this.events.changerelativecenter, c || this.activeCamera.eye);
        this.requestRedraw();
    }

    /**
     * Enables or disables renderer events.
     * @public
     * @param {boolean} activity - Events activity flag.
     */
    public setEventsActivity(activity: boolean) {
        this.events.active = activity;
    }

    public addDepthCallback(sender: any, callback: Function) {
        let id = __depthCallbackCounter__++;
        this._depthCallbacks.push({
            id: id,
            callback: callback,
            sender: sender
        });
        return id;
    }

    public removeDepthCallback(id: number) {
        for (let i = 0; i < this._depthCallbacks.length; i++) {
            if (id === this._depthCallbacks[i].id) {
                this._depthCallbacks.splice(i, 1);
                break;
            }
        }
    }

    /**
     * Adds a picking render callback.
     * @public
     * @param {any} sender - Callback context.
     * @param {Function} callback - Render callback function.
     * @returns {number} Callback ID.
     */
    public addPickingCallback(sender: any, callback: Function) {
        let id = __pickingCallbackCounter__++;
        this._pickingCallbacks.push({
            id: id,
            callback: callback,
            sender: sender
        });
        return id;
    }

    /**
     * Removes a picking render callback.
     * @public
     * @param {number} id - Callback ID to remove.
     */
    public removePickingCallback(id: number) {
        for (let i = 0; i < this._pickingCallbacks.length; i++) {
            if (id === this._pickingCallbacks[i].id) {
                this._pickingCallbacks.splice(i, 1);
                break;
            }
        }
    }

    public getPickingObject<T>(r: number, g: number, b: number): T {
        return this.colorObjects.get(`${r}_${g}_${b}`);
    }

    public getPickingObjectArr<T>(arr: NumberArray3 | Uint8Array): T {
        return this.colorObjects.get(`${arr[0]}_${arr[1]}_${arr[2]}`);
    }

    public getPickingObject3v<T>(vec: Vec3 | Vec4): T {
        return this.colorObjects.get(`${vec.x}_${vec.y}_${vec.z}`);
    }

    /**
     * Assigns a picking color to an object.
     * @public
     * @param {Object} obj - Object that receives a picking color.
     */
    public assignPickingColor<T>(obj: T & IPickingObject) {
        if (!obj._pickingColor || obj._pickingColor.isZero()) {
            let r = 0,
                g = 0,
                b = 0;
            let str = "0_0_0";
            while (!(r || g || b) || this.colorObjects.has(str)) {
                r = randomi(1, 255);
                g = randomi(1, 255);
                b = randomi(1, 255);
                str = `${r}_${g}_${b}`;
            }

            if (!obj._pickingColor) {
                obj._pickingColor = new Vec3(r, g, b);
            } else {
                obj._pickingColor.set(r, g, b);
            }

            obj._pickingColorU = new Float32Array([r / 255, g / 255, b / 255]);

            this.colorObjects.set(str, obj);
        }
    }

    /**
     * Removes the picking color from an object.
     * @public
     * @param {Object} obj - Object to clear the picking color from.
     */
    public clearPickingColor<T>(obj: T & IPickingObject) {
        if (obj._pickingColor && !obj._pickingColor.isZero()) {
            let c = obj._pickingColor;
            if (!c.isZero()) {
                this.colorObjects.delete(`${c.x}_${c.y}_${c.z}`);
                c.x = c.y = c.z = 0;
            }
        }
    }

    public get viewportWidth(): number {
        return this.handler.canvas!.width;
    }

    public get viewportHeight(): number {
        return this.handler.canvas!.height;
    }

    public get internalFormat(): string {
        return this._internalFormat;
    }

    public get depthComponent(): string {
        return this._depthComponent;
    }

    /**
     * Format of the forward and HDR render targets (IRendererParams.hdrFormat).
     * @public
     * @returns {HdrFormat}
     */
    public get hdrFormat(): HdrFormat {
        return this._hdrFormat;
    }

    /**
     * Lighting features with something active, a variant mask of LIGHTING_FEATURE_* bits: programs
     * with lighting feature switches draw with program.variant(renderer.activeLightingFeatures).
     * @public
     * @returns {number}
     */
    public get activeLightingFeatures(): number {
        return (
            (this.projectors.activeCount > 0 ? LIGHTING_FEATURE_PROJECTORS : 0) |
            (this.shadows.activeCount > 0 ? LIGHTING_FEATURE_SHADOW_MAPS : 0) |
            (this.cascadeShadowManager.activeCount > 0 ? LIGHTING_FEATURE_CASCADE_SHADOWS : 0)
        );
    }

    /**
     * Binds the lighting features (projectors, shadows) to a program, the ones its feature variant
     * has. Texture units left undefined take each manager's default.
     * @public
     * @param {ShaderProgram} program - Activated program.
     * @param {number} [projectorUnit] - First texture unit for projectors.
     * @param {number} [shadowUnit] - Texture unit for shadow maps.
     * @param {number} [cascadeUnit] - Texture unit for cascade shadows.
     */
    public bindLightingFeatures(
        program: ShaderProgram,
        projectorUnit?: number,
        shadowUnit?: number,
        cascadeUnit?: number
    ) {
        const u = program.uniforms;
        if (u.u_projectorCount) {
            this.projectors.bindForward(program, projectorUnit);
        }
        if (u.u_shadowMapCount) {
            this.shadows.bindForward(program, shadowUnit);
        }
        if (u.u_cascadeShadowCount) {
            this.cascadeShadowManager.bindForward(program, cascadeUnit);
        }
    }

    /**
     * Returns the canvas client width.
     * @public
     * @returns {number}
     */
    public getWidth(): number {
        return this.handler.canvas!.clientWidth;
    }

    /**
     * Returns the canvas client height.
     * @public
     * @returns {number}
     */
    public getHeight(): number {
        return this.handler.canvas!.clientHeight;
    }

    /**
     * Returns the canvas viewport center.
     * @public
     * @returns {Vec2}
     */
    public getViewportCenter(): Vec2 {
        let cnv = this.handler.canvas!;
        return new Vec2(Math.round(cnv.width * 0.5), Math.round(cnv.height * 0.5));
    }

    /**
     * Adds a control to the renderer.
     * @public
     * @param {Control} control - Control.
     */
    public addControl(control: Control) {
        control.addTo(this);
        this.requestRedraw();
    }

    /**
     * Adds an array of controls to the renderer.
     * @public
     * @param {Array.<Control>} cArr - Control array.
     */
    public addControls(cArr: Control[]) {
        for (let i = 0; i < cArr.length; i++) {
            cArr[i].addTo(this);
        }
    }

    /**
     * Removes a control from the renderer.
     * @public
     * @param {Control} control - Control.
     */
    public removeControl(control: Control) {
        control.remove();
    }

    public isInitialized(): boolean {
        return this._initialized;
    }

    protected _appendControlContainers() {
        const rootContainer = this.div || this.handler.canvas?.parentElement || document.body;

        if (this._topLeftContainer.parentElement !== rootContainer) {
            rootContainer.appendChild(this._topLeftContainer);
        }

        if (this._topRightContainer.parentElement !== rootContainer) {
            rootContainer.appendChild(this._topRightContainer);
        }

        if (this._bottomRightContainer.parentElement !== rootContainer) {
            rootContainer.appendChild(this._bottomRightContainer);
        }
    }

    public acquireTexture(params: RendererTextureRequest): WebGLTextureExt | null {
        return this._textureResourceManager.acquireTexture(params);
    }

    public releaseTexture(texture: WebGLTextureExt | null | undefined): void {
        this._textureResourceManager.releaseTexture(texture);
    }

    /** The element the canvas is drawn in. */
    public getInnerContainer(): HTMLElement {
        return this.div || document.body;
    }

    public getAttributionsContainer(): HTMLElement | null {
        return this.div && this.div.attributions ? this.div.attributions : null;
    }

    /** Where the interface goes: the container given for it, or the inner one. */
    public getUIContainer(): HTMLElement {
        return this.uiContainer || this.getInnerContainer();
    }

    public topLeftContainer(): HTMLDivElement {
        return this._topLeftContainer;
    }

    public topRightContainer(): HTMLDivElement {
        return this._topRightContainer;
    }

    public bottomRightContainer(): HTMLDivElement {
        return this._bottomRightContainer;
    }

    /**
     * Renderer initialization.
     * @public
     */
    public initialize() {
        if (this._initialized) {
            return;
        } else {
            this._initialized = true;
        }

        this.handler.initialize();

        this.billboardsTextureAtlas.assignHandler(this.handler);
        this.fontAtlas.assignHandler(this.handler);
        this.strokeTextureAtlas.assignHandler(this.handler);

        this.handler.setFrameCallback(() => {
            this.draw();
        });

        this.events.initialize();

        // Bind console key
        this.events.on("charkeypress", input.KEY_APOSTROPHE, function () {
            cons.setVisibility(!cons.getVisibility());
        });

        this.handler.addProgram(screenFrame());
        this.handler.addProgram(depthPack());

        this.pickingFramebuffer = new Framebuffer(this.handler, {
            width: 640,
            height: 480,
            targets: [
                {
                    readAsync: true
                }
            ]
        });
        this.pickingFramebuffer.init();

        this.depthFramebuffer = new Framebuffer(this.handler, {
            width: 640,
            height: 480,
            targets: [
                {
                    internalFormat: "RGBA8",
                    attachment: "COLOR_ATTACHMENT",
                    readAsync: true
                },
                {
                    internalFormat: "RGBA16F",
                    attachment: "COLOR_ATTACHMENT",
                    readAsync: true
                }
            ],
            useDepth: true
        });

        this.depthFramebuffer.init();

        this._initDepthReadFramebuffers();

        this.screenDepthFramebuffer = new Framebuffer(this.handler, {
            useDepth: false
        });
        this.screenDepthFramebuffer.init();

        let _maxMSAA = this.getMaxMSAA(this._hdrFormat);

        if (this._msaa > _maxMSAA) {
            this._msaa = _maxMSAA;
        }

        this.handler.addPrograms([toneMappingProgram(this._toneMapping), depth()]);

        let initWidth = this.handler.getWidth() * 0.5,
            initHeight = this.handler.getHeight() * 0.5;

        this.activeCamera.setViewportSize(initWidth, initHeight);

        if (this._msaa > 0) {
            this.forwardFramebuffer = new Multisample(this.handler, {
                width: initWidth,
                height: initHeight,
                size: 1,
                msaa: this._msaa,
                internalFormat: this._hdrFormat,
                filter: "NEAREST",
                depthComponent: this._depthComponent
            });
        } else {
            // Rendered straight into a texture, so the frame needs no resolve blit into hdrFramebuffer.
            this.forwardFramebuffer = new Framebuffer(this.handler, {
                width: initWidth,
                height: initHeight,
                useDepth: true,
                depthComponent: this._depthComponent,
                targets: [
                    {
                        internalFormat: this._hdrFormat,
                        filter: "NEAREST"
                    }
                ]
            });
        }

        this.forwardFramebuffer.init();

        if (!this.deferredDisabled) {
            this.deferredShadingPass.init();
            this.transparencyPass.init();
        }

        if (this._msaa > 0) {
            this.hdrFramebuffer = new Framebuffer(this.handler, {
                width: initWidth,
                height: initHeight,
                useDepth: false,
                targets: [
                    {
                        internalFormat: this._hdrFormat,
                        filter: "NEAREST"
                    }
                ]
            });

            this.hdrFramebuffer.init();
        } else {
            this.hdrFramebuffer = null;
        }

        this.toneMappingFramebuffer = new Framebuffer(this.handler, {
            width: initWidth,
            height: initHeight,
            useDepth: false
        });

        this.toneMappingFramebuffer.init();

        this.screenTexture = {
            screen: this.toneMappingFramebuffer!.textures[0],
            picking: this.pickingFramebuffer!.textures[0],
            depth: this.screenDepthFramebuffer!.textures[0],
            frustum: this.depthFramebuffer!.textures[0]
        };

        this.handler.ONCANVASRESIZE = () => {
            this._resizeStart();
            this.events.dispatch(this.events.resize, this.handler.canvas);
            this._resizeEnd();
            this.events.dispatch(this.events.resizeend, this.handler.canvas);
        };

        this.handler.ONFRAMECHECK = () => {
            this._checkActiveCameraChanges();

            // Idle mode only: sources that change without a camera move request a frame themselves.
            if (this.handler.idleMode) {
                this.projectors.checkRedraw();
            }
        };

        this.screenFramePositionBuffer = this.handler.createArrayBuffer(
            new Float32Array([1, 1, -1, 1, 1, -1, -1, -1]),
            2,
            4
        );

        this.outputTexture = this.screenTexture.screen;

        this._appendControlContainers();

        this._initializeScenes();

        this.depthCameraHandler.init();
        this.cascadeShadowManager.init();

        this._initializeControls();
    }

    public _initializeControls() {
        let temp = this.controls;
        this.controls = {};
        for (let i in temp) {
            this.addControl(temp[i]);
        }
    }

    public resize() {
        this._resizeEnd();
    }

    public setCurrentScreen(screenName: string) {
        this._currentOutput = screenName;
        if (this.screenTexture[screenName]) {
            this.outputTexture = this.screenTexture[screenName];
        }
    }

    public _resizeStart() {
        let w = this.viewportWidth,
            h = this.viewportHeight;

        this.activeCamera!.setViewportSize(w, h);
        this.forwardFramebuffer!.setSize(w * 0.5, h * 0.5);
        if (!this.deferredDisabled) {
            this.deferredShadingPass.resize(w * 0.5, h * 0.5);
            this.transparencyPass.resize(w * 0.5, h * 0.5);
        }
        this.hdrFramebuffer && this.hdrFramebuffer.setSize(w * 0.5, h * 0.5, true);
    }

    public _resizeEnd() {
        let w = this.viewportWidth,
            h = this.viewportHeight;

        this.activeCamera!.setViewportSize(w, h);
        this.forwardFramebuffer!.setSize(w, h);
        if (!this.deferredDisabled) {
            this.deferredShadingPass.resize(w, h);
            this.transparencyPass.resize(w, h);
        }
        this.hdrFramebuffer && this.hdrFramebuffer.setSize(w, h, true);

        this.toneMappingFramebuffer && this.toneMappingFramebuffer.setSize(w, h, true);
        this.screenDepthFramebuffer &&
            this.screenDepthFramebuffer.setSize(
                this.handler.canvas!.clientWidth,
                this.handler.canvas!.clientHeight,
                true
            );
        //this.depthFramebuffer && this.depthFramebuffer.setSize(c.clientWidth, c.clientHeight, true);

        this.screenTexture.screen = this.toneMappingFramebuffer!.textures[0];
        this.screenTexture.picking = this.pickingFramebuffer!.textures[0];
        this.screenTexture.depth = this.screenDepthFramebuffer!.textures[0];
        this.screenTexture.frustum = this.depthFramebuffer!.textures[0];

        this.setCurrentScreen(this._currentOutput);
    }

    public removeNode(scene: Scene) {
        // TODO: replace from Scene to this method
        scene.remove();
        this.requestRedraw();
    }

    /**
     * Adds a scene to the renderer.
     * @public
     * @param {Scene} scene - Scene.
     */
    public addScene(scene: Scene) {
        if (!this.scenes[scene.name]) {
            scene.assign(this);
            this._scenesArr.unshift(scene);
            this.scenes[scene.name] = scene;
            this.requestRedraw();
        } else {
            cons.logWrn(`Scene name ${scene.name} already exists.`);
        }
    }

    protected _initializeScenes() {
        for (let i = 0; i < this._scenesArr.length; i++) {
            this._scenesArr[i].initialize();
        }
    }

    /**
     * Adds a scene to the renderer before a specific node.
     * @public
     * @param {Scene} scene - Render node.
     * @param {Scene} sceneBefore - Insert before the sceneBefore node.
     */
    public addSceneBefore(scene: Scene, sceneBefore: Scene) {
        if (!this.scenes[scene.name]) {
            scene.assign(this);
            this.scenes[scene.name] = scene;
            for (let i = 0; i < this._scenesArr.length; i++) {
                if (this._scenesArr[i].isEqual(sceneBefore)) {
                    this._scenesArr.splice(i, 0, scene);
                    break;
                }
            }
            this._scenesArr.unshift(scene);
            this.requestRedraw();
        } else {
            cons.logWrn(`Scene name ${scene.name} already exists.`);
        }
    }

    /**
     * Adds scenes to the renderer.
     * @public
     * @param {Array.<Scene>} nodesArr - Render nodes array.
     */
    public addScenes(nodesArr: Scene[]) {
        for (let i = 0; i < nodesArr.length; i++) {
            this.addScene(nodesArr[i]);
        }
    }

    public getMaxMSAA(internalFormat: string) {
        let gl = this.handler.gl!;

        if (!this.handler.isWebGl2() || !gl.getInternalformatParameter) {
            return 0;
        }

        try {
            const glInternalFormat = (gl as any)[internalFormat];
            if (glInternalFormat == undefined) {
                return 0;
            }

            const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, glInternalFormat, gl.SAMPLES) as
                number[] | Int32Array;

            if (!samples || samples.length === 0) {
                return 0;
            }

            let maxSamples = 0;
            for (let i = 0; i < samples.length; i++) {
                maxSamples = Math.max(maxSamples, Number(samples[i]) || 0);
            }

            return maxSamples;
        } catch {
            return 0;
        }
    }

    public getMSAA(): number {
        return this._msaa;
    }

    /**
     * TODO: replace with cache-friendly linked list by BillboardHandler, LabelHandler etc.
     */
    public enqueueEntityCollectionsToDraw(ecArr: EntityCollection[], depthOrder: number = 0) {
        if (!this._entityCollections[depthOrder]) {
            this._entityCollections[depthOrder] = [];
        }
        this._entityCollections[depthOrder].push(...ecArr);
    }

    /**
     * Forces the depth buffer to be refreshed in the next frame.
     * Has an effect for terrain altitude estimate precision.
     */
    public markForDepthRefresh(): void {
        this._depthRefreshRequired = true;
        this.requestRedraw();
    }

    protected _drawGBufferEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];

        if (ec.length) {
            // GeoObjects
            let i = ec.length;
            while (i--) {
                let eci = ec[i];
                if (ec[i]._fadingOpacity) {
                    eci.events.dispatch(eci.events.draw, eci);
                    ec[i].geoObjectHandler.drawOpaque();
                }
            }
        }
    }

    protected _drawForwardEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];

        if (ec.length) {
            let gl = this.handler.gl!;

            this.enableBlendDefault();

            let i = ec.length;

            if (depthOrder !== 0 || this.deferredDisabled) {
                // GeoObjects
                while (i--) {
                    let eci = ec[i];
                    if (ec[i]._fadingOpacity) {
                        eci.events.dispatch(eci.events.draw, eci);
                        ec[i].geoObjectHandler.drawForward();
                    }
                }
            }

            //
            // Lines, Rays and Strips
            //
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.strokeTextureAtlas.texture!);

            // rays
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].rayHandler.drawForward();
            }

            // polyline pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].polylineHandler.drawForward();
            }

            // Strip pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].stripHandler.drawForward();
            }

            //
            // billboard pass
            //
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.billboardsTextureAtlas.texture!);

            i = ec.length;
            while (i--) {
                let eci = ec[i];
                eci._fadingOpacity && eci.billboardHandler.drawForward();
            }

            if (this.deferredDisabled) {
                gl.depthMask(false);

                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, this.billboardsTextureAtlas.texture!);

                i = ec.length;
                while (i--) {
                    ec[i]._fadingOpacity && ec[i].billboardHandler.drawTransparentForward();
                }

                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, this.strokeTextureAtlas.texture!);

                // rays
                i = ec.length;
                while (i--) {
                    ec[i]._fadingOpacity && ec[i].rayHandler.drawTransparentForward();
                }

                // Strip pass
                i = ec.length;
                while (i--) {
                    ec[i]._fadingOpacity && ec[i].stripHandler.drawTransparentForward();
                }

                // polyline pass
                i = ec.length;
                while (i--) {
                    ec[i]._fadingOpacity && ec[i].polylineHandler.drawTransparentForward();
                }

                gl.depthMask(true);
            }
        }
    }

    protected _drawLabelsForwardEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];

        if (ec.length) {
            let gl = this.handler.gl!;

            this.enableBlendDefault();

            let i = ec.length;

            //
            // labels pass
            //
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].labelHandler.drawForward();
            }

            if (this.deferredDisabled) {
                gl.depthMask(false);

                i = ec.length;
                while (i--) {
                    ec[i]._fadingOpacity && ec[i].labelHandler.drawTransparentForward();
                }

                gl.depthMask(true);
            }
        }
    }

    protected _drawTransparentEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];

        if (ec.length) {
            let gl = this.handler.gl!;

            this.enableBlendWoit();
            gl.depthMask(false);

            let i: number;

            // GeoObjects
            i = ec.length;
            while (i--) {
                let eci = ec[i];
                if (eci._fadingOpacity) {
                    eci.geoObjectHandler.drawTransparent();
                }
            }

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.strokeTextureAtlas.texture!);

            // rays
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].rayHandler.drawTransparent();
            }

            // Strip pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].stripHandler.drawTransparent();
            }

            // polyline pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].polylineHandler.drawTransparent();
            }

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.billboardsTextureAtlas.texture!);

            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].billboardHandler.drawTransparent();
            }

            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].labelHandler.drawTransparent();
            }

            gl.depthMask(true);
        }
    }

    protected _drawTransparentEntityCollectionsForward(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];

        if (ec.length) {
            let gl = this.handler.gl!;

            this.enableBlendDefault();
            gl.depthMask(false);

            let i: number;

            // GeoObjects
            i = ec.length;
            while (i--) {
                if (ec[i]._fadingOpacity) {
                    ec[i].geoObjectHandler.drawTransparentForward();
                }
            }

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.billboardsTextureAtlas.texture!);

            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].billboardHandler.drawTransparentForward();
            }

            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].labelHandler.drawTransparentForward();
            }

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.strokeTextureAtlas.texture!);

            // rays
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].rayHandler.drawTransparentForward();
            }

            // Strip pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].stripHandler.drawTransparentForward();
            }

            // polyline pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].polylineHandler.drawTransparentForward();
            }

            gl.depthMask(true);
        }
    }

    protected _drawPickingEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];
        if (ec.length) {
            // billboard pass
            let i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].billboardHandler.drawPicking();
            }
            // geoObject pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].geoObjectHandler.drawPicking();
            }
            // label pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].labelHandler.drawPicking();
            }
            // ray pass
            i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].rayHandler.drawPicking();
            }
            // polyline pass
            i = ec.length;
            while (i--) {
                ec[i]._visibility && ec[i].polylineHandler.drawPicking();
            }
            //Strip pass
            i = ec.length;
            while (i--) {
                ec[i]._visibility && ec[i].stripHandler.drawPicking();
            }
            // //pointClouds pass
            // i = ec.length;
            // while (i--) {
            //    ec[i]._visibility && ec[i].pointCloudHandler.drawPicking();
            // }
        }
    }

    protected _drawDepthEntityCollections(depthOrder: number) {
        let ec = this._entityCollections[depthOrder];
        if (ec.length) {
            // geoObject pass
            let i = ec.length;
            while (i--) {
                ec[i]._fadingOpacity && ec[i].geoObjectHandler.drawDepth();
            }

            // i = ec.length;
            // while (i--) {
            //     ec[i]._fadingOpacity && ec[i].rayHandler.drawDepth();
            // }
            //
            // // polyline pass
            // i = ec.length;
            // while (i--) {
            //     ec[i]._visibility && ec[i].polylineHandler.drawDepth();
            // }
            //
            // //Strip pass
            // i = ec.length;
            // while (i--) {
            //     ec[i]._visibility && ec[i].stripHandler.drawDepth();
            // }
        }
    }

    protected _clearEntityCollectionQueue(depthOrder: number) {
        this._entityCollections[depthOrder].length = 0;
        this._entityCollections[depthOrder] = [];
    }

    /**
     * Requests the next frame to be rendered.
     * @public
     */
    public requestRedraw() {
        this.handler.needRedraw = true;
    }

    /**
     * Returns true when the renderer skips frames because nothing has been changed.
     * @public
     */
    public get isIdle(): boolean {
        return this.handler.isIdle;
    }

    protected _checkActiveCameraChanges() {
        const cam = this.activeCamera;
        if (cam.checkViewChanges() || cam.isFlying()) {
            this.requestRedraw();
        }
    }

    /**
     * Draw nodes.
     * @public
     */
    public draw() {
        let e = this.events;
        let pointerEvent = e.pointerEvent();
        let pointerFree = !e.mouseState.leftButtonDown && !e.mouseState.rightButtonDown;
        let touchTrigger = e.touchState.touchStart || e.touchState.touchEnd;

        let pointerRead = (pointerEvent && pointerFree) || this._pickingReadPending,
            now = performance.now();

        const refreshPicking =
            (pointerRead && now - this._pickingReadAt >= PICKING_READ_INTERVAL) ||
            touchTrigger ||
            this._depthRefreshRequired;

        // "query" depth reads are cheap: they follow the pointer every frame, the picking keeps its interval
        const refreshDepth =
            refreshPicking ||
            this._depthReadRequests.length > 0 ||
            (this._depthReadMode === "query" && (pointerEvent || e.touchState.moving));

        // The depth framebuffer is drawn again in this frame
        this._depthSyncTexel[0] = -1;

        let h = this.handler,
            gl = h.gl!;

        this._depthRefreshRequired = false;

        if (refreshPicking) {
            this._pickingReadAt = now;
        }

        this._pickingReadPending = pointerRead && !refreshPicking;
        if (this._pickingReadPending) {
            this.requestRedraw();
        }

        // "query" depth: a grab or a zoom takes the point under the pointer in these events, a point that was not
        // read is read synchronously there. The button state is taken before the events turn it into "hold".
        const ms = e.mouseState;
        this._depthSyncAllowed =
            this._depthReadMode === "query" &&
            ((ms.leftButtonDown && !ms.leftButtonHold) ||
                (ms.rightButtonDown && !ms.rightButtonHold) ||
                (ms.middleButtonDown && !ms.middleButtonHold) ||
                ms.leftButtonDoubleClick ||
                ms.wheelDelta !== 0 ||
                e.touchState.touchStart);

        e.handleEvents();

        this._depthSyncAllowed = false;

        this.activeCamera.setDepthZeroToOne(this.activeCamera.reverseDepthActive && !!h.clipControl);
        this.applyDepthForCamera(this.activeCamera);

        this.forwardFramebuffer!.activate();

        gl.clearColor(this.clearColor[0], this.clearColor[1], this.clearColor[2], this.clearColor[3]);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        this.enableBlendDefault();

        e.dispatch(e.predraw, this);

        this.depthCameraHandler.prepareFrame();

        this.projectors.updateSources();

        this.activeCamera.checkFly();

        let frustums = this.activeCamera.frustums;

        // Rendering scenes and entityCollections
        let k = frustums.length;

        this.activeCamera.setCurrentFrustum(this.activeCamera.FARTHEST_FRUSTUM_INDEX);

        e.dispatch(e.draw, this);

        this.depthCameraHandler.frame();

        //
        // Scenes PASS
        //
        while (k--) {
            this.activeCamera.setCurrentFrustum(k);
            gl.clear(gl.DEPTH_BUFFER_BIT);

            //
            // Opaque geometry pass
            //
            if (!this.deferredDisabled) {
                this.deferredShadingPass.beginPass();

                e.dispatch(e.gbufferpass, this);
                this._drawGBufferEntityCollections(0);

                this.deferredShadingPass.endPass();

                //
                // Deferred shading pass (depth transfer + lighting)
                //
                this.deferredShadingPass.applyLighting();
            }

            //
            // Forward rendering and transparent object pass
            //
            this.enableBlendOneSrcAlpha();

            e.dispatch(e.forwardpass, this);
            this._drawForwardEntityCollections(0);

            //
            // Draw transparent objects
            //
            if (!this.deferredDisabled) {
                this.transparencyPass.beginPass();
                e.dispatch(e.transparentpass, this);
                this._drawTransparentEntityCollections(0);
                this.transparencyPass.endPass();

                //
                // Transparency resolve (composite into forwardFramebuffer)
                //
                this.transparencyPass.resolve();
            }

            this._drawLabelsForwardEntityCollections(0);
            e.dispatch(e.postforwardpass, this);

            //
            // Picking passes
            //
            if (refreshPicking) {
                this._drawPickingBuffer(0);
            }

            this._drawDepthBuffer(0);
        }
        this._clearEntityCollectionQueue(0);

        //
        // Depth-ordered EntityCollections passes
        //
        for (let i = 1; i < this._entityCollections.length; i++) {
            gl.clear(gl.DEPTH_BUFFER_BIT);
            let k = frustums.length;
            while (k--) {
                this.activeCamera.setCurrentFrustum(k);

                this._drawForwardEntityCollections(i);

                if (refreshPicking) {
                    this._drawPickingBuffer(i);
                }

                this._drawDepthBuffer(i);
            }

            this._clearEntityCollectionQueue(i);
        }

        this.forwardFramebuffer!.deactivate();

        if (refreshPicking) {
            this._readPickingBuffer();
        }

        if (refreshDepth) {
            this._readDepthBuffer();
        }

        // Tone mapping followed by rendering on the screen
        this._screenFrame();

        this.applyDepthForCamera(null);

        e.dispatch(e.postdraw, this);

        e.mouseState.wheelDelta = 0;
        e.mouseState.justStopped = false;
        e.mouseState.moving = false;
        e.touchState.moving = false;
    }

    // public getImageDataURL(type: string = "image/png", quality: number = 1.0): string {
    //     this.draw();
    //     return this.handler.canvas ? this.handler.canvas.toDataURL(type, quality) : "";
    // }

    /**
     * Tone maps the forward image onto the canvas.
     * @protected
     */
    protected _screenFrame() {
        const f = this.forwardFramebuffer!,
            cnv = this.handler.canvas!;
        if (this._currentOutput === "screen" && f.width === cnv.width && f.height === cnv.height) {
            this._screenFrameDirect();
        } else {
            this._screenFrameOutput();
        }
    }

    /**
     * Tone maps the forward image straight into the canvas. The tone mapping reads the image
     * texel by texel (texelFetch at gl_FragCoord), so the image must be the canvas size.
     * toneMappingFramebuffer (screenTexture.screen) is not written.
     * @protected
     */
    protected _screenFrameDirect() {
        const gl = this.handler.gl!,
            cnv = this.handler.canvas!;

        const hdrTexture = this._resolveForwardTexture();

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, cnv.width, cnv.height);
        this._drawToneMapping(hdrTexture);

        gl.enable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
    }

    /**
     * Tone maps the forward image into toneMappingFramebuffer, then draws the current output
     * texture (screen, picking, depth, frustum) on the canvas.
     * @protected
     */
    protected _screenFrameOutput() {
        const gl = this.handler.gl!;

        const hdrTexture = this._resolveForwardTexture();

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        this.toneMappingFramebuffer!.activate();
        gl.clearColor(0.0, 0.0, 0.0, 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this._drawToneMapping(hdrTexture);
        this.toneMappingFramebuffer!.deactivate();

        // SCREEN PASS
        const sh = this.handler.programs.screenFrame;
        sh.activate();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.outputTexture);
        gl.uniform1i(sh.uniforms.texture, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.enable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
    }

    /**
     * Returns the texture holding the forward image; with MSAA it resolves it into hdrFramebuffer first.
     * @protected
     */
    protected _resolveForwardTexture(): WebGLTexture {
        if (this.hdrFramebuffer) {
            (this.forwardFramebuffer as Multisample).blitTo(this.hdrFramebuffer);
            return this.hdrFramebuffer.textures[0];
        }
        return (this.forwardFramebuffer as Framebuffer).textures[0];
    }

    /**
     * Draws the tone mapped image into the bound framebuffer. Leaves the screen quad bound for the next pass.
     * @protected
     */
    protected _drawToneMapping(hdrTexture: WebGLTexture) {
        const gl = this.handler.gl!,
            sh = this.handler.programs.toneMapping;

        gl.bindBuffer(gl.ARRAY_BUFFER, this.screenFramePositionBuffer!);
        gl.vertexAttribPointer(sh.attributes.corners, 2, gl.FLOAT, false, 0, 0);

        sh.activate();

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, hdrTexture);
        gl.uniform1i(sh.uniforms.hdrBuffer, 0);

        gl.uniform1f(sh.uniforms.gamma, this.gamma);
        gl.uniform1f(sh.uniforms.exposure, this.exposure);
        sh.uniforms.whitepoint && gl.uniform1f(sh.uniforms.whitepoint, this.whitepoint);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    /**
     * Draw picking objects framebuffer.
     * @private
     */
    protected _drawPickingBuffer(depthOrder: number) {
        this.pickingFramebuffer!.activate();

        let h = this.handler;
        let gl = h.gl!;

        if (this.activeCamera!.isFarthestFrustumActive && depthOrder === 0) {
            gl.clearColor(0.0, 0.0, 0.0, 1.0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        } else {
            gl.clear(gl.DEPTH_BUFFER_BIT);
        }

        //
        // draw picking scenes, usually we don't need blending,
        // but sometimes set it manually in the callbacks
        //
        gl.disable(gl.BLEND);

        if (depthOrder === 0) {
            let dp = this._pickingCallbacks;
            for (let i = 0, len = dp.length; i < len; i++) {
                /**
                 * This callback renders picking frame.
                 */
                dp[i].callback.call(dp[i].sender);
            }
        }

        this._drawPickingEntityCollections(depthOrder);

        gl.enable(gl.BLEND);

        this.pickingFramebuffer!.deactivate();
    }

    protected _drawDepthBuffer(depthOrder: number) {
        this.depthFramebuffer!.activate();

        let h = this.handler;
        let gl = h.gl!;

        gl.disable(gl.BLEND);

        if (this.activeCamera!.isFarthestFrustumActive && depthOrder === 0) {
            gl.clearColor(0.0, 0.0, 0.0, 1.0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        } else {
            gl.clear(gl.DEPTH_BUFFER_BIT);
        }

        if (depthOrder === 0) {
            let dp = this._depthCallbacks;
            let i = dp.length;
            while (i--) {
                /**
                 * This callback renders depth frame.
                 */
                dp[i].callback.call(dp[i].sender);
            }
        }

        this._drawDepthEntityCollections(depthOrder);

        this.depthFramebuffer!.deactivate();

        //
        // DEBUG SCREEN OUTPUTS, for depth and frustum screen testing
        //
        if (this._currentOutput === "depth" || this._currentOutput === "frustum") {
            //
            // PASS to depth visualization
            this.screenDepthFramebuffer!.activate();
            let sh = h.programs.depth,
                p = sh;

            gl.bindBuffer(gl.ARRAY_BUFFER, this.screenFramePositionBuffer!);
            gl.vertexAttribPointer(p.attributes.corners, 2, gl.FLOAT, false, 0, 0);

            sh.activate();

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, this.depthFramebuffer!.textures[1]);
            gl.uniform1i(p.uniforms.depthTexture, 0);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

            this.screenDepthFramebuffer!.deactivate();
        }
        gl.enable(gl.BLEND);
    }

    /**
     * Reads the depth framebuffer to the CPU at the end of a frame. It serves the async requests
     * (getCartesianFromPixelAsync, getDepthMinDistanceAsync), they wait for the next frame when a read is in flight.
     */
    protected _readDepthBuffer() {
        const requests = this._depthReadRequests,
            mode = this._depthReadMode,
            wholeFrame = mode !== "query" || requests.some((r) => r.wholeFrame),
            fb =
                mode === "full"
                    ? this.depthFramebuffer!
                    : wholeFrame
                      ? this._getDepthPackFramebuffer()
                      : this._depthQueryFramebuffer!;

        if (fb.isReadingPixelBuffers) {
            requests.length && this.requestRedraw();
            return;
        }

        this._depthReadRequests = [];

        const inverseProjectionViews = this.activeCamera.frustums.map((f) => f.inverseProjectionViewMatrix.clone());

        let query: IDepthQuery | null = null;

        if (mode !== "full") {
            if (!wholeFrame) {
                const points: Vec2[] = [];
                for (let i = 0; i < requests.length; i++) {
                    requests[i].points && points.push(...requests[i].points!);
                }
                query = this._getDepthQuery(points);
            }
            this._drawDepthPack(fb, query);
        }

        fb.readPixelBuffersAsync(() => {
            this._depthReadInverseProjectionViews = inverseProjectionViews;
            if (mode !== "full") {
                this._depthLastReadFramebuffer = fb;
                if (query) {
                    this._depthQueryRead = query;
                }
            }
            for (let i = 0; i < requests.length; i++) {
                requests[i].callback();
            }
        });
    }

    /**
     * Async depth request, served by the read at the end of the next frame.
     * @param {Function} callback - Called when the data is on the CPU.
     * @param {Vec2[]} [points] - "query" mode: screen points to read besides the default ones.
     * @param {boolean} [wholeFrame] - "query" mode: reads the whole frame packed, as the "packed" mode does.
     */
    protected _requestDepthRead(callback: () => void, points?: Vec2[], wholeFrame: boolean = false) {
        this._depthReadRequests.push({ callback, points, wholeFrame });
        this.requestRedraw();
    }

    /**
     * Sets how the depth buffer gets to the CPU, see DepthReadMode.
     * @public
     * @param {DepthReadMode} mode - Depth read mode.
     */
    public setDepthReadMode(mode: DepthReadMode) {
        this._depthReadMode = mode;
        this._initDepthReadFramebuffers();
        this.markForDepthRefresh();
    }

    public get depthReadMode(): DepthReadMode {
        return this._depthReadMode;
    }

    /**
     * Sets the depth framebuffer size, 640x480 by default.
     * @public
     * @param {number} width - Width.
     * @param {number} height - Height.
     */
    public setDepthBufferSize(width: number, height: number) {
        const d = this.depthFramebuffer;
        if (!d) return;
        d.setSize(width, height, true);
        this._initDepthReadFramebuffers();
        this.screenTexture.frustum = d.textures[0];
        this.setCurrentScreen(this._currentOutput);
        this.markForDepthRefresh();
    }

    protected _initDepthReadFramebuffers() {
        if (!this.depthFramebuffer) return;

        const p = this._depthPackFramebuffer;
        if (this._depthReadMode === "packed" || p) {
            this._getDepthPackFramebuffer();
        }

        if (this._depthReadMode === "query" && !this._depthQueryFramebuffer) {
            // row 0 - the points, rows 1.. - the window around the mouse, see depthPack
            this._depthQueryFramebuffer = new Framebuffer(this.handler, {
                width: Math.max(DEPTH_QUERY_WINDOW, MAX_DEPTH_QUERY_POINTS),
                height: DEPTH_QUERY_WINDOW + 1,
                useDepth: false,
                targets: [{ internalFormat: "RGBA8", readAsync: true }]
            });
            this._depthQueryFramebuffer.init();
        }
    }

    /**
     * The "packed" target, created or resized to the depth framebuffer size.
     */
    protected _getDepthPackFramebuffer(): Framebuffer {
        const d = this.depthFramebuffer!;
        let p = this._depthPackFramebuffer;
        if (!p) {
            p = this._depthPackFramebuffer = new Framebuffer(this.handler, {
                width: d.width,
                height: d.height,
                useDepth: false,
                targets: [{ internalFormat: "RGBA8", readAsync: true }]
            });
            p.init();
        } else if (p.width !== d.width || p.height !== d.height) {
            p.setSize(d.width, d.height, true);
        }
        return p;
    }

    /**
     * Depth framebuffer texel of the normalized coordinates, the same as Framebuffer.readData takes.
     */
    protected _getDepthTexel(nx: number, ny: number, out: Float32Array, offset: number = 0) {
        const d = this.depthFramebuffer!,
            w = d.width,
            h = d.height;
        out[offset] = Math.min(Math.max(Math.floor(nx * (w - 1)), 0), w - 1);
        out[offset + 1] = Math.min(Math.max(Math.floor(ny * (h - 1)), 0), h - 1);
    }

    /**
     * "query" mode texels: the request points, the mouse, the touch, the screen center, depthQueryPoints,
     * and the window around the mouse.
     */
    protected _getDepthQuery(points: Vec2[]): IDepthQuery {
        const e = this.events,
            cnv = this.handler.canvas!,
            d = this.depthFramebuffer!,
            all: { x: number; y: number }[] = [
                ...points,
                e.mouseState,
                e.touchState,
                this.handler.getCenter(),
                ...this.depthQueryPoints
            ];

        const n = Math.min(all.length, MAX_DEPTH_QUERY_POINTS),
            res = new Float32Array(n * 2);

        for (let i = 0; i < n; i++) {
            this._getDepthTexel(all[i].x / cnv.width, (cnv.height - all[i].y) / cnv.height, res, i * 2);
        }

        // The mouse moves while the read is in flight: the window keeps the texels around it
        const t = _tempDepthTexel_,
            half = DEPTH_QUERY_WINDOW >> 1;

        this._getDepthTexel(e.mouseState.x / cnv.width, (cnv.height - e.mouseState.y) / cnv.height, t);

        return {
            points: res,
            windowX: Math.max(0, Math.min(t[0] - half, d.width - DEPTH_QUERY_WINDOW)),
            windowY: Math.max(0, Math.min(t[1] - half, d.height - DEPTH_QUERY_WINDOW))
        };
    }

    /**
     * Packs the depth framebuffer into the RGBA8 target: every texel, or the query texels in "query" mode.
     */
    protected _drawDepthPack(fb: Framebuffer, query: IDepthQuery | null) {
        const h = this.handler,
            gl = h.gl!,
            sh = h.programs.depthPack,
            d = this.depthFramebuffer!;

        fb.activate();

        gl.disable(gl.BLEND);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.screenFramePositionBuffer!);
        gl.vertexAttribPointer(sh.attributes.corners, 2, gl.FLOAT, false, 0, 0);

        sh.activate();

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, d.textures[0]);
        gl.uniform1i(sh.uniforms.frustumTexture, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, d.textures[1]);
        gl.uniform1i(sh.uniforms.depthTexture, 1);

        gl.uniform1i(sh.uniforms.queryMode, query ? 1 : 0);
        if (query) {
            query.points.length && gl.uniform2fv(sh.uniforms.queryPoints, query.points);
            gl.uniform2f(sh.uniforms.queryWindow, query.windowX, query.windowY);
        }

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.enable(gl.BLEND);

        fb.deactivate();
    }

    /**
     * Packed depth texel ("packed" and "query" modes) of the normalized coordinates.
     * @returns {Mat4[] | null} The inverse projection-view matrices of the frame the texel comes from,
     * null when the point was not read ("query" mode).
     */
    protected _readPackedDepth(nx: number, ny: number, out: Uint8Array): Mat4[] | null {
        const fb = this._depthLastReadFramebuffer,
            t = _tempDepthTexel_;

        this._getDepthTexel(nx, ny, t);

        // The synchronous read of this frame is the newest
        const s = this._depthSyncTexel;
        if (s[0] === t[0] && s[1] === t[1]) {
            out.set(this._depthSyncData);
            return this._depthSyncInverseProjectionViews;
        }

        if (fb && fb === this._depthPackFramebuffer) {
            fb.readData(nx, ny, out);
            return this._depthReadInverseProjectionViews;
        }

        const q = this._depthQueryRead,
            data = fb && fb.pixelBuffers[0].data;

        if (fb && q && data) {
            const dx = t[0] - q.windowX,
                dy = t[1] - q.windowY;

            let k = -1;

            if (dx >= 0 && dy >= 0 && dx < DEPTH_QUERY_WINDOW && dy < DEPTH_QUERY_WINDOW) {
                k = ((dy + 1) * fb.width + dx) * 4;
            } else {
                for (let i = 0; i < q.points.length; i += 2) {
                    if (q.points[i] === t[0] && q.points[i + 1] === t[1]) {
                        // i / 2 is the point index in row 0, 4 bytes per point
                        k = i * 2;
                        break;
                    }
                }
            }

            if (k !== -1) {
                out[0] = data[k];
                out[1] = data[k + 1];
                out[2] = data[k + 2];
                out[3] = data[k + 3];
                return this._depthReadInverseProjectionViews;
            }
        }

        if (this._depthSyncAllowed && this._depthQueryFramebuffer) {
            this._readDepthSync(t, out);
            return this._depthSyncInverseProjectionViews;
        }

        this.depthQueryMisses++;

        return null;
    }

    /**
     * Reads one depth framebuffer texel synchronously ("query" mode), the CPU waits for the GPU.
     * The depth framebuffer keeps the last drawn frame, so it is called between frames, e.g. in the input events.
     */
    protected _readDepthSync(texel: Float32Array, out: Uint8Array) {
        const fb = this._depthQueryFramebuffer!;

        // texel in point 0 and in the window corner, the fragment (0, 0) packs it
        this._drawDepthPack(fb, { points: texel, windowX: texel[0], windowY: texel[1] });

        fb.readPixels(this._depthSyncData, 0, 0);

        this._depthSyncTexel.set(texel);
        this._depthSyncInverseProjectionViews = this.activeCamera.frustums.map((f) =>
            f.inverseProjectionViewMatrix.clone()
        );

        out.set(this._depthSyncData);

        this.depthQuerySyncReads++;
    }

    protected _readPickingBuffer() {
        this.pickingFramebuffer!.readPixelBuffersAsync();
    }

    public readPickingColor(x: number, y: number, outColor: NumberArray3 | Uint8Array) {
        let w = this.pickingFramebuffer!.width;
        let h = this.pickingFramebuffer!.height;

        x = Math.round(x * w);
        y = Math.round(y * h);

        let ind = (y * w + x) * 4;

        let _tempPickingPix_ = this.pickingFramebuffer?.pixelBuffers[0].data;

        if (_tempPickingPix_) {
            outColor[0] = _tempPickingPix_[ind];
            outColor[1] = _tempPickingPix_[ind + 1];
            outColor[2] = _tempPickingPix_[ind + 2];
        }
    }

    public readDepth(x: number, y: number, outDepth: NumberArray3 | Float32Array) {
        this._readDepth(x, y, outDepth);
    }

    /**
     * readDepth that returns the inverse projection-view matrices of the frustums of the frame the depth comes from.
     */
    protected _readDepth(x: number, y: number, outDepth: NumberArray3 | Float32Array): Mat4[] {
        if (this._depthReadMode !== "full") {
            const p = _tempPackedDepth_,
                inverseProjectionViews = this._readPackedDepth(x, y, p);
            if (!inverseProjectionViews) {
                outDepth[1] = -1.0;
                return this._depthReadInverseProjectionViews;
            }
            outDepth[0] = (p[0] * 65536 + p[1] * 256 + p[2]) / 16777215;
            if (this.activeCamera.frustums.length === 1) {
                outDepth[1] = p[3] === 0 ? -1.0 : 0.0;
            } else {
                outDepth[1] = Math.round(p[3] / 10.0) - 1.0; // See Camera.frustumColorIndex
            }
            return inverseProjectionViews;
        }

        let ddd = new Float32Array(4);
        let fff = new Uint8Array(4);

        if (this.activeCamera.frustums.length === 1) {
            this.depthFramebuffer!.readData(x, y, fff, 0);
            this.depthFramebuffer!.readData(x, y, ddd, 1);
            outDepth[0] = ddd[0];
            outDepth[1] = fff[0] === 0 && fff[1] === 0 && fff[2] === 0 ? -1.0 : 0.0;
        } else {
            this.depthFramebuffer!.readData(x, y, fff, 0);
            this.depthFramebuffer!.readData(x, y, ddd, 1);

            outDepth[0] = ddd[0];
            outDepth[1] = Math.round(fff[0] / 10.0) - 1.0; // See Camera.frustumColorIndex
        }

        return this._depthReadInverseProjectionViews;
    }

    /**
     * Returns the distance from the active (screen) camera to the 3d-surface using the defined screen coordinates
     * @public
     * @param {Vec2 | IBaseInputState} px - Screen coordinates.
     * @returns {number | undefined} -
     */
    public getDistanceFromPixel(px: Vec2 | IBaseInputState): number | undefined {
        let camera = this.activeCamera!;

        let cnv = this.handler!.canvas!;

        let nx = px.x / cnv.width;
        let ny = (cnv.height - px.y) / cnv.height;

        _tempDepth_[0] = _tempDepth_[1] = 0.0;

        const inverseProjectionViews = this._readDepth(nx, ny, _tempDepth_);

        if (_tempDepth_[1] === -1) return;

        let depth = _tempDepth_[0],
            invPV = inverseProjectionViews[_tempDepth_[1]];

        if (!invPV) return;

        let ndcZ = camera.depthZeroToOne ? depth : depth * 2.0 - 1.0;
        let ndc = new Vec4(nx * 2.0 - 1.0, ny * 2.0 - 1.0, ndcZ, 1.0);
        let d = invPV.mulVec4(ndc).affinity().toVec3().subA(camera.eye);
        let zView = d.dot(camera.getForward());

        if (zView <= 0) {
            return;
        }

        return camera.isOrthographic ? zView : d.length();
    }

    /**
     * Returns 3d coordinates from screen coordinates
     * @public
     * @param {Vec2 | IBaseInputState} px - Screen coordinates.
     * @returns {Vec3 | undefined} -
     */
    public getCartesianFromPixel(px: Vec2 | IBaseInputState): Vec3 | undefined {
        let dist = this.getDistanceFromPixel(px);
        if (dist) {
            if (this.activeCamera.isOrthographic) {
                let res = new Vec3();
                this.activeCamera.unproject(px.x, px.y, dist, res);
                return res;
            } else {
                let direction = (px as IBaseInputState).direction || this.activeCamera.unproject(px.x, px.y);
                return direction.scaleTo(dist).addA(this.activeCamera.eye);
            }
        }
    }

    public getCartesianFromPixelAsync(px: Vec2 | IBaseInputState): Promise<Vec3 | undefined> {
        return new Promise((resolve) => {
            this._requestDepthRead(() => {
                resolve(this.getCartesianFromPixel(px));
            }, [new Vec2(px.x, px.y)]);
        });
    }

    public getDepthMinDistance(): number {
        let cnv = this.handler!.canvas!;
        let w = cnv.width,
            h = cnv.height,
            min = MAX_FLOAT;
        let size = h * w;
        let p = new Vec2();
        for (let i = 0; i < size; i++) {
            p.x = i % w;
            p.y = Math.floor(i / w);
            let d = this.getDistanceFromPixel(p);
            if (d && d < min) {
                min = d;
            }
        }
        return min < MAX_FLOAT ? min : 0;
    }

    public getDepthMinDistanceAsync(): Promise<number> {
        return new Promise((resolve) => {
            // the whole frame, in "query" mode too
            this._requestDepthRead(
                () => {
                    resolve(this.getDepthMinDistance());
                },
                undefined,
                true
            );
        });
    }

    public async setOrthographicProjection(isOrtho: boolean) {
        if (isOrtho !== this.activeCamera.isOrthographic) {
            let dist = await this.getDepthMinDistanceAsync();
            if (dist && isOrtho) {
                this.activeCamera.focusDistance = dist;
            }
            this.activeCamera.isOrthographic = isOrtho;
            this.events.dispatch(this.events.projchanged, this.activeCamera);
            this.requestRedraw();
        }
    }

    /**
     * Function starts renderer
     * @public
     */
    public start() {
        if (!this._initialized) {
            this.initialize();
        }
        this.activeCamera.setViewportSize(this.handler.getWidth(), this.handler.getHeight());
        this.handler.start();
    }

    public destroy() {
        for (let i in this.controls) {
            this.controls[i].remove();
        }

        for (let scene of [...this._scenesArr]) {
            scene.remove();
        }

        this.events.destroy();
        this.labelWorker.destroy();

        if (this._topLeftContainer.parentElement) {
            this._topLeftContainer.parentElement.removeChild(this._topLeftContainer);
        }

        if (this._topRightContainer.parentElement) {
            this._topRightContainer.parentElement.removeChild(this._topRightContainer);
        }

        if (this._bottomRightContainer.parentElement) {
            this._bottomRightContainer.parentElement.removeChild(this._bottomRightContainer);
        }

        this.div = null;
        this.uiContainer = null;

        this._scenesArr = [];

        this.scenes = {};

        //@ts-ignore
        //this.activeCamera = null;

        this.controls = {};

        this.controlsBag = {};

        this.colorObjects.clear();

        this._pickingCallbacks = [];

        this.pickingFramebuffer = null;

        //@ts-ignore
        this._tempPickingPix_ = null;

        this._depthCallbacks = [];

        this.depthFramebuffer = null;
        this._depthPackFramebuffer?.destroy();
        this._depthPackFramebuffer = null;
        this._depthQueryFramebuffer?.destroy();
        this._depthQueryFramebuffer = null;
        this._depthQueryRead = null;
        this._depthLastReadFramebuffer = null;
        this._depthReadRequests = [];
        this.forwardFramebuffer = null;
        this.hdrFramebuffer = null;
        this.toneMappingFramebuffer = null;

        this.deferredShadingPass.dispose();
        this.transparencyPass.dispose();

        this.billboardsTextureAtlas.destroy();
        this.strokeTextureAtlas.destroy();

        // todo
        //this.fontAtlas.clear();

        this._entityCollections = [[]];

        this._textureResourceManager.clear();
        this.projectors.clear();
        this.cascadeShadowManager.destroy();
        this.depthCameraHandler.destroy();
        this.shadows.clear();

        this.handler.ONCANVASRESIZE = null;
        this.handler.ONFRAMECHECK = null;
        this.handler.destroy();

        // @ts-ignore
        //this.handler = null;

        this._initialized = false;
    }

    /**
     * Adds a shader program to the renderer if it has not been added yet.
     * @public
     * @param {ShaderProgram} program - ShaderProgram instance.
     */
    public addProgram(program: ShaderProgram) {
        if (this.handler.programs[program.name]) return;
        this.handler.addProgram(program);
    }

    /**
     * Adds one or more programs to the renderer.
     * Supports both individual programs and nested program arrays.
     * @public
     * @param {...(ShaderProgram | ShaderProgram[])} programs - ShaderProgram list.
     */
    public addPrograms(...programs: (ShaderProgram | ShaderProgram[])[]) {
        for (const p of programs) {
            if (Array.isArray(p)) {
                for (const program of p) this.addProgram(program);
            } else {
                this.addProgram(p);
            }
        }
    }

    /**
     * Alias for {@link Renderer.addPrograms}.
     * @public
     * @param {...(ShaderProgram | ShaderProgram[])} programs - ShaderProgram list.
     */
    public addShaders(...programs: (ShaderProgram | ShaderProgram[])[]) {
        this.addPrograms(...programs);
    }
}

export { Renderer };
