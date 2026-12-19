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

import { CompassButton } from "./control/CompassButton";
import { Control } from "./control/Control";
import { EarthCoordinates } from "./control/EarthCoordinates";
import { FreeNavigation } from "./control/FreeNavigation";
import { Ellipsoid } from "./ellipsoid/Ellipsoid";
import { EmptyTerrain } from "./terrain/EmptyTerrain";
import { Handler } from "./webgl/Handler";
import { isEmpty } from "./utils/shared";
import { Layer } from "./layer/Layer";
import { Navigation } from "./control/Navigation";
import type { NumberArray2 } from "./math/Vec2";
import type { NumberArray4 } from "./math/Vec4";
import { Planet } from "./scene/Planet";
import { PoweredBy } from "./control/PoweredBy";
import { ScaleControl } from "./control/ScaleControl";
import { Sun } from "./control/Sun";
import { TouchNavigation } from "./control/TouchNavigation";
import { Renderer } from "./renderer/Renderer";
import type { HdrFormat, HTMLDivElementExt } from "./renderer/Renderer";
import type { ExtensionHost } from "./extensions/ExtensionHost";
import type { IExtension } from "./extensions/types";
import { Scene } from "./scene/Scene";
import { Extent } from "./Extent";
import type { IAtmosphereParams } from "./control/atmosphere/Atmosphere";
import { QuadTreeStrategy } from "./quadTree";
import type { ShadeModeInput } from "./shadeModeConstants";

export interface IGlobeParams {
    attributionContainer?: HTMLElement;
    uiContainer?: HTMLElement;
    target?: string | HTMLElement;
    skybox?: Scene;
    pixelRatio?: number;
    msaa?: number;
    hdrFormat?: HdrFormat;
    floatDepth?: boolean;
    deferredDisabled?: boolean;
    name?: string;
    frustums?: NumberArray2[];
    ellipsoid?: Ellipsoid;
    maxGridSize?: number;
    nightTextureSrc?: string | null;
    specularTextureSrc?: string | null;
    specularMinCameraHeight?: number;
    nightMinCameraHeight?: number;
    minAltitude?: number;
    maxAltitude?: number;
    maxEqualZoomAltitude?: number;
    minEqualZoomAltitude?: number;
    minEqualZoomCameraSlope?: number;
    quadTreeStrategyPrototype?: typeof QuadTreeStrategy;
    maxLoadingRequests?: number;
    atmosphereEnabled?: boolean;
    aerialPerspectiveEnabled?: boolean;
    transitionOpacityEnabled?: boolean;
    terrain?: EmptyTerrain | EmptyTerrain[];
    controls?: Control[];
    minSlope?: number;
    sun?: {
        active?: boolean;
        stopped?: boolean;
        dateTime?: Date | null;
        localDateTime?: Date | null;
        useTimeZones?: boolean;
    };
    navigation?: {
        active?: boolean;
        inertia?: number;
        minInertia?: number;
        maxInertia?: number;
        minInertiaAltitude?: number;
        dragInertia?: number;
        minSlope?: number;
        mass?: number;
        zoomSpeed?: number;
        mode?: "north" | "adaptive" | "free";
        poleThreshold?: number;
        disableRotation?: boolean;
        disableTilt?: boolean;
    };
    layers?: Layer[];
    poweredBy?: boolean;
    viewExtent?: Extent | NumberArray4;
    autoActivate?: boolean;

    fontsSrc?: string;
    resourcesSrc?: string;
    atmosphereParameters?: IAtmosphereParams;
    minDistanceBeforeMemClear?: number;
    vectorTileSize?: number;
    gamma?: number;
    exposure?: number;
    maxNodesCount?: number;
    transparentBackground?: boolean;
    frameOpacity?: number;
    shadeMode?: ShadeModeInput;
    reverseDepth?: boolean;
    disableDepthRangeNear?: boolean;
    idleMode?: boolean;
    extensions?: IExtension[];
    excludeExtensions?: string[] | boolean;
}

const DEFAULT_NIGHT_SRC = `/night.png`;
const DEFAULT_SPEC_SRC = `/spec.png`;
const DEFAULT_RESOURCES_SRC = "/res";

/** @const {string} */
const PLANET_NAME_PREFIX = "globus_planet_";

/**
 * @typedef {Array<number>} LonLatCoordinate
 * @typedef {Array<LonLatCoordinate>} ExtentBoundingBox
 */

/**
 * Creates a WebGL context with globe.
 * @class
 *
 * @example <caption>Basic initialization</caption>
 * globus = new Globe({
 *     atmosphere: false,
 *     target: 'globus',
 *     name: 'Earth',
 *     controls: [
 *          new control.Navigation(),
 *          new control.KeyboardNavigation(),
 *          new control.EarthCoordinates(),
 *          new control.LayerSwitcher({),
 *          new control.TouchNavigation(),
 *          new control.Sun()
 *      ],
 *     terrain: new GlobusRGBTerrain(),
 *     layers: [new OpenStreetMap(), new Bing()],
 *     atmosphereEnabled: true
 * });
 *
 * @param {IGlobeParams} options - Options:
 * @param {string|HTMLElement} options.target - HTML element id where planet canvas have to be created.
 * @param {string} [options.name] - Planet name. Default is uniq identifier.
 * @param {EmptyTerrain | Array.<EmptyTerrain>} [options.terrain] - Terrain provider or providers array, where the first one becomes active. Default no terrain - og.terrain.EmptyTerrain.
 * @param {Array.<Control>} [options.controls] - Controls.
 * @param {Object} [options.sun] - Sun control options.
 * @param {Date|null} [options.sun.dateTime] - Fixed UTC time.
 * @param {Date|null} [options.sun.localDateTime] - Local time. Overrides dateTime if provided; null resets fixed lighting.
 * @param {Array.<Layer>} [options.layers] - Planet layers.
 * @param {Extent | ExtentBoundingBox} [options.viewExtent] [options.viewExtent] - Viewable starting extent.
 * @param {boolean} [options.autoActivate=true] - Globe rendering auto activation flag. True is default.
 * @param {boolean} [options.idleMode=false] - Skips a frame rendering when nothing has been changed. False is default.
 * @param {HTMLElement} [options.attributionContainer] - Container for attribution list.
 * @param {HTMLElement} [options.uiContainer] - Container for dialogs, the render container by default.
 * @param {number} [options.maxGridSize=128] = Maximal segment grid size. 128 is default
 * @param {string} [options.fontsSrc] - Fonts collection url.
 * @param {string} [options.resourcesSrc] - Resources root src.
 * @param {string} [options.nightTextureSrc] - Night-glowing image sources
 * @param {string} [options.specularTextureSrc] - Specular water mask image sourcr
 * @param {number} [options.specularMinCameraHeight=160000] - Minimal camera height for the specular mask; it fades in up to three times this height. Use 0 for planets without a coarse sea mask.
 * @param {number} [options.nightMinCameraHeight=3000000] - Minimal camera height for night lights; they fade in up to three times this height.
 * @param {number} [options.maxAltitude] - Maximal camera altitude above terrain
 * @param {number} [options.minAltitude=1.0] - Minimal camera altitude above terrain
 * @param {number} [options.maxEqualZoomAltitude] - Maximal altitude since segments on the screen became the same zoom level
 * @param {number} [options.minEqualZoomAltitude=10000.0] - Minimal altitude since segments on the screen became the same zoom level
 * @param {number} [options.minEqualZoomCameraSlope=0.8] - Minimal camera slope above the globe where segments on the screen became the same zoom level
 * @param {number} [options.loadingBatchSize=12] -
 * @param {number} [options.quadTreeStrategyPrototype] - Prototype of quadTree. QuadTreeStrategy for Earth is default.
 * @param {number} [options.msaa=0] - MSAA antialiasing parameter: 2,4,8,16. Default is 0.
 * @param {string} [options.hdrFormat="RGBA16F"] - Format of the forward and HDR render targets: "RGBA16F",
 * "SRGB8_ALPHA8" or "RGBA8". The 8-bit ones halve their memory traffic but clip colors above 1.0, so they
 * suit scenes without the atmosphere.
 * @param {boolean} [options.floatDepth=false] - Uses 32-bit float depth buffer, keeps very distant objects visible.
 * @param {boolean} [options.deferredDisabled=false] - Disables deferred and WOIT pipelines and renders objects with forward shaders.
 * @param {number} [options.pixelRatio] - Device pixel ratio. Default is current screen DPI.
 * @param {boolean} [options.atmosphereEnabled] - Enables atmosphere effect.
 * @param {boolean} [options.aerialPerspectiveEnabled=true] - Enables the atmosphere aerial perspective on the surface
 * when the camera is low.
 * @param {boolean} [options.transtitionOpacityEnabled] - Enables terrain smooth opacity transition effect.
 * @param {IAtmosphereParams} [options.atmosphereParameters] - Atmosphere model parameters.
 * @param {number} [options.gamma] - Gamma
 * @param {number} [options.exposure] - Exposure
 * @param {boolean} [options.transparentBackground=false] - Enables a transparent WebGL canvas background so HTML behind the globe container remains visible.
 * @param {number} [options.frameOpacity=1.0] - Frame opacity applied by renderer transparency flags.
 * @param {boolean} [options.reverseDepth=true] - Enables reverse-Z depth for the planet camera perspective mode.
 * @param {boolean} [options.disableDepthRangeNear=false] - Sets the near plane by the camera altitude only, not by the nearest drawn geometry.
 * @param {Array.<IExtension>} [options.extensions] - Extensions, they are activated when the globe starts.
 * @param {Array.<string>|boolean} [options.excludeExtensions] - Ids of the useExtension extensions not used
 * by this globe, true for all of them.
 */

class Globe {
    static __counter__: number = 0;

    public $target: HTMLElement | null;

    protected _instanceID: string;

    protected _canvas: HTMLCanvasElement;

    public $inner: HTMLDivElementExt;

    /**
     * Interface for the renderer context(events, input states, renderer nodes etc.)
     * @public
     * @type {Renderer}
     */
    public renderer: Renderer;

    /**
     * Planet node name. Access with this.renderer.<name>
     * @private
     * @type {String}
     */
    protected _planetName: string;

    public planet: Planet;

    public sun: Sun;

    public navigation: Navigation;

    constructor(options: IGlobeParams) {
        this.$target = null;

        this._instanceID = `__globus${Globe.__counter__++ ? Globe.__counter__ : ""}__`;
        (window as any)[this._instanceID] = this;

        //
        // Canvas creation
        //
        this._canvas = document.createElement("canvas");
        this._canvas.id = `canvas${this._instanceID}`;
        this._canvas.style.width = "100%";
        this._canvas.style.height = "100%";
        this._canvas.style.display = "block";
        this._canvas.style.opacity = "0.0";
        this._canvas.style.transition = "opacity 150ms";

        /**
         * Dom element where WebGL canvas creates
         * @public
         * @type {Element}
         */
        this.$inner = document.createElement("div");
        this.$inner.classList.add("og-inner");
        this.$inner.appendChild(this._canvas);

        this.$inner.attributions = document.createElement("div");
        if (options.attributionContainer) {
            options.attributionContainer.appendChild(this.$inner.attributions);
        } else {
            this.$inner.attributions.classList.add("og-attribution");
            this.$inner.appendChild(this.$inner.attributions);
        }

        if (options.target) {
            this.attachTo(options.target);
        }

        const _disableWheel = (e: Event) => {
            e.preventDefault();
        };

        this._canvas.onmouseenter = function () {
            document.addEventListener("mousewheel", _disableWheel, {
                capture: false,
                passive: false
            });
        };
        this._canvas.onmouseleave = function () {
            document.removeEventListener("mousewheel", _disableWheel);
        };

        this.renderer = new Renderer(
            new Handler(this._canvas, {
                autoActivate: false,
                pixelRatio: options.pixelRatio ?? Math.min(window.devicePixelRatio, 1.25),
                context: {
                    alpha: options.transparentBackground,
                    antialias: false,
                    premultipliedAlpha: true,
                    preserveDrawingBuffer: false
                }
            }),
            {
                autoActivate: false,
                idleMode: options.idleMode,
                msaa: options.msaa,
                hdrFormat: options.hdrFormat,
                depthComponent: options.floatDepth ? "DEPTH_COMPONENT32F" : "DEPTH_COMPONENT24",
                deferredDisabled: options.deferredDisabled,
                fontsSrc: options.fontsSrc,
                gamma: options.gamma,
                exposure: options.exposure,
                frameOpacity: options.frameOpacity,
                extensions: options.extensions,
                excludeExtensions: options.excludeExtensions,
                ...(options.transparentBackground && { clearColor: [0, 0, 0, 0] })
            }
        );

        this.renderer.extensions.globe = this;

        this.renderer.div = this.$inner;
        this.renderer.uiContainer = options.uiContainer || null;

        // Skybox
        if (options.skybox) {
            this.renderer.addScene(options.skybox);
        }

        this._planetName = options.name ? options.name : PLANET_NAME_PREFIX + Globe.__counter__;

        this.planet = new Planet({
            name: this._planetName,
            frustums: options.frustums,
            ellipsoid: options.ellipsoid,
            maxGridSize: options.maxGridSize,
            nightTextureSrc:
                options.nightTextureSrc === null
                    ? null
                    : options.nightTextureSrc || `${options.resourcesSrc || DEFAULT_RESOURCES_SRC}${DEFAULT_NIGHT_SRC}`,
            specularTextureSrc:
                options.specularTextureSrc === null
                    ? null
                    : options.specularTextureSrc ||
                      `${options.resourcesSrc || DEFAULT_RESOURCES_SRC}${DEFAULT_SPEC_SRC}`,
            specularMinCameraHeight: options.specularMinCameraHeight,
            nightMinCameraHeight: options.nightMinCameraHeight,
            minAltitude: options.minAltitude,
            maxAltitude: options.maxAltitude,
            maxEqualZoomAltitude: options.maxEqualZoomAltitude,
            minEqualZoomAltitude: options.minEqualZoomAltitude,
            minEqualZoomCameraSlope: options.minEqualZoomCameraSlope,
            quadTreeStrategyPrototype: options.quadTreeStrategyPrototype,
            maxLoadingRequests: options.maxLoadingRequests,
            atmosphereEnabled: options.atmosphereEnabled != undefined ? options.atmosphereEnabled : true,
            aerialPerspectiveEnabled: options.aerialPerspectiveEnabled,
            transitionOpacityEnabled: options.transitionOpacityEnabled,
            atmosphereParameters: options.atmosphereParameters,
            minDistanceBeforeMemClear: options.minDistanceBeforeMemClear,
            vectorTileSize: options.vectorTileSize,
            maxNodesCount: options.maxNodesCount,
            transparentBackground: options.transparentBackground,
            shadeMode: options.shadeMode,
            reverseDepth: options.reverseDepth,
            disableDepthRangeNear: options.disableDepthRangeNear
        });

        if (options.terrain) {
            if (Array.isArray(options.terrain)) {
                this.planet.addTerrains(options.terrain);
                if (options.terrain[0]) {
                    this.planet.setTerrain(options.terrain[0]);
                }
            } else {
                this.planet.setTerrain(options.terrain);
            }
        } else {
            this.planet.setTerrain(new EmptyTerrain());
        }

        this.renderer.addScene(this.planet);

        // Add controls
        if (options.controls) {
            this.planet.addControls(options.controls);
        } else {
            this.planet.addControls([
                new Navigation(),
                new TouchNavigation(),
                new EarthCoordinates(),
                new ScaleControl(),
                new CompassButton(),
                new FreeNavigation({ autoActivate: false, showInfo: false })
            ]);
        }

        const _controls = this.renderer.controls;
        let sun;
        let navigation;
        let poweredBy;
        for (let i in _controls) {
            if (_controls[i] instanceof Sun) {
                sun = _controls[i] as Sun;
            }
            if (_controls[i] instanceof Navigation) {
                navigation = _controls[i] as Navigation;
            }
            if (_controls[i] instanceof PoweredBy) {
                poweredBy = _controls[i] as PoweredBy;
            }
        }

        // "Powered by OpenGlobus" label. Pass `poweredBy: false` to turn it off.
        // Please read the note at the top of src/control/PoweredBy.ts before removing it.
        if (!poweredBy && options.poweredBy !== false) {
            this.planet.addControl(new PoweredBy());
        }

        if (!sun) {
            this.sun = new Sun({ useTimeZones: true });
            this.planet.addControl(this.sun);
        } else {
            this.sun = sun;
        }

        if (options.sun) {
            if (options.sun.active !== undefined && !options.sun.active) {
                this.sun.deactivate();
            }
            if (options.sun.stopped === true) {
                this.sun.stop();
            }
            if (options.sun.useTimeZones !== undefined) {
                this.sun.useTimeZones = options.sun.useTimeZones;
            }
            if (options.sun.dateTime !== undefined) {
                this.sun.setDateTime(options.sun.dateTime);
            }
            if (options.sun.localDateTime !== undefined) {
                this.sun.setLocalDateTime(options.sun.localDateTime);
            }
        }

        if (!navigation) {
            this.navigation = new Navigation();
            this.planet.addControl(this.navigation);
        } else {
            this.navigation = navigation;
        }

        if (options.navigation) {
            if (options.navigation.active !== undefined && !options.navigation.active) {
                this.navigation.deactivate();
            }
            if (options.navigation.inertia !== undefined) {
                this.navigation.inertia = options.navigation.inertia;
            }
            if (options.navigation.minInertia !== undefined) {
                this.navigation.minInertia = options.navigation.minInertia;
            }
            if (options.navigation.maxInertia !== undefined) {
                this.navigation.maxInertia = options.navigation.maxInertia;
            }
            if (options.navigation.minInertiaAltitude !== undefined) {
                this.navigation.minInertiaAltitude = options.navigation.minInertiaAltitude;
            }
            if (options.navigation.dragInertia !== undefined) {
                this.navigation.dragInertia = options.navigation.dragInertia;
            }
            if (options.navigation.minSlope !== undefined) {
                this.navigation.minSlope = options.navigation.minSlope;
            }
            if (options.navigation.mass !== undefined) {
                this.navigation.mass = options.navigation.mass;
            }
            if (options.navigation.zoomSpeed !== undefined) {
                this.navigation.zoomSpeed = options.navigation.zoomSpeed;
            }
            if (options.navigation.mode !== undefined) {
                this.navigation.setMode(options.navigation.mode);
            }
            if (options.navigation.poleThreshold !== undefined) {
                this.navigation.poleThreshold = options.navigation.poleThreshold;
            }
            if (options.navigation.disableRotation !== undefined) {
                this.navigation.disableRotation = options.navigation.disableRotation;
            }
            if (options.navigation.disableTilt !== undefined) {
                this.navigation.disableTilt = options.navigation.disableTilt;
            }
        }

        if (options.layers) {
            this.planet.addLayers(options.layers);
        }

        // TODO: view center, altitude, extent
        let ve = options.viewExtent;
        if (ve) {
            if (ve instanceof Array) {
                this.planet.viewExtentArr(ve);
            } else {
                this.planet.viewExtent(ve as Extent);
            }
        }

        // Run!
        if (options.autoActivate || isEmpty(options.autoActivate)) {
            this.start();
        }
    }

    /**
     * Globe extensions, the renderer extensions host.
     * @public
     * @type {ExtensionHost}
     */
    public get extensions(): ExtensionHost {
        return this.renderer.extensions;
    }

    public start() {
        this.renderer.start();
        this.fadeIn();
    }

    /**
     * Starts screen brightness fading in effect by the duration time.
     * @public
     */
    public fadeIn() {
        this._canvas.style.opacity = "1.0";
    }

    /**
     * Starts screen brightness fading out effect by the duration time.
     * @public
     */
    public fadeOut() {
        this._canvas.style.opacity = "0";
    }

    public attachTo(target: HTMLElement | string, isFirst?: boolean) {
        this.detach();

        let t;
        if (target instanceof HTMLElement) {
            t = target;
        } else {
            t = document.getElementById(target) || document.querySelector(target);
        }

        if (t) {
            this.$target = t as HTMLElement;
            if (isFirst && this.$target.firstChild) {
                this.$target.insertBefore(this.$inner, this.$target.firstChild);
            } else {
                t.appendChild(this.$inner);
            }
        } else {
            console.warn(`Target container not found. Provided target: ${target}`);
        }
    }

    public detach() {
        if (this.$target) {
            // Remember that when container is zero
            // sized(display none etc.) renderer frame will be stopped
            this.$target.removeChild(this.$inner);
            this.$target = null;
        }
    }

    public destroy() {
        this.renderer.extensions.destroy();
        this.detach();
        this.planet.layers.forEach((l) => l.remove());
        this.planet.destroy();
        this.renderer.destroy();
        (window as any)[this._instanceID] = null;
    }
}

export { Globe };
