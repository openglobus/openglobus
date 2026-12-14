import { Layer } from "./Layer";
import { Node } from "../quadTree/Node";
import { Segment } from "../segment/Segment";
import type { ImageSource, WebGLTextureExt } from "../webgl/Handler";
import type { NumberArray4 } from "../math/Vec4";
import { NetworkMonitor } from "../utils/NetworkMonitor";

/**
 * @class Material
 * @param {Segment} segment
 * @param {Layer} layer
 */
class Material {
    public segment: Segment;
    public layer: Layer;
    public isReady: boolean;
    public texture: WebGLTextureExt | null;
    public pickingMask: WebGLTextureExt | null;

    public textureExists: boolean;
    public appliedNodeId: number;
    public appliedNode: Node | null;
    public texOffset: NumberArray4;
    public loadingAttempts: number;

    // vector data
    public _updateTexture: WebGLTextureExt | null;
    public _updatePickingMask: WebGLTextureExt | null;
    public pickingReady: boolean;

    /**
     * -1 when not loading, otherwise the network monitor session the loading started in.
     * @protected
     */
    protected _loadingSession: number = -1;

    constructor(segment: Segment, layer: Layer) {
        this.segment = segment;
        this.layer = layer;
        this.isReady = false;
        this.isLoading = false;
        this.texture = null;
        this.pickingMask = null;

        this.textureExists = false;
        this.appliedNodeId = 0;
        this.appliedNode = null;
        this.texOffset = [0.0, 0.0, 1.0, 1.0];
        this.loadingAttempts = 0;

        this._updateTexture = null;
        this._updatePickingMask = null;
        this.pickingReady = false;
    }

    /**
     * Material is loading now. A loading that started before the connection was restored
     * counts as finished, so that the data lost to the connection loss is loaded again.
     * @public
     * @type {boolean}
     */
    public get isLoading(): boolean {
        return this._loadingSession === NetworkMonitor.getDefault().session;
    }

    public set isLoading(value: boolean) {
        this._loadingSession = value ? NetworkMonitor.getDefault().session : -1;
    }

    public abortLoading() {
        this.layer.abortMaterialLoading(this);
    }

    /**
     * The own ready texture is re-uploaded with texSubImage2D instead of creating a new one.
     * It works while the image size stays the same, which is always true for tiles.
     * After textureNotExists() the material is ready too, but it may hold a parent or default
     * texture, which must not be overwritten.
     */
    public _createTexture(img: ImageSource) {
        const ownTexture = this.isReady && this.textureExists && !this.texture?.default ? this.texture : null;
        return this.layer._planet && this.layer.createTexture!(img, this.layer._internalFormat, null, ownTexture);
    }

    public applyImage(img: ImageSource) {
        if (this.segment.initialized) {
            this._updateTexture = null;
            //this.image = img;
            this.texture = this._createTexture(img);
            this.isReady = true;
            this.pickingReady = true;
            this.textureExists = true;
            this.isLoading = false;
            this.appliedNodeId = this.segment.node.nodeId;
            this.texOffset = [0.0, 0.0, 1.0, 1.0];
            this.segment.planet.renderer?.requestRedraw();
        }
    }

    public applyTexture(texture: WebGLTextureExt | null, pickingMask?: WebGLTextureExt | null) {
        if (this.segment.initialized) {
            this.texture = texture;
            this._updateTexture = null;
            this.pickingMask = pickingMask || null;
            this._updatePickingMask = null;
            this.isReady = true;
            this.pickingReady = true;
            this.textureExists = true;
            this.isLoading = false;
            this.appliedNodeId = this.segment.node.nodeId;
            this.texOffset = [0.0, 0.0, 1.0, 1.0];
            this.segment.planet.renderer?.requestRedraw();
        }
    }

    public textureNotExists() {
        if (this.segment.initialized) {
            this.pickingReady = true;
            this.isLoading = false;
            this.isReady = true;
            this.textureExists = false;
            this.segment.planet.renderer?.requestRedraw();
        }
    }

    public clear() {
        this.loadingAttempts = 0;
        this.layer.clearMaterial(this);
    }
}

export { Material };
