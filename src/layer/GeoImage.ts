import { nextHighestPowerOfTwo } from "../math";
import { BaseGeoImage } from "./BaseGeoImage";
import type { IBaseGeoImageParams } from "./BaseGeoImage";
import { isImageLoaded } from "../utils/shared";
import { Material } from "./Material";

export interface IGeoImageParams extends IBaseGeoImageParams {
    image?: HTMLImageElement | HTMLCanvasElement | ImageBitmap;
    src?: string;
}

/**
 * Used to load and display a single image over specific corner coordinates on the globe.
 * @class
 * @extends {BaseGeoImage}
 */
class GeoImage extends BaseGeoImage {
    /**
     * Image object.
     * @protected
     * @type {HTMLImageElement | HTMLCanvasElement | ImageBitmap}
     */
    protected _image: HTMLImageElement | HTMLCanvasElement | ImageBitmap | null;

    /**
     * Image source url path.
     * @protected
     * @type {string}
     */
    protected _src: string | null;

    protected _onLoad_: ((this: HTMLImageElement, ev: Event) => void) | null;

    constructor(name: string | null, options: IGeoImageParams = {}) {
        super(name, options);
        this._image = options.image || null;
        this._src = options.src || null;
        this._onLoad_ = null;
    }

    public override get instanceName(): string {
        return "GeoImage";
    }

    public override abortLoading() {
        if (this._image instanceof HTMLImageElement) {
            this._image.src = "";
        }
    }

    /**
     * Sets image source url path.
     * @public
     * @param {string} src - Image url path.
     */
    public setSrc(src: string) {
        this._planet && this._planet._geoImageCreator.remove(this);
        this._src = src;
        this._sourceReady = false;
        this._image = new Image();
        this._image.crossOrigin = "Anonymous";
        this._onLoad_ = this._onLoad.bind(this);
        this._image.addEventListener("load", this._onLoad_);
        this._image.src = src;
    }

    /**
     * Sets image object.
     * @public
     * @param {Image} image - Image object.
     */
    public setImage(image: HTMLImageElement) {
        this._planet && this._planet._geoImageCreator.remove(this);
        this._sourceReady = false;
        this._image = image;
        this._image.crossOrigin = "Anonymous";
        this._src = image.src;
        if (isImageLoaded(this._image)) {
            this._applyImage(this._image);
        } else {
            this._onLoad_ = this._onLoad.bind(this);
            this._image.addEventListener("load", this._onLoad_);
        }
    }

    /**
     * Creates source gl texture.
     * @virtual
     * @protected
     */
    protected override _createSourceTexture() {
        if (!this._sourceCreated && this._image) {
            const gl = this._planet!.renderer!.handler.gl!;
            gl.deleteTexture(this._sourceTexture as WebGLTexture);
            this._sourceTexture = this._planet!.renderer!.handler.createTexture_l(this._image, gl.RGBA8);
            this._sourceCreated = true;
        }
    }

    protected _onLoad(ev: Event) {
        // The image could be replaced while it was loading
        if (ev.target !== this._image) return;
        this._applyImage(this._image);
        if (this._image instanceof HTMLImageElement) {
            this._image.removeEventListener("load", this._onLoad_!);
        }
        this._onLoad_ = null;
    }

    protected _applyImage(img: HTMLImageElement | HTMLCanvasElement | ImageBitmap | null) {
        if (img) {
            const width = nextHighestPowerOfTwo(img.width * 2, 4096),
                height = nextHighestPowerOfTwo(img.height * 3, 4096);

            if (width !== this._frameWidth || height !== this._frameHeight) {
                this._frameWidth = width;
                this._frameHeight = height;
                this._refreshFrame = true;
            }

            this._sourceCreated = false;
            this._sourceReady = true;
            if (this._planet) {
                this._planet._geoImageCreator.add(this);
            }
        }
    }

    /**
     * Loads planet segment material. In this case - GeoImage source image.
     * @public
     * @param {Material} material - GeoImage planet material.
     */
    public override loadMaterial(material: Material) {
        material.isLoading = true;
        this._creationProceeding = true;
        if (!this._sourceReady && this._src) {
            if (this._image) {
                if (this._image instanceof HTMLImageElement) {
                    if (isImageLoaded(this._image)) {
                        this._applyImage(this._image);
                    } else {
                        this._onLoad_ = this._onLoad.bind(this);
                        this._image.addEventListener("load", this._onLoad_);
                    }
                }
            } else {
                this._image = new Image();
                this._image.crossOrigin = "Anonymous";
                this._onLoad_ = this._onLoad.bind(this);
                this._image.addEventListener("load", this._onLoad_);
                this._image.src = this._src;
            }
        } else if (this._planet) {
            this._planet._geoImageCreator.add(this);
        }
    }

    /**
     * @public
     * @param {Material} material - GeoImage material.
     */
    public override abortMaterialLoading(material: Material) {
        if (this._image && this._image instanceof HTMLImageElement) {
            this._image.src = "";
        }
        this._creationProceeding = false;
        material.isLoading = false;
        material.isReady = false;
    }
}

export { GeoImage };
