import { BillboardHandler } from "./billboard/BillboardHandler";
import { createEvents } from "../Events";
import type { EventsHandler } from "../Events";
import type { Entity } from "./Entity";
import { Ellipsoid } from "../ellipsoid/Ellipsoid";
import { Extent } from "../Extent";
import { LonLat } from "../LonLat";
import { EPSG3857 } from "../proj/EPSG3857";
import type { Proj } from "../proj/Proj";
import type { EntityCollectionNode } from "../quadTree/EntityCollectionNode";
import { GeoObjectHandler } from "./geoObject/GeoObjectHandler";
import { LabelHandler } from "./label/LabelHandler";
import { Vec3 } from "../math/Vec3";
import type { NumberArray3 } from "../math/Vec3";
import type { NumberArray4 } from "../math/Vec4";
import { createScaleByDistance, SCALE_BY_DISTANCE_1_TO_1 } from "../utils/shared";
import type { Planet } from "../scene/Planet";
import { PointCloudHandler } from "./pointCloud/PointCloudHandler";
import { PolylineHandler } from "./polyline/PolylineHandler";
import { RayHandler } from "./ray/RayHandler";
import { Scene } from "../scene/Scene";
import type { Node } from "../quadTree/Node";
import type { Segment } from "../segment/Segment";
import { StripHandler } from "./strip/StripHandler";
import type { Vector } from "../layer/Vector";
import { normalizeShadeMode, SHADE_PBR, type ShadeMode, type ShadeModeInput } from "../shadeModeConstants";

// A clamped point that moves less than this, in squared meters, keeps its position and its buffers
const CLAMP_EPSILON2 = 1e-8;

export type EntityCollectionEvents = EventsHandler<EntityCollectionEventList>;

interface IEntityCollectionParams {
    depthOffset?: number;
    visibility?: boolean;
    labelMaxLetters?: number;
    pickingEnabled?: boolean;
    receiveProjectors?: boolean;
    receiveShadows?: boolean;
    receiveFrameTransparency?: boolean;
    scaleByDistance?: NumberArray3 | NumberArray4;
    pickingScale?: number | NumberArray3;
    opacity?: number;
    shadeMode?: ShadeModeInput;
    entities?: Entity[];
    depthOrder?: number;
    disableCullFace?: boolean;
}

/**
 * An observable collection of og.Entity instances where each entity has a unique id.
 * Entity collection provides handlers for each type of entity like billboard, label or 3ds object.
 * @constructor
 * @param {Object} [options] - Entity options:
 * @param {Array.<Entity>} [options.entities] - Entities array.
 * @param {boolean} [options.visibility=true] - Entity visibility.
 * @param {number} [options.labelMaxLetters] - Maximum label letters per line used by the label handler.
 * @param {boolean} [options.pickingEnabled] - Enables/disables picking for all entity handlers.
 * @param {boolean} [options.receiveProjectors=true] - Enables/disables projector effect reception for this collection.
 * @param {boolean} [options.receiveFrameTransparency=false] - Enables/disables frame transparency reception for this collection.
 * @param {boolean} [options.receiveShadows=true] - Enables/disables shadow map reception for this collection.
 * @param {Array.<number>} [options.scaleByDistance] - Scale by distance parameters:
 * `[near, far, vanish, scale]`. The fourth entry is a plain multiplier and defaults to `1`, so
 * three entries are accepted as well.
 * See {@link EntityCollection#scaleByDistance} for what each entry means.
 * Default is `[MAX32, MAX32, MAX32, 1]` (no distance scaling).
 * @param {number|Array.<number>} [options.pickingScale] - Picking scale value or xyz scale array.
 * @param {number} [options.opacity] - Entity global opacity.
 * @param {number|string} [options.shadeMode=1] - Geo object shading mode: `0|none|unlit`, `0.5|phong`, `1|pbr`.
 * @param {number} [options.depthOrder=0] - Rendering order for grouped vector layer collections.
 * @param {Number} [options.depthOffset=0.0] - Signed world-space depth offset along the camera ray.
 * Negative values move geometry closer to the camera, positive values move it farther.
 * @param {boolean} [options.disableCullFace=false] - Disables back-face culling for geo object rendering.
 * //@fires entitymove
 * @fires draw
 * @fires drawend
 * @fires add
 * @fires remove
 * @fires entityadd
 * @fires entityremove
 * @fires entitychangename
 * @fires visibilitychange
 * @fires mousemove
 * @fires mouseenter
 * @fires mouseleave
 * @fires lclick
 * @fires rclick
 * @fires mclick
 * @fires ldblclick
 * @fires rdblclick
 * @fires mdblclick
 * @fires lup
 * @fires rup
 * @fires mup
 * @fires ldown
 * @fires rdown
 * @fires mdown
 * @fires lhold
 * @fires rhold
 * @fires mhold
 * @fires mousewheel
 * @fires touchmove
 * @fires touchstart
 * @fires touchend
 * @fires doubletouch
 * @fires touchleave
 * @fires touchenter
 */
class EntityCollection {
    static __counter__: number = 0;

    /**
     * Uniq identifier.
     * @public
     * @readonly
     */
    protected __id: number;

    /**
     * Render node context.
     * @public
     * @type {Scene}
     */
    public scene: Scene | null;

    /**
     * Visibility option.
     * @public
     * @type {boolean}
     */
    public _visibility: boolean;

    /**
     * Signed world-space depth offset along the camera ray.
     * Negative values move geometry closer to the camera, positive values move it farther.
     * 0.0 means no offset.
     * @public
     * @type {Number}
     */
    public depthOffset: number;

    /**
     * Billboards handler
     * @public
     * @type {BillboardHandler}
     */
    public billboardHandler: BillboardHandler;

    /**
     * Labels handler
     * @public
     * @type {LabelHandler}
     */
    public labelHandler: LabelHandler;

    /**
     * Polyline handler
     * @public
     * @type {PolylineHandler}
     */
    public polylineHandler: PolylineHandler;

    /**
     * Ray handler
     * @public
     * @type {RayHandler}
     */
    public rayHandler: RayHandler;

    /**
     * PointCloud handler
     * @public
     * @type {PointCloudHandler}
     */
    public pointCloudHandler: PointCloudHandler;

    /**
     * Strip handler
     * @public
     * @type {StripHandler}
     */
    public stripHandler: StripHandler;

    /**
     * Geo object handler
     * @public
     * @type {GeoObjectHandler}
     */
    public geoObjectHandler: GeoObjectHandler;

    /**
     * Entities array.
     * @public
     * @type {Array.<Entity>}
     */
    public _entities: Entity[];

    /**
     * Distance-based scaling for geoObjects, billboards, and labels.
     * [0] near - GeoObjects keep a fixed world size below this distance, then scale to
     * maintain a fixed screen size until `far`. Ignored by billboards and labels.
     * Set `near` to `0` to disable distance-based scaling.
     * [1] far - GeoObjects stop growing here. If `vanish > far`, all types start fading.
     * [2] vanish - Distance where the entity fades to zero. `vanish <= far` disables fading.
     * [3] scale - Optional multiplier for all types. Default is `1`.
     * @public
     * @type {Array.<number>}
     */
    public scaleByDistance: NumberArray4;

    public pickingScale: Float32Array;

    /**
     * Global opacity.
     * @protected
     * @type {number}
     */
    protected _opacity: number;

    /**
     * Opacity state during the animated opacity.
     * @public
     * @type {number}
     */
    public _fadingOpacity: number;

    /**
     * Entity collection events handler.
     * @public
     * @type {EntityCollectionEvents}
     */
    public events: EntityCollectionEvents;

    public rendererEvents: EntityCollectionEvents;

    /**
     * Used in EntityCollectionNode, also could be merged with _quadNode
     */
    public _layer?: Vector;
    public _quadNode?: EntityCollectionNode;

    public _shadeMode: ShadeMode;

    /**
     * Enables/disables projector effect reception for this collection.
     * @public
     * @type {boolean}
     */
    public receiveProjectors: boolean;

    /**
     * Enables/disables frame transparency reception for this collection.
     * @public
     * @type {boolean}
     */
    public receiveFrameTransparency: boolean;

    /**
     * Enables/disables shadow map reception for this collection.
     * Stored in the same material flags channel as projectors and frame transparency.
     * @public
     * @type {boolean}
     */
    public receiveShadows: boolean;

    /**
     * Disables `gl.CULL_FACE` for geo objects rendering passes (opaque/transparent).
     * Useful for rendering models with inverted/inconsistent triangle winding.
     * @public
     * @type {boolean}
     */
    public disableCullFace: boolean;

    protected _depthOrder: number;

    constructor(options: IEntityCollectionParams = {}) {
        this.__id = EntityCollection.__counter__++;

        this.scene = null;

        this._visibility = options.visibility == undefined ? true : options.visibility;

        this.depthOffset = options.depthOffset != undefined ? options.depthOffset : 0.0;

        this.billboardHandler = new BillboardHandler(this);

        this.labelHandler = new LabelHandler(this, options.labelMaxLetters);

        this.polylineHandler = new PolylineHandler(this);

        this.rayHandler = new RayHandler(this);

        this.pointCloudHandler = new PointCloudHandler(this);

        this.stripHandler = new StripHandler(this);

        this.geoObjectHandler = new GeoObjectHandler(this);

        if (options.pickingEnabled != undefined) {
            this.setPickingEnabled(options.pickingEnabled);
        }

        this.receiveProjectors = options.receiveProjectors ?? true;
        this.receiveFrameTransparency = options.receiveFrameTransparency ?? false;
        this.receiveShadows = options.receiveShadows ?? true;

        this._entities = [];

        this.scaleByDistance = createScaleByDistance(options.scaleByDistance, SCALE_BY_DISTANCE_1_TO_1);

        let pickingScale: Float32Array = new Float32Array([1.0, 1.0, 1.0]);
        if (options.pickingScale !== undefined) {
            if (options.pickingScale instanceof Array) {
                pickingScale[0] = options.pickingScale[0] || pickingScale[0];
                pickingScale[1] = options.pickingScale[1] || pickingScale[1];
                pickingScale[2] = options.pickingScale[2] || pickingScale[2];
            } else if (typeof options.pickingScale === "number") {
                pickingScale[0] = options.pickingScale;
                pickingScale[1] = options.pickingScale;
                pickingScale[2] = options.pickingScale;
            }
        }

        this._depthOrder = options.depthOrder || 0;

        this.pickingScale = pickingScale;

        this._opacity = options.opacity == undefined ? 1.0 : options.opacity;

        this._fadingOpacity = this._opacity;

        this.events = this.rendererEvents = createEvents<EntityCollectionEventList>(ENTITYCOLLECTION_EVENTS, this);

        this._shadeMode = normalizeShadeMode(options.shadeMode ?? SHADE_PBR);

        this.disableCullFace = options.disableCullFace ?? false;

        // initialize current entities
        if (options.entities) {
            this.addEntities(options.entities);
        }
    }

    public get depthOrder(): number {
        return this._depthOrder;
    }

    public set depthOrder(depghOrder: number) {
        this._depthOrder = depghOrder;
        if (this.scene) {
            this.scene.updateEntityCollectionsDepthOrder();
        }
    }

    public isEmpty(): boolean {
        return this._entities.length == 0;
    }

    get id(): number {
        return this.__id;
    }

    public get shadeMode(): ShadeMode {
        return this._shadeMode;
    }

    public set shadeMode(m: ShadeModeInput) {
        this._shadeMode = normalizeShadeMode(m);
    }

    public isEqual(ec: EntityCollection | null): boolean {
        return ec !== null && this.__id === ec.__id;
    }

    /**
     * Sets collection visibility.
     * @public
     * @param {boolean} visibility - Visibility flag.
     */
    public setVisibility(visibility: boolean) {
        this._visibility = visibility;
        this._fadingOpacity = this._opacity * (visibility ? 1 : 0);
        this.scene?.updateEntityCollectionsDepthOrder();
        this.events.dispatch(this.events.visibilitychange, this);
        this.requestRedraw();
    }

    /**
     * Requests the next frame to be rendered.
     * @public
     */
    public requestRedraw() {
        this.scene && this.scene.renderer && this.scene.renderer.requestRedraw();
    }

    /**
     * Sets the current time of polylines and strips with path times.
     * @public
     * @param {number} time - Time in the same units as the path times.
     */
    public setTime(time: number) {
        this.polylineHandler.setTime(time);
        this.stripHandler.setTime(time);
        this.requestRedraw();
    }

    /**
     * Sets opacity multipliers of the path parts passed and ahead of the current time.
     * @public
     * @param {number} past - Multiplier up to the current time.
     * @param {number} future - Multiplier after the current time.
     */
    public setTimeOpacity(past: number, future: number) {
        this.polylineHandler.setTimeOpacity(past, future);
        this.stripHandler.setTimeOpacity(past, future);
        this.requestRedraw();
    }

    /**
     * Returns collection visibility.
     * @public
     * @returns {boolean} Collection visibility flag.
     */
    public getVisibility(): boolean {
        return this._visibility;
    }

    /**
     * Sets collection opacity.
     * @public
     * @param {number} opacity - Opacity.
     */
    public setOpacity(opacity: number) {
        this._opacity = opacity;
        this.requestRedraw();
    }

    /**
     * Sets collection picking ability.
     * @public
     * @param {boolean} enable - Picking enable flag.
     */
    public setPickingEnabled(enable: boolean) {
        this.billboardHandler.pickingEnabled = enable;
        this.labelHandler.pickingEnabled = enable;
        this.polylineHandler.pickingEnabled = enable;
        this.rayHandler.pickingEnabled = enable;
        this.pointCloudHandler.pickingEnabled = enable;
        this.stripHandler.pickingEnabled = enable;
        this.geoObjectHandler.pickingEnabled = enable;
    }

    /**
     * Sets whether this collection receives projector effects.
     * @public
     * @param {boolean} enable - `true` to receive projector effects, `false` to ignore them.
     */
    public setReceiveProjectors(enable: boolean) {
        this.receiveProjectors = enable;
    }

    /**
     * Sets whether this collection receives frame transparency.
     * @public
     * @param {boolean} enable - `true` to receive frame transparency, `false` to ignore it.
     */
    public setReceiveFrameTransparency(enable: boolean) {
        this.receiveFrameTransparency = enable;
    }

    /**
     * Sets whether this collection receives shadow map effects.
     * @public
     * @param {boolean} enable - `true` to receive shadow map effects, `false` to ignore them.
     */
    public setReceiveShadows(enable: boolean) {
        this.receiveShadows = enable;
    }

    /**
     * Gets collection opacity.
     * @public
     * @returns {number} Collection opacity.
     */
    public getOpacity(): number {
        return this._opacity;
    }

    /**
     * Sets scale by distance parameters.
     * @public
     * @param {number} near - Distance below which a geoObject keeps its world size. Billboards
     * and labels ignore it; pass `0` to disable the world scale ramp.
     * @param {number} far - Distance up to which an entity keeps its size.
     * @param {number} [vanish] - Distance at which the size reaches zero. Defaults to `far`, which
     * means no fading at all: past `far` a billboard or a label keeps its screen size, and a
     * geoObject keeps the world size it reached there.
     * @param {number} [scale] - Plain multiplier applied on top, for every entity type.
     */
    public setScaleByDistance(near: number, far: number, vanish?: number, scale?: number) {
        let s = createScaleByDistance(
            [near, far, vanish != undefined ? vanish : far, scale != undefined ? scale : 1.0],
            this.scaleByDistance
        );

        // in place: layers hand the very same array to their collections
        this.scaleByDistance[0] = s[0];
        this.scaleByDistance[1] = s[1];
        this.scaleByDistance[2] = s[2];
        this.scaleByDistance[3] = s[3];

        this.requestRedraw();
    }

    public setVisibleSphere(p: Vec3, r: number) {
        this.polylineHandler.setVisibleSphere(p, r);
    }

    /**
     * Aligns collection entities to terrain.
     * Currently applies to polyline entities.
     */
    public applyTerrainCollision(nodes: Node[], visibleExtent: Extent) {
        const layer = this._layer;
        if (!layer || (!layer.clampToGround && !layer.relativeToGround) || !layer._planet || nodes.length === 0) {
            return;
        }

        const rtg = Number(layer.relativeToGround);
        const ellipsoid = layer._planet.ellipsoid;
        const res = new Vec3();
        const entities = this._entities;

        let proj: Proj = EPSG3857,
            ll: LonLat | undefined,
            lonLat: LonLat | number[] | undefined;

        const isInside = (seg: Segment): boolean => {
            if (seg._projection !== proj) {
                proj = seg._projection;
                ll = lonLat
                    ? seg.projectNative(lonLat instanceof LonLat ? lonLat : new LonLat(lonLat[0], lonLat[1]))
                    : undefined;
            }
            return !!ll && seg._extent.isInside(ll);
        };

        let lastSeg: Segment | null = null;
        let i = entities.length;

        while (i--) {
            const entity = entities[i];
            const p = entity.polyline;
            if (!p) continue;

            const ext = p._extent;
            const hasValidExtent = ext.southWest.lon <= ext.northEast.lon && ext.southWest.lat <= ext.northEast.lat;

            if (hasValidExtent && !visibleExtent.overlaps(ext)) continue;

            const mercPaths = p._pathLonLatMerc;
            const lonLatPaths = p.getPathLonLat();
            const cartPaths = p.getPath3v() as Vec3[][];
            const alt = (rtg && p.altitude) || entity._altitude || 0.0;

            let seg_i = Math.min(mercPaths.length, cartPaths.length);
            while (seg_i--) {
                const mercSeg = mercPaths[seg_i];
                const lonLatSeg = lonLatPaths[seg_i];
                const cartSeg = cartPaths[seg_i];
                if (!mercSeg || !cartSeg) continue;

                let point_i = Math.min(mercSeg.length, cartSeg.length);
                while (point_i--) {
                    const cart = cartSeg[point_i];
                    if (!cart) continue;

                    proj = EPSG3857;
                    ll = mercSeg[point_i];
                    lonLat = lonLatSeg && (lonLatSeg[point_i] as LonLat | number[] | undefined);

                    let seg: Segment | null = lastSeg && isInside(lastSeg) ? lastSeg : null;

                    let n_k = nodes.length;
                    while (!seg && n_k--) {
                        const s = nodes[n_k].segment;
                        if (s !== lastSeg && isInside(s)) {
                            seg = s;
                        }
                    }

                    if (!seg) continue;

                    lastSeg = seg;

                    // A tile with no terrain yet keeps the point where it is, it goes down when the terrain comes
                    if (!seg.renderVertices || !seg.renderVertices.length) continue;

                    seg.getTerrainPoint(cart, ll!, res);

                    if (alt) {
                        res.addA(ellipsoid.getSurfaceNormal3v(res).scale(alt));
                    }

                    if (res.distance2(cart) > CLAMP_EPSILON2) {
                        p.setPoint3v(res, point_i, seg_i, true);
                    }
                }
            }
        }
    }

    public appendChildEntity(entity: Entity) {
        this._addRecursively(entity);
    }

    protected _addRecursively(entity: Entity) {
        let rn: Scene | null = this.scene;
        if (rn) {
            if ((rn as Planet).ellipsoid && entity._cartesian.isZero() && !entity.relativePosition) {
                entity.setCartesian3v((rn as Planet).ellipsoid.lonLatToCartesian(entity._lonLat));
            }
        }

        this._setPickingColor(entity);
        entity._updateAbsolutePosition();
        entity.setScale3v(entity.getScale());

        // billboard
        entity.billboard && this.billboardHandler.add(entity.billboard);

        // label
        entity.label && this.labelHandler.add(entity.label);

        // polyline
        entity.polyline && this.polylineHandler.add(entity.polyline);

        // ray
        entity.ray && this.rayHandler.add(entity.ray);

        // pointCloud
        entity.pointCloud && this.pointCloudHandler.add(entity.pointCloud);

        // strip
        entity.strip && this.stripHandler.add(entity.strip);

        //geoObject
        entity.geoObject && this.geoObjectHandler.add(entity.geoObject);

        this.events.dispatch(this.events.entityadd, entity);

        for (let i = 0; i < entity.childEntities.length; i++) {
            entity.childEntities[i]._entityCollection = this;
            this._addRecursively(entity.childEntities[i]);
        }
    }

    /**
     * Adds entity to the collection and returns collection.
     * @public
     * @param {Entity} entity - Entity.
     * @returns {EntityCollection} Current collection instance.
     */
    public add(entity: Entity): EntityCollection {
        if (!entity._entityCollection) {
            entity._entityCollection = this;
            entity._entityCollectionIndex = this._entities.length;
            this._entities.push(entity);
            this._addRecursively(entity);
            this.requestRedraw();
        }
        return this;
    }

    /**
     * Adds entities array to the collection and returns collection.
     * @public
     * @param {Array.<Entity>} entities - Entities array.
     * @returns {EntityCollection} Current collection instance.
     */
    public addEntities(entities: Entity[]): EntityCollection {
        for (let i = 0, len = entities.length; i < len; i++) {
            this.add(entities[i]);
        }
        return this;
    }

    /**
     * Returns true if the entity belongs to this collection, otherwise returns false.
     * @public
     * @param {Entity} entity - Entity.
     * @returns {boolean} `true` if the entity belongs to this collection.
     */
    public belongs(entity: Entity) {
        return this.isEqual(entity._entityCollection);
    }

    protected _removeRecursively(entity: Entity) {
        entity._entityCollection = null;
        entity._entityCollectionIndex = -1;

        // billboard
        entity.billboard && this.billboardHandler.remove(entity.billboard);

        // label
        entity.label && this.labelHandler.remove(entity.label);

        // polyline
        entity.polyline && this.polylineHandler.remove(entity.polyline);

        // ray
        entity.ray && this.rayHandler.remove(entity.ray);

        // pointCloud
        entity.pointCloud && this.pointCloudHandler.remove(entity.pointCloud);

        // strip
        entity.strip && this.stripHandler.remove(entity.strip);

        // geoObject
        entity.geoObject && this.geoObjectHandler.remove(entity.geoObject);

        for (let i = 0; i < entity.childEntities.length; i++) {
            this._removeRecursively(entity.childEntities[i]);
        }
    }

    protected _removeEntity(entity: Entity) {
        if (entity.parent) {
            const parent = entity.parent;
            let arr = parent.childEntities;
            for (let i = 0, len = arr.length; i < len; i++) {
                if (arr[i].isEqual(entity)) {
                    arr.splice(i, 1);
                    break;
                }
            }
            entity.parent = null;
            entity.updateParentBounds(parent);

            if (entity._pickingColor === parent._pickingColor) {
                entity._pickingColor = new Vec3();
            }
        } else {
            this._entities.splice(entity._entityCollectionIndex, 1);
            this.reindexEntitiesArray(entity._entityCollectionIndex);
        }

        // clear picking color
        if (this.scene && this.scene.renderer) {
            this.scene.renderer.clearPickingColor(entity);
            entity._pickingColor.clear();
        }

        this._removeRecursively(entity);
    }

    /**
     * Removes entity from this collection.
     * @public
     * @param {Entity} entity - Entity to remove.
     */
    public removeEntity(entity: Entity) {
        if (this.belongs(entity)) {
            this._removeEntity(entity);
            this.events.dispatch(this.events.entityremove, entity);
            this.requestRedraw();
        }
    }

    public _removeEntitySilent(entity: Entity) {
        if (this.belongs(entity)) {
            this._removeEntity(entity);
            this.requestRedraw();
        }
    }

    /**
     * Creates or refresh collected entities picking color.
     * @public
     */
    public createPickingColors(entities: Entity[] = this._entities) {
        if (!(this.scene && this.scene.renderer)) return;
        for (let i = 0; i < entities.length; i++) {
            let ei = entities[i];
            this._setPickingColor(ei);
            this.createPickingColors(ei.childEntities);
        }
    }

    protected _setPickingColor(entity: Entity) {
        if (this.scene && this.scene.renderer) {
            if (entity._independentPicking || !entity.parent) {
                this.scene.renderer.assignPickingColor<Entity>(entity);
            } else {
                entity._pickingColor = entity.parent._pickingColor;
            }
            this.scene.renderer.assignPickingColor<Entity>(entity);
            entity.setPickingColor();
        }
    }

    /**
     * Refresh collected entities indexes from startIndex entities collection array position.
     * @public
     * @param {number} startIndex - Entities collection array index.
     */
    public reindexEntitiesArray(startIndex: number) {
        let e = this._entities;
        for (let i = startIndex; i < e.length; i++) {
            e[i]._entityCollectionIndex = i;
        }
    }

    /**
     * Adds this collection to render node.
     * @public
     * @param {Scene} scene - Render node.
     * @param {boolean} [isHidden] - Used in vector layers with planet-specific rendering.
     * @returns {EntityCollection} Current collection instance.
     */
    public addTo(scene: Scene, isHidden: boolean = false) {
        if (!this.scene) {
            scene.addEntityCollection(this, isHidden);
        }
        return this;
    }

    /**
     * This function is called in the Scene assign function.
     * @public
     * @param {Scene} scene
     */
    public bindScene(scene: Scene) {
        if (scene.renderer && scene.renderer.isInitialized()) {
            this.billboardHandler.setRenderer(scene.renderer);
            this.labelHandler.setRenderer(scene.renderer);
            this.rayHandler.setRenderer(scene.renderer);

            this.geoObjectHandler.bindScene(scene);
            this.polylineHandler.bindScene(scene);
            this.pointCloudHandler.bindScene(scene);
            this.stripHandler.bindScene(scene);

            scene.renderer.events.on("changerelativecenter", this._onChangeRelativeCenter);
            this._onChangeRelativeCenter(scene.renderer.relativeCenter);

            this.updateBillboardsTextureAtlas();
            this.updateLabelsFontAtlas();
            this.updateStrokeTextureAtlas();

            this.createPickingColors();
        }
    }

    protected _onChangeRelativeCenter = (c: Vec3) => {
        this.billboardHandler.setRelativeCenter(c);
        this.labelHandler.setRelativeCenter(c);
        this.geoObjectHandler.setRelativeCenter(c);
        this.polylineHandler.setRelativeCenter(c);
        this.stripHandler.setRelativeCenter(c);
        this.rayHandler.setRelativeCenter(c);
    };

    /**
     * Updates coordinates all lonLat entities in collection after collection attached to the planet node.
     * @protected
     * @param {Ellipsoid} ellipsoid - Globe ellipsoid.
     */
    protected _updateGeodeticCoordinates(ellipsoid: Ellipsoid) {
        let e = this._entities;
        let i = e.length;
        while (i--) {
            let ei = e[i];
            ei._lonLat && ei.setCartesian3v(ellipsoid.lonLatToCartesian(ei._lonLat));
        }
    }

    /**
     * Updates billboard texture atlas.
     * @public
     */
    public updateBillboardsTextureAtlas() {
        let b = this.billboardHandler.billboards;
        for (let i = 0; i < b.length; i++) {
            b[i].setSrc(b[i].getSrc());
        }
    }

    /**
     * Updates labels font atlas.
     * @public
     */
    public updateLabelsFontAtlas() {
        if (this.scene) {
            // let l = ([] as Label[]).concat(this.labelHandler.labels);
            // this.labelHandler._billboards = [];
            // for (let i = 0; i < l.length; i++) {
            //     this.labelHandler.assignFontAtlas(l[i]);
            // }
            this.labelHandler.updateFonts();
        }
    }

    /**
     * Updates stroke texture atlas.
     * @public
     */
    public updateStrokeTextureAtlas() {
        // Rays
        this.rayHandler.reloadTextures();

        //Polylines
        this.polylineHandler.reloadTextures();

        //Strips
        //@todo
    }

    /**
     * Removes collection from render node.
     * @public
     */
    public remove() {
        if (this.scene) {
            this.scene.removeEntityCollection(this);
            this.scene.renderer?.events.off("changerelativecenter", this._onChangeRelativeCenter);
            this.scene = null;
            this.events.dispatch(this.events.remove, this);
        }
    }

    /**
     * Gets entity array.
     * @public
     * @returns {Array.<Entity>} Entity array copy.
     */
    public getEntities(): Entity[] {
        return ([] as Entity[]).concat(this._entities);
    }

    /**
     * Safety entities loop.
     * @public
     * @param {function} callback - Entity callback.
     */
    public each(callback: Function) {
        let i = this._entities.length;
        while (i--) {
            let ei = this._entities[i];
            ei && callback(ei);
        }
    }

    /**
     * Removes all entities from collection and clear handlers.
     * @public
     */
    public clear() {
        // TODO: Optimize by replace delete
        // code to the clearEntity function.
        this.billboardHandler.clear();
        this.labelHandler.clear();
        this.polylineHandler.clear();
        this.rayHandler.clear();
        this.pointCloudHandler.clear();
        this.stripHandler.clear();
        this.geoObjectHandler.clear();

        let i = this._entities.length;
        while (i--) {
            let ei = this._entities[i];
            if (this.scene && this.scene.renderer) {
                this.scene.renderer.clearPickingColor(ei);
                ei._pickingColor.clear();
            }
            this._clearEntity(ei);
        }
        this._entities.length = 0;
        this._entities = [];

        this.requestRedraw();
    }

    /**
     * Clears entity recursively.
     * @private
     * @param {Entity} entity - Entity to clear.
     */
    protected _clearEntity(entity: Entity) {
        entity._entityCollection = null;
        entity._entityCollectionIndex = -1;
        for (let i = 0; i < entity.childEntities.length; i++) {
            this._clearEntity(entity.childEntities[i]);
        }
    }
}

type EntityCollectionEventList = [
    //"entitymove",
    "draw",
    "drawend",
    "add",
    "remove",
    "entityadd",
    "entityremove",
    "entitychangename",
    "visibilitychange",
    "mousemove",
    "mouseenter",
    "mouseleave",
    "lclick",
    "rclick",
    "mclick",
    "ldblclick",
    "rdblclick",
    "mdblclick",
    "lup",
    "rup",
    "mup",
    "ldown",
    "rdown",
    "mdown",
    "lhold",
    "rhold",
    "mhold",
    "mousewheel",
    "touchmove",
    "touchstart",
    "touchend",
    "doubletouch",
    "touchleave",
    "touchenter"
];

const ENTITYCOLLECTION_EVENTS: EntityCollectionEventList = [
    // /**
    //  * Triggered when entity has moved.
    //  * @event EntityCollection#entitymove
    //  */
    // "entitymove",

    /**
     * Triggered when collection entities begin draw.
     * @event EntityCollection#draw
     */
    "draw",

    /**
     * Triggered after collection has drawn.
     * @event EntityCollection#drawend
     */
    "drawend",

    /**
     * Triggered when added to the render node.
     * @event EntityCollection#add
     */
    "add",

    /**
     * Triggered when removed from the render node.
     * @event EntityCollection#remove
     */
    "remove",

    /**
     * Triggered when new entity added to the collection.
     * @event EntityCollection#entityadd
     */
    "entityadd",

    /**
     * Triggered when entity removes from the collection.
     * @event EntityCollection#entityremove
     */
    "entityremove",

    /**
     * Triggered when entity name changes.
     * @event EntityCollection#entitychangename
     */
    "entitychangename",

    /**
     * Triggered when visibility changes.
     * @event EntityCollection#visibilitychange
     */
    "visibilitychange",

    /**
     * Triggered when mouse moves over the entity.
     * @event EntityCollection#mousemove
     */
    "mousemove",

    /**
     * Triggered when mouse has entered over the entity.
     * @event EntityCollection#mouseenter
     */
    "mouseenter",

    /**
     * Triggered when mouse leaves the entity.
     * @event EntityCollection#mouseleave
     */
    "mouseleave",

    /**
     * Mouse left button clicked.
     * @event EntityCollection#lclick
     */
    "lclick",

    /**
     * Mouse right button clicked.
     * @event EntityCollection#rclick
     */
    "rclick",

    /**
     * Mouse right button clicked.
     * @event EntityCollection#mclick
     */
    "mclick",

    /**
     * Mouse left button double click.
     * @event EntityCollection#ldblclick
     */
    "ldblclick",

    /**
     * Mouse right button double click.
     * @event EntityCollection#rdblclick
     */
    "rdblclick",

    /**
     * Mouse middle button double click.
     * @event EntityCollection#mdblclick
     */
    "mdblclick",

    /**
     * Mouse left button up(stop pressing).
     * @event EntityCollection#lup
     */
    "lup",

    /**
     * Mouse right button up(stop pressing).
     * @event EntityCollection#rup
     */
    "rup",

    /**
     * Mouse middle button up(stop pressing).
     * @event EntityCollection#mup
     */
    "mup",

    /**
     * Mouse left button is just pressed down(start pressing).
     * @event EntityCollection#ldown
     */
    "ldown",

    /**
     * Mouse right button is just pressed down(start pressing).
     * @event EntityCollection#rdown
     */
    "rdown",

    /**
     * Mouse middle button is just pressed down(start pressing).
     * @event EntityCollection#mdown
     */
    "mdown",

    /**
     * Mouse left button is pressing.
     * @event EntityCollection#lhold
     */
    "lhold",

    /**
     * Mouse right button is pressing.
     * @event EntityCollection#rhold
     */
    "rhold",

    /**
     * Mouse middle button is pressing.
     * @event EntityCollection#mhold
     */
    "mhold",

    /**
     * Mouse wheel is rotated.
     * @event EntityCollection#mousewheel
     */
    "mousewheel",

    /**
     * Triggered when touch moves over the entity.
     * @event EntityCollection#touchmove
     */
    "touchmove",

    /**
     * Triggered when entity begins to touch.
     * @event EntityCollection#touchstart
     */
    "touchstart",

    /**
     * Triggered when entity ends touching.
     * @event EntityCollection#touchend
     */
    "touchend",

    /**
     * Triggered entity double touch.
     * @event EntityCollection#doubletouch
     */
    "doubletouch",

    /**
     * Triggered when touching leaves entity.
     * @event EntityCollection#touchleave
     */
    "touchleave",

    /**
     * Triggered when touch enters over the entity.
     * @event EntityCollection#touchenter
     */
    "touchenter"
];

export { EntityCollection };
