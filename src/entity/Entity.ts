import * as mercator from "../mercator";
import * as utils from "../utils/shared";
import { Billboard } from "./billboard/Billboard";
import type { EntityCollection } from "./EntityCollection";
import type { IBillboardParams } from "./billboard/Billboard";
import type { EntityCollectionEvents } from "./EntityCollection";
import { Extent } from "../Extent";
import { Geometry } from "./geometry/Geometry";
import { GeoObject } from "./geoObject/GeoObject";
import type { IGeometryParams } from "./geometry/Geometry";
import type { IGeoObjectParams } from "./geoObject/GeoObject";
import { LonLat } from "../LonLat";
import { Label } from "./label/Label";
import type { ILabelParams } from "./label/Label";
import { Vec3 } from "../math/Vec3";
import type { NumberArray3 } from "../math/Vec3";
import type { NumberArray2 } from "../math/Vec2";
import type { Planet } from "../scene/Planet";
import { PointCloud } from "./pointCloud/PointCloud";
import { Polyline } from "./polyline/Polyline";
import type { IPointCloudParams } from "./pointCloud/PointCloud";
import type { IPolylineParams } from "./polyline/Polyline";
import { Ray } from "./ray/Ray";
import type { IRayParams } from "./ray/Ray";
import { Strip } from "./strip/Strip";
import type { IStripParams } from "./strip/Strip";
import type { Vector, VectorEventsType } from "../layer/Vector";
import type { EntityCollectionNode } from "../quadTree/EntityCollectionNode";
import { Quat } from "../math/Quat";
import { clamp } from "../math";
import { Box } from "../bv/Box";
import { Sphere } from "../bv/Sphere";
import type { NumberArray6 } from "../bv/Sphere";
import { EMPTY_BOUNDS, extendBounds, isEqualBounds, isSideLeft, transformBounds } from "../bv/bounds";

const __tempVec3__ = new Vec3();
const __tempQuat__ = new Quat();

// Bounds of an entity without geo objects are a point
const POINT_BOUNDS: NumberArray6 = [0, 0, 0, 0, 0, 0];

/**
 * Options for creating an {@link Entity}.
 * @property {string} [name] - Name of the entity.
 * @property {any} [properties] - Additional properties of the entity.
 * @property {Vec3 | NumberArray3} [cartesian] - Cartesian position.
 * @property {LonLat | NumberArray3 | NumberArray2} [lonlat] - Geographic coordinates.
 * @property {number} [altitude] - Altitude.
 * @property {boolean} [visibility] - Visibility flag.
 * @property {Billboard | IBillboardParams} [billboard] - Billboard object or parameters.
 * @property {Label | ILabelParams} [label] - Label object or parameters.
 * @property {Polyline | IPolylineParams} [polyline] - Polyline object or parameters.
 * @property {Ray | IRayParams} [ray] - Ray object or parameters.
 * @property {PointCloud | IPointCloudParams} [pointCloud] - Point cloud object or parameters.
 * @property {Geometry | IGeometryParams} [geometry] - Geometry object or parameters.
 * @property {GeoObject | IGeoObjectParams} [geoObject] - Geo object or parameters.
 * @property {Strip | IStripParams} [strip] - Strip object or parameters.
 * @property {boolean} [independentPicking] - Independent picking flag.
 * @property {boolean} [relativePosition] - When `true`, the entity position is relative to its parent.
 * @property {number} [pitch] - Rotation around local X-axis.
 * @property {number} [yaw] - Rotation around local Y-axis.
 * @property {number} [roll] - Rotation around local Z-axis.
 * @property {number | Vec3 | NumberArray3} [scale] - Scaling factor.
 * @property {boolean} [forceGlobalPosition] - Forces the entity to use the same world position as its parent.
 * @property {boolean} [forceGlobalRotation] - Forces the entity to use the same world rotation as its parent.
 * @property {boolean} [forceGlobalScale] - Forces the entity to use the same world scale as its parent.
 * @property {Vec3 | NumberArray3} [localPosition] - Local position offset.
 * @property {boolean} [batch] - Draws geo objects of the entity and its children with relative position as one mesh.
 */
export interface IEntityParams {
    name?: string;
    properties?: any;
    cartesian?: Vec3 | NumberArray3;
    lonlat?: LonLat | NumberArray3 | NumberArray2;
    altitude?: number;
    visibility?: boolean;
    billboard?: Billboard | IBillboardParams;
    label?: Label | ILabelParams;
    polyline?: Polyline | IPolylineParams;
    ray?: Ray | IRayParams;
    pointCloud?: PointCloud | IPointCloudParams;
    geometry?: Geometry | IGeometryParams;
    geoObject?: GeoObject | IGeoObjectParams;
    strip?: Strip | IStripParams;
    independentPicking?: boolean;
    relativePosition?: boolean;
    pitch?: number;
    yaw?: number;
    roll?: number;
    scale?: number | Vec3 | NumberArray3;
    forceGlobalPosition?: boolean;
    forceGlobalRotation?: boolean;
    forceGlobalScale?: boolean;
    localPosition?: Vec3 | NumberArray3;
    batch?: boolean;
}

/**
 * Entity combines multiple visual features into one object.
 * You can create it manually and add it to an entity collection.
 *
 * @class
 * @param {IEntityParams} [options] - Entity options.
 * @param {string} [options.name] - Name of the entity.
 * @param {any} [options.properties] - Additional properties of the entity.
 * @param {Vec3 | NumberArray3} [options.cartesian] - Cartesian position.
 * @param {LonLat | NumberArray3 | NumberArray2} [options.lonlat] - Geographic coordinates.
 * @param {number} [options.altitude] - Altitude.
 * @param {boolean} [options.visibility] - Visibility flag.
 * @param {Billboard | IBillboardParams} [options.billboard] - Billboard object or parameters.
 * @param {Label | ILabelParams} [options.label] - Label object or parameters.
 * @param {Polyline | IPolylineParams} [options.polyline] - Polyline object or parameters.
 * @param {Ray | IRayParams} [options.ray] - Ray object or parameters.
 * @param {PointCloud | IPointCloudParams} [options.pointCloud] - Point cloud object or parameters.
 * @param {Geometry | IGeometryParams} [options.geometry] - Geometry object or parameters.
 * @param {GeoObject | IGeoObjectParams} [options.geoObject] - Geo object or parameters.
 * @param {Strip | IStripParams} [options.strip] - Strip object or parameters.
 * @param {boolean} [options.independentPicking] - Independent picking flag.
 * @param {boolean} [options.relativePosition] - When `true`, the entity position is relative to its parent.
 * @param {number} [options.pitch] - Rotation around local X-axis in radians.
 * @param {number} [options.yaw] - Rotation around local Y-axis in radians.
 * @param {number} [options.roll] - Rotation around local Z-axis in radians.
 * @param {number | Vec3 | NumberArray3} [options.scale] - Scaling factor.
 * @param {boolean} [options.forceGlobalPosition] - Forces the entity to use the same world position as its parent.
 * @param {boolean} [options.forceGlobalRotation] - Forces the entity to use the same world rotation as its parent.
 * @param {boolean} [options.forceGlobalScale] - Forces the entity to use the same world scale as its parent.
 * @param {Vec3 | NumberArray3} [options.localPosition] - Local position offset.
 * @param {boolean} [options.batch] - Draws geo objects of the entity and its children with relative position as one mesh.
 */
class Entity {
    static __counter__: number = 0;

    protected _name: string;

    /**
     * Unique identifier.
     * @public
     * @readonly
     */
    protected __id: number;

    /**
     * User-defined entity properties.
     * @public
     * @type {Object}
     */
    public properties: any;

    /**
     * Children entities.
     * @public
     * @type {Array.<Entity>}
     */
    public childEntities: Entity[];

    public forceGlobalPosition: boolean;

    public forceGlobalRotation: boolean;

    public forceGlobalScale: boolean;

    /**
     * Parent entity.
     * @public
     * @type {Entity}
     */
    public parent: Entity | null;

    /**
     * Entity cartesian position.
     * @protected
     * @type {Vec3}
     */
    public _cartesian: Vec3;

    /**
     * Absolute cartesian position of the root entity.
     * @protected
     * @type {Vec3}
     */
    protected _rootCartesian: Vec3;

    protected _localPosition: Vec3;
    protected _absoluteLocalPosition: Vec3;

    /**
     * Absolute cartesian position of the entity itself, i.e. `_rootCartesian + _absoluteLocalPosition`.
     * @protected
     * @type {Vec3}
     */
    protected _absoluteCartesian: Vec3;

    /**
     * Geodetic entity coordinates.
     * @public
     * @type {LonLat}
     */
    public _lonLat: LonLat;

    /**
     * World Mercator entity coordinates.
     * @public
     * @type {LonLat}
     */
    public _lonLatMerc: LonLat;

    /**
     * Entity altitude.
     * @public
     * @type {number}
     */
    public _altitude: number;

    /**
     * Visibility flag.
     * @protected
     * @type {boolean}
     */
    protected _visibility: boolean;

    /**
     * Entity collection that this entity belongs to.
     * @public
     * @type {EntityCollection}
     */
    public _entityCollection: EntityCollection | null;

    /**
     * Index of this entity in the collection array.
     * @public
     * @type {number}
     */
    public _entityCollectionIndex: number;

    /**
     * Assigned vector layer.
     * @public
     * @type {Vector}
     */
    public _layer: Vector | null;

    /**
     * Index of this entity in the layer array.
     * @public
     * @type {number}
     */
    public _layerIndex: number;

    /**
     * Picking color.
     * @public
     * @type {Vec3}
     */
    public _pickingColor: Vec3;

    public _independentPicking: boolean;

    protected _featureConstructorArray: Record<string, [any, Function]>;

    /**
     * Billboard entity.
     * @public
     * @type {Billboard | null}
     */
    public billboard: Billboard | null;

    /**
     * Text label entity.
     * @public
     * @type {Label | null}
     */
    public label: Label | null;

    /**
     * Polyline entity.
     * @public
     * @type {Polyline | null}
     */
    public polyline: Polyline | null;

    /**
     * Ray entity.
     * @public
     * @type {Ray | null}
     */
    public ray: Ray | null;

    /**
     * Point cloud entity.
     * @public
     * @type {PointCloud | null}
     */
    public pointCloud: PointCloud | null;

    /**
     * Geometry entity (available only in vector layers).
     * @public
     * @type {Geometry | null}
     */
    public geometry: Geometry | null;

    /**
     * Geo object entity.
     * @public
     * @type {GeoObject | null}
     */
    public geoObject: GeoObject | null;

    /**
     * Strip entity.
     * @public
     * @type {Strip | null}
     */
    public strip: Strip | null;

    public _nodePtr?: EntityCollectionNode;

    protected _batch: boolean;
    protected _relativePosition: boolean;
    protected _pitchRad: number;
    protected _yawRad: number;
    protected _rollRad: number;
    protected _scale: Vec3;
    protected _absoluteScale: Vec3;
    protected _qFrame: Quat;
    protected _qRot: Quat;
    protected _directQRot: Quat;
    public _absoluteQRot: Quat;
    protected _useDirectQuaternion: boolean;
    protected _opacity: number | null;

    /**
     * Box of the geo objects of the entity and its parts along the entity axes, in meters.
     * Parts are the children with relative position.
     * @protected
     * @type {NumberArray6}
     */
    protected _localBounds: NumberArray6;

    /**
     * The same box along the axes of the parent.
     * @protected
     * @type {NumberArray6}
     */
    protected _parentBounds: NumberArray6;

    protected _bsphere: Sphere | null;
    protected _bbox: Box | null;

    constructor(options: IEntityParams = {}) {
        options.properties = options.properties || {};

        this.__id = Entity.__counter__++;

        this._name = options.name || `entity:${this.__id}`;

        this.properties = options.properties || {};

        //this.properties.name = this.properties.name != undefined ? this.properties.name : "";

        this.childEntities = [];

        this.parent = null;

        this.forceGlobalPosition = options.forceGlobalPosition || false;

        this.forceGlobalRotation = options.forceGlobalRotation || false;

        this.forceGlobalScale = options.forceGlobalScale || false;

        this._cartesian = utils.createVec3(options.cartesian);

        this._rootCartesian = new Vec3();

        this._localPosition = utils.createVec3(options.localPosition);
        this._absoluteLocalPosition = new Vec3();
        this._absoluteCartesian = new Vec3();

        this._lonLat = utils.createLonLat(options.lonlat);

        this._lonLatMerc = new LonLat();

        this._altitude = options.altitude || 0.0;

        this._visibility = options.visibility != undefined ? options.visibility : true;

        this._entityCollection = null;

        this._entityCollectionIndex = -1;

        this._layer = null;

        this._layerIndex = -1;

        this._pickingColor = new Vec3(0, 0, 0);

        this._independentPicking = options.independentPicking || false;

        this._batch = options.batch || false;

        this._relativePosition = options.relativePosition || false;

        this._pitchRad = options.pitch || 0;
        this._yawRad = options.yaw || 0;
        this._rollRad = options.roll || 0;

        this._scale = utils.createVec3(options.scale, new Vec3(1, 1, 1));
        this._absoluteScale = this._scale.clone();

        this._qFrame = Quat.IDENTITY;
        this._qRot = Quat.IDENTITY;
        this._absoluteQRot = Quat.IDENTITY;
        this._useDirectQuaternion = false;
        this._directQRot = Quat.IDENTITY;
        this._opacity = null;

        this._localBounds = EMPTY_BOUNDS;
        this._parentBounds = EMPTY_BOUNDS;
        this._bsphere = null;
        this._bbox = null;

        this._featureConstructorArray = {
            billboard: [Billboard, this.setBillboard],
            label: [Label, this.setLabel],
            polyline: [Polyline, this.setPolyline],
            pointCloud: [PointCloud, this.setPointCloud],
            geometry: [Geometry, this.setGeometry],
            geoObject: [GeoObject, this.setGeoObject],
            strip: [Strip, this.setStrip],
            ray: [Ray, this.setRay]
        };

        this.billboard = this._createOptionFeature<Billboard, IBillboardParams>("billboard", options.billboard);

        this.label = this._createOptionFeature<Label, ILabelParams>("label", options.label);

        this.polyline = this._createOptionFeature<Polyline, IPolylineParams>("polyline", options.polyline);

        this.ray = this._createOptionFeature<Ray, IRayParams>("ray", options.ray);

        this.pointCloud = this._createOptionFeature<PointCloud, IPolylineParams>("pointCloud", options.pointCloud);

        this.geometry = this._createOptionFeature<Geometry, IGeometryParams>("geometry", options.geometry);

        this.geoObject = this._createOptionFeature<GeoObject, IGeoObjectParams>("geoObject", options.geoObject);

        this.strip = this._createOptionFeature<Strip, IStripParams>("strip", options.strip);
    }

    /**
     * Entity name. The setter triggers `entitychangename` on the layer or the collection of the entity.
     * @public
     * @type {string}
     */
    public get name(): string {
        return this._name;
    }

    public set name(name: string) {
        if (name !== this._name) {
            this._name = name;
            // Child entities have no layer reference
            const events = this.rootEntity.rendererEvents;
            events?.dispatch(events.entitychangename, this);
        }
    }

    public get isEmpty(): boolean {
        return !(
            this.strip ||
            this.polyline ||
            this.ray ||
            this.geoObject ||
            this.geometry ||
            this.billboard ||
            this.label ||
            this.pointCloud
        );
    }

    /**
     * Returns the root entity.
     * @public
     * @returns {Entity} Root entity.
     */
    public get rootEntity(): Entity {
        let pn: Entity | null = this;
        while (pn) {
            if (!pn.parent) {
                return pn;
            }
            pn = pn.parent;
        }
        return this;
    }

    /**
     * Bounding sphere of the geo objects of the entity and its children with relative position, in the scene
     * coordinates. It is always ready and follows the entity. Does not include `scaleByDistance`.
     * @public
     * @type {Sphere}
     */
    public get bsphere(): Sphere {
        if (!this._bsphere) {
            this._bsphere = new Sphere();
            this._updateAbsoluteBounds();
        }
        return this._bsphere;
    }

    /**
     * Bounding box of the same geo objects as in `bsphere`. It is turned together with the entity.
     * @public
     * @type {Box}
     */
    public get bbox(): Box {
        if (!this._bbox) {
            this._bbox = new Box();
            this._updateAbsoluteBounds();
        }
        return this._bbox;
    }

    /**
     * Sets whether the entity position is relative to its parent.
     * @param {boolean} isRelative - Relative-position flag.
     */
    public set relativePosition(isRelative: boolean) {
        if (isRelative !== this._relativePosition) {
            let cart = this.getAbsoluteCartesian(),
                pitch = this.getAbsolutePitch(),
                yaw = this.getAbsoluteYaw(),
                roll = this.getAbsoluteRoll();

            this._relativePosition = isRelative;
            this._updateBatch();

            // TODO: probably should use this.rootEntity here.
            if (this.parent) {
                this._rootCartesian.copy(this.parent._rootCartesian);
            }

            if (!isRelative) {
                this.setCartesian3v(cart);
                this.setPitch(pitch);
                this.setYaw(yaw);
                this.setRoll(roll);
            } else if (this.parent) {
                this.setAbsoluteCartesian3v(cart);
                this.setAbsolutePitch(pitch);
                this.setAbsoluteYaw(yaw);
                this.setAbsoluteRoll(roll);
            }
        }
    }

    /**
     * Returns whether the entity position is relative to its parent.
     * @public
     * @returns {boolean}
     */
    public get relativePosition(): boolean {
        return this._relativePosition;
    }

    /**
     * Sets whether geo objects of the entity and its children with relative position are drawn as one mesh.
     * It is for models with many parts, the parts still can be picked, moved and changed one by one.
     * @param {boolean} batch - Batch flag.
     */
    public set batch(batch: boolean) {
        if (batch !== this._batch) {
            this._batch = batch;
            this._updateBatch();
        }
    }

    /**
     * Returns whether geo objects of the entity and its children are drawn as one mesh.
     * @public
     * @returns {boolean}
     */
    public get batch(): boolean {
        return this._batch;
    }

    /**
     * Returns the root entity of the batch that this entity belongs to, null when there is no batch.
     * @public
     * @returns {Entity | null} -
     */
    public getBatchRoot(): Entity | null {
        let entity: Entity | null = this;
        while (entity && !entity._batch) {
            entity = entity._relativePosition ? entity.parent : null;
        }
        return entity;
    }

    /**
     * Moves geo objects of the entity and its children to the batch they belong to now.
     * @protected
     */
    protected _updateBatch() {
        if (this.geoObject && this._entityCollection) {
            this._entityCollection.geoObjectHandler.add(this.geoObject);
        }

        for (let i = 0; i < this.childEntities.length; i++) {
            if (!this.childEntities[i]._batch) {
                this.childEntities[i]._updateBatch();
            }
        }
    }

    /**
     * Gets current entity collection container.
     * @public
     * @returns {EntityCollection | null}
     */
    public get entityCollection(): EntityCollection | null {
        return this._entityCollection;
    }

    /**
     * Returns the entity id.
     * @public
     * @returns {number}
     */
    public get id(): number {
        return this.__id;
    }

    /**
     * Checks if the given entity is equal to the current entity.
     * @param {Entity} entity - The entity to compare.
     * @returns {boolean} True if entities are equal, otherwise false.
     */
    public isEqual(entity: Entity): boolean {
        return this.__id === entity.__id;
    }

    /**
     * Gets the layer index of the entity.
     * @returns {number} The layer index.
     */
    public get layerIndex(): number {
        return this._layerIndex;
    }

    /**
     * Returns the instance class name.
     * @returns {string} Always `"Entity"`.
     */
    public get instanceName(): string {
        return "Entity";
    }

    protected _createOptionFeature<T, K>(featureName: string, options?: T | K): T | null {
        if (options) {
            let c = this._featureConstructorArray[featureName];
            return c[1].call(this, new c[0](options)) as T;
        }
        return null;
    }

    /**
     * Gets the collection index of the entity.
     * @returns {number} The entity collection index.
     */
    public getCollectionIndex(): number {
        return this._entityCollectionIndex;
    }

    /**
     * Adds the entity to a collection or vector layer.
     * @public
     * @param {EntityCollection | Vector} collection - Target collection or vector layer.
     * @returns {Entity} This object.
     */
    public addTo(collection: EntityCollection | Vector): Entity {
        collection.add(this);
        return this;
    }

    /**
     * Removes the entity from its collection or layer.
     * @public
     */
    public remove() {
        this._layer && this._layer.removeEntity(this);
        this._entityCollection && this._entityCollection.removeEntity(this);
        return this;
    }

    /**
     * Sets the entity visibility.
     * @public
     * @param {boolean} visibility - Entity visibility.
     */
    public setVisibility(visibility: boolean) {
        this._visibility = visibility;

        // billboards
        this.billboard && this.billboard.setVisibility(visibility);

        // geoObject
        this.geoObject && this.geoObject.setVisibility(visibility);

        // labels
        this.label && this.label.setVisibility(visibility);

        // polyline
        this.polyline && this.polyline.setVisibility(visibility);

        // ray
        this.ray && this.ray.setVisibility(visibility);

        // strip
        this.strip && this.strip.setVisibility(visibility);

        // geometry
        this.geometry && this.geometry.setVisibility(visibility);

        // pointCloud
        this.pointCloud && this.pointCloud.setVisibility(visibility);

        for (let i = 0; i < this.childEntities.length; i++) {
            this.childEntities[i].setVisibility(visibility);
        }
    }

    /**
     * Sets entity opacity for all available features.
     * @public
     * @param {number} opacity - Entity opacity.
     */
    public setOpacity(opacity: number) {
        const clampedOpacity = clamp(opacity, 0.0, 1.0);
        const shouldApply = this._opacity == null || clampedOpacity !== this._opacity;

        if (!shouldApply) {
            return;
        }

        this._opacity = clampedOpacity;
        this.billboard && this.billboard.setOpacity(clampedOpacity);
        this.geoObject && this.geoObject.setOpacity(clampedOpacity);
        this.label && this.label.setOpacity(clampedOpacity);
        this.polyline && this.polyline.setOpacity(clampedOpacity);
        this.ray && this.ray.setOpacity(clampedOpacity);
        this.geometry &&
            this.geometry
                .setFillOpacity(clampedOpacity)
                .setLineOpacity(clampedOpacity)
                .setStrokeOpacity(clampedOpacity);
        this.pointCloud && this.pointCloud.setOpacity(clampedOpacity);
        this.strip && this.strip.setOpacity(clampedOpacity);
    }

    /**
     * Returns entity opacity.
     * @public
     * @returns {number} Entity opacity.
     */
    public getOpacity(): number {
        return this._opacity == null ? 1.0 : this._opacity;
    }

    /**
     * Returns entity visibility.
     * @public
     * @returns {boolean} Entity visibility flag.
     */
    public getVisibility() {
        return this._visibility;
    }

    /**
     * Sets entity cartesian position.
     * @public
     * @param {Vec3} cartesian - Cartesian position in 3D space.
     */
    public setCartesian3v(cartesian: Vec3) {
        this.setCartesian(cartesian.x, cartesian.y, cartesian.z);
    }

    /**
     * Returns the local scale.
     * @public
     * @returns {Vec3}
     */
    public getScale(): Vec3 {
        return this._scale;
    }

    /**
     * Sets per-axis local scale.
     * @public
     * @param {Vec3} scale - Scale vector.
     */
    public setScale3v(scale: Vec3) {
        this._scale.copy(scale);
        this._propagateGlobalScale(this._scale);
        this._updateAbsolutePosition();
    }

    protected _propagateGlobalScale(scale: Vec3) {
        for (let i = 0; i < this.childEntities.length; i++) {
            let chi = this.childEntities[i];
            if (chi.forceGlobalScale) {
                chi._scale.copy(scale);
                chi._propagateGlobalScale(scale);
            }
        }
    }

    /**
     * Sets uniform local scale.
     * @public
     * @param {number} val - Scale value.
     */
    public setScale(val: number) {
        this._scale.set(val, val, val);
        this._propagateGlobalScale(this._scale);
        this._updateAbsolutePosition();
    }

    /**
     * Returns the absolute rotation for the given direct rotation in the scene frame.
     * For a nested entity pass the product of direct rotations from the root and the frame at the root position.
     * @public
     * @param {Quat} directRotation - Direct rotation, as in setDirectQuaternionRotation.
     * @param {Quat} frame - Frame rotation at the root position, as returned by Scene.getFrameRotation.
     * @param {Quat} [out] - Output quaternion, may be the same object as an argument.
     * @returns {Quat} Absolute rotation.
     */
    public static computeAbsoluteRotation(directRotation: Quat, frame: Quat, out: Quat = new Quat()): Quat {
        if (frame.isEqual(Quat.IDENTITY)) {
            return out.copy(directRotation);
        }
        return frame.conjugate().mulRes(directRotation, out);
    }

    /**
     * Gets the absolute rotation direction of the entity.
     * @public
     * @returns {Quat} The absolute rotation quaternion.
     */
    public getAbsoluteRotation(): Quat {
        return this._absoluteQRot.clone();
    }

    /**
     * Gets the local rotation of the entity. For the root entity it is equal to the absolute rotation.
     * @public
     * @returns {Quat} The rotation quaternion.
     */
    public getRotation(): Quat {
        return this._qRot;
    }

    /**
     * Rotates the entity to look at a given point in world coordinates.
     * @public
     * @param {Vec3} cart - The target position to look at.
     */
    public setLook3v(cart: Vec3) {
        let lq = new Quat();
        let p0 = this.getAbsoluteCartesian();
        let rot;
        if (this._entityCollection) {
            let up = (this._entityCollection.scene as Planet).ellipsoid.getSurfaceNormal3v(p0);
            rot = lq.setLookRotation(cart.sub(p0), up).conjugate();
        } else {
            rot = lq.setLookRotation(cart.sub(p0), Vec3.UP).conjugate();
        }
        this.setAbsoluteRotation(rot);
    }

    /**
     * Rotates the entity to look at a given geographic coordinate.
     * @public
     * @param {LonLat} lonLat - The longitude and latitude to look at.
     */
    public setLookLonLat(lonLat: LonLat) {
        if (this._entityCollection) {
            let cart = (this._entityCollection.scene as Planet).ellipsoid.lonLatToCartesian(lonLat);
            this.setLook3v(cart);
        }
    }

    /**
     * Sets the absolute rotation of the entity.
     * @public
     * @param {Quat} rot - The new absolute rotation quaternion.
     */
    public setAbsoluteRotation(rot: Quat) {
        if (this.parent && this._relativePosition) {
            this.setDirectQuaternionRotation(this.parent._absoluteQRot.conjugate().mul(rot));
        } else {
            this.setDirectQuaternionRotation(this._qFrame.isEqual(Quat.IDENTITY) ? rot : this._qFrame.mul(rot));
        }
    }

    /**
     * Sets the local rotation of the entity.
     * @param {Quat} rot - The new rotation quaternion.
     */
    public setRotation(rot: Quat) {
        this._useDirectQuaternion = false;

        this._pitchRad = rot.getPitch();
        this._yawRad = rot.getYaw();
        this._rollRad = rot.getRoll();

        this._updateAbsolutePosition();
    }

    /**
     * Sets rotation directly from glTF quaternion with common coordinate system conversion.
     * This method avoids the current pitch/yaw/roll conversion.
     * @public
     * @param {Quat} rot - Quaternion from glTF.
     */
    public setDirectQuaternionRotation(rot: Quat) {
        this._directQRot.copy(rot);
        this._useDirectQuaternion = true;

        this._pitchRad = rot.getPitch();
        this._yawRad = rot.getYaw();
        this._rollRad = rot.getRoll();

        this._updateAbsolutePosition();
    }

    /**
     * Sets the pitch rotation of the entity.
     * @param {number} val - The new pitch angle in radians.
     */
    public setPitch(val: number) {
        this._useDirectQuaternion = false;
        this._pitchRad = val;
        this._updateAbsolutePosition();
    }

    /**
     * Sets the yaw rotation of the entity.
     * @param {number} val - The new yaw angle in radians.
     */
    public setYaw(val: number) {
        this._useDirectQuaternion = false;
        this._yawRad = val;
        this._updateAbsolutePosition();
    }

    /**
     * Sets the roll rotation of the entity.
     * @public
     * @param {number} val - The new roll angle in radians.
     */
    public setRoll(val: number) {
        this._useDirectQuaternion = false;
        this._rollRad = val;
        this._updateAbsolutePosition();
    }

    /**
     * Sets pitch, yaw and roll at once.
     * @public
     * @param {number} pitch - The new pitch angle in radians.
     * @param {number} yaw - The new yaw angle in radians.
     * @param {number} roll - The new roll angle in radians.
     */
    public setPitchYawRoll(pitch: number, yaw: number, roll: number) {
        this._useDirectQuaternion = false;
        this._pitchRad = pitch;
        this._yawRad = yaw;
        this._rollRad = roll;
        this._updateAbsolutePosition();
    }

    /**
     * Gets the pitch angle of the entity.
     * @public
     * @returns {number} The pitch angle in radians.
     */
    public getPitch(): number {
        return this._pitchRad;
    }

    /**
     * Gets the yaw angle of the entity.
     * @public
     * @returns {number} The yaw angle in radians.
     */
    public getYaw(): number {
        return this._yawRad;
    }

    /**
     * Gets the roll angle of the entity.
     * @public
     * @returns {number} The roll angle in radians.
     */
    public getRoll(): number {
        return this._rollRad;
    }

    /**
     * Sets the absolute pitch of the entity.
     * @public
     * @param {number} val - The absolute pitch angle in radians.
     */
    public setAbsolutePitch(val: number) {
        if (this.parent && this._relativePosition) {
            this._absoluteQRot.setPitchYawRoll(val, this.getAbsoluteYaw(), this.getAbsoluteRoll(), this._qFrame);
            this._updatePitchYawRoll();
        } else {
            this.setPitch(val);
        }
    }

    /**
     * Sets the absolute yaw of the entity.
     * @public
     * @param {number} val - The absolute yaw angle in radians.
     */
    public setAbsoluteYaw(val: number) {
        if (this.parent && this._relativePosition) {
            this._absoluteQRot.setPitchYawRoll(this.getAbsolutePitch(), val, this.getAbsoluteRoll(), this._qFrame);
            this._updatePitchYawRoll();
        } else {
            this.setYaw(val);
        }
    }

    /**
     * Sets the absolute roll of the entity.
     * @public
     * @param {number} val - The absolute roll angle in radians.
     */
    public setAbsoluteRoll(val: number) {
        if (this.parent && this._relativePosition) {
            this._absoluteQRot.setPitchYawRoll(this.getAbsolutePitch(), this.getAbsoluteYaw(), val, this._qFrame);
            this._updatePitchYawRoll();
        } else {
            this.setRoll(val);
        }
    }

    /**
     * Gets the absolute pitch angle of the entity.
     * @public
     * @returns {number} The absolute pitch angle in radians.
     */
    public getAbsolutePitch(): number {
        if (this.parent && this._relativePosition) {
            return this._qFrame.conjugate().inverse().mul(this._absoluteQRot).getPitch();
        }

        return this._pitchRad;
    }

    /**
     * Gets the absolute yaw angle of the entity.
     * @public
     * @returns {number} The absolute yaw angle in radians.
     */
    public getAbsoluteYaw(): number {
        if (this.parent && this._relativePosition) {
            return this._qFrame.conjugate().inverse().mul(this._absoluteQRot).getYaw();
        }
        return this._yawRad;
    }

    /**
     * Gets the absolute roll angle of the entity.
     * @public
     * @returns {number} The absolute roll angle in radians.
     */
    public getAbsoluteRoll(): number {
        if (this.parent && this._relativePosition) {
            return this._qFrame.conjugate().inverse().mul(this._absoluteQRot).getRoll();
        }
        return this._rollRad;
    }

    protected _getScaleByDistance(): number {
        let ec = this._entityCollection;

        if (!ec) {
            return 1;
        }

        let distMetric = 1;

        if (ec.scene && ec.scene.renderer) {
            let cam = ec.scene.renderer.activeCamera;
            distMetric = cam.isOrthographic ? cam.focusDistance : cam.eye.distance(this._rootCartesian);
        }

        return utils.getScaleByDistance(ec.scaleByDistance, distMetric);
    }

    /**
     * Sets the absolute cartesian position of the entity.
     * @public
     * @param {number} x - X coordinate.
     * @param {number} y - Y coordinate.
     * @param {number} z - Z coordinate.
     */
    public setAbsoluteCartesian(x: number, y: number, z: number) {
        this.setAbsoluteCartesian3v(new Vec3(x, y, z));
    }

    /**
     * Sets absolute cartesian position using a vector.
     * @public
     * @param {Vec3} absolutCartesian - Absolute cartesian position.
     */
    public setAbsoluteCartesian3v(absolutCartesian: Vec3) {
        let pos = absolutCartesian;

        if (this.parent && this._relativePosition) {
            let scd = this._getScaleByDistance() || 1;
            pos = absolutCartesian
                .sub(this.parent.getAbsoluteCartesian())
                .scale(1 / scd)
                .divA(this.parent._absoluteScale);
            pos = this.parent._absoluteQRot.conjugate().mulVec3(pos);
        }

        this.setCartesian3v(pos);
    }

    /**
     * Returns absolute cartesian position.
     * @public
     * @returns {Vec3} Absolute cartesian position.
     */
    public getAbsoluteCartesian(): Vec3 {
        if (this.parent && this._relativePosition) {
            let scd = this._getScaleByDistance();
            if (scd !== 1) {
                return this._rootCartesian.add(this._absoluteLocalPosition.scaleTo(scd));
            }
        }
        return this._absoluteCartesian.clone();
    }

    /**
     * Sets local cartesian position.
     * @public
     * @param {number} x - X coordinate in 3D space.
     * @param {number} y - Y coordinate in 3D space.
     * @param {number} z - Z coordinate in 3D space.
     */
    public setCartesian(x: number, y: number, z: number) {
        this._cartesian.set(x, y, z);

        this._propagateGlobalPosition(x, y, z);

        this._updateAbsolutePosition();

        //ec && ec.events.dispatch(ec.events.entitymove, this);
    }

    protected _propagateGlobalPosition(x: number, y: number, z: number) {
        for (let i = 0; i < this.childEntities.length; i++) {
            let chi = this.childEntities[i];
            if (chi.forceGlobalPosition) {
                chi._cartesian.set(x, y, z);
                chi._propagateGlobalPosition(x, y, z);
            }
        }
    }

    protected _updatePitchYawRoll() {
        if (this.parent) {
            this._qRot = this.parent._absoluteQRot.conjugate().mul(this._absoluteQRot);

            this._pitchRad = this._qRot.getPitch();
            this._yawRad = this._qRot.getYaw();
            this._rollRad = this._qRot.getRoll();

            this._applyTransformToFeatures();

            for (let i = 0; i < this.childEntities.length; i++) {
                this.childEntities[i]._updateAbsolutePosition();
            }

            this._updateAbsoluteBounds();
            this.updateParentBounds();
        }
    }

    public _updateAbsolutePosition() {
        this._updateTransform();
        this.updateParentBounds();
    }

    /**
     * Places the entity and its children in the scene.
     * @protected
     * @returns {boolean} - True when the box of the entity has changed.
     */
    protected _updateTransform(): boolean {
        let parent = this.parent;

        const scale = this._absoluteScale,
            prevX = scale.x,
            prevY = scale.y,
            prevZ = scale.z,
            rot = this._absoluteQRot,
            prevRotX = rot.x,
            prevRotY = rot.y,
            prevRotZ = rot.z,
            prevRotW = rot.w;

        if (parent && this._relativePosition) {
            this._scale.mulRes(parent._absoluteScale, this._absoluteScale);

            this._qFrame.copy(parent._qFrame);
            this._rootCartesian.copy(parent._rootCartesian);

            if (this._useDirectQuaternion) {
                this._qRot.copy(this._directQRot);
            } else if (this.forceGlobalRotation) {
                this._qRot.setPitchYawRoll(parent._pitchRad, parent._yawRad, parent._rollRad);
            } else {
                this._qRot.setPitchYawRoll(this._pitchRad, this._yawRad, this._rollRad);
            }
            parent._absoluteQRot.mulRes(this._qRot, this._absoluteQRot);

            this._cartesian.addRes(this._localPosition, __tempVec3__);
            parent._absoluteQRot.mulVec3Res(__tempVec3__, __tempVec3__).mulA(parent._absoluteScale);
            parent._absoluteLocalPosition.addRes(__tempVec3__, this._absoluteLocalPosition);
        } else {
            this._qFrame = Quat.IDENTITY;
            if (this._entityCollection && this._entityCollection.scene) {
                this._qFrame = this._entityCollection.scene.getFrameRotation(this._cartesian);
            }

            if (this._useDirectQuaternion) {
                Entity.computeAbsoluteRotation(this._directQRot, this._qFrame, this._qRot);
            } else if (parent && this.forceGlobalRotation) {
                this._qRot.setPitchYawRoll(parent._pitchRad, parent._yawRad, parent._rollRad, this._qFrame);
            } else {
                this._qRot.setPitchYawRoll(this._pitchRad, this._yawRad, this._rollRad, this._qFrame);
            }

            this._absoluteScale.copy(this._scale);
            this._absoluteQRot.copy(this._qRot);
            this._rootCartesian.copy(this._cartesian);
            this._absoluteLocalPosition.copy(this._localPosition);
        }

        this._applyTransformToFeatures();

        const isScaled = scale.x !== prevX || scale.y !== prevY || scale.z !== prevZ,
            isTurned = rot.x !== prevRotX || rot.y !== prevRotY || rot.z !== prevRotZ || rot.w !== prevRotW,
            // The scale works along the scene axes, so an uneven one moves the parts of a turned entity
            isUneven = isTurned && (scale.x !== scale.y || scale.y !== scale.z);

        let isResized = isScaled;

        for (let i = 0, len = this.childEntities.length; i < len; i++) {
            const child = this.childEntities[i],
                isChanged = child._updateTransform() || isScaled || isUneven || child.forceGlobalRotation;

            if (isChanged && child._relativePosition) {
                child._parentBounds = child._getParentBounds();
                isResized = true;
            }
        }

        if (isResized) {
            this._updateLocalBounds();
        }

        this._updateAbsoluteBounds();

        this._updateLonLat();

        return isResized;
    }

    /**
     * Finds the box of the entity by its geo object and the ready boxes of its parts.
     * @protected
     */
    protected _updateLocalBounds() {
        const bounds: NumberArray6 = this.geoObject ? this.geoObject.getBounds(this._absoluteScale) : [...EMPTY_BOUNDS];

        for (let i = 0; i < this.childEntities.length; i++) {
            extendBounds(bounds, this.childEntities[i]._parentBounds);
        }

        this._localBounds = bounds[0] <= bounds[3] ? bounds : EMPTY_BOUNDS;
    }

    /**
     * Returns the box of the entity along the axes of its parent, the empty one when the entity is not a part of it.
     * @protected
     * @returns {NumberArray6} -
     */
    protected _getParentBounds(): NumberArray6 {
        const parent = this.parent;

        if (!parent || !this._relativePosition || this._localBounds === EMPTY_BOUNDS) {
            return EMPTY_BOUNDS;
        }

        const q = parent._absoluteQRot,
            offset = __tempVec3__.copy(this._absoluteLocalPosition).subA(parent._absoluteLocalPosition);

        __tempQuat__.set(-q.x, -q.y, -q.z, q.w).mulVec3Res(offset, offset);

        return transformBounds(this._localBounds, this._qRot, offset);
    }

    /**
     * Passes a change of the box to the parents. A part that moves inside of the box does not touch the other parts.
     * @public
     * @param {Entity | null} [parent] - Parent that holds the box, for a removed entity it is the previous one.
     */
    public updateParentBounds(parent: Entity | null = this.parent) {
        if (!parent) {
            return;
        }

        const prev = this._parentBounds,
            next = this._getParentBounds();

        if (isEqualBounds(prev, next)) {
            return;
        }

        this._parentBounds = next;

        if (parent._localBounds === EMPTY_BOUNDS || isSideLeft(parent._localBounds, prev, next)) {
            parent._updateLocalBounds();
        } else {
            extendBounds(parent._localBounds, next);
        }

        parent._updateAbsoluteBounds();
        parent.updateParentBounds();
    }

    /**
     * Updates the bounds of the entity and its parents when its geo object has changed.
     * @public
     */
    public updateBounds() {
        this._updateLocalBounds();
        this._updateAbsoluteBounds();
        this.updateParentBounds();
    }

    /**
     * Moves the sphere and the box that are in use to the place of the entity.
     * @protected
     */
    protected _updateAbsoluteBounds() {
        const bounds = this._localBounds === EMPTY_BOUNDS ? POINT_BOUNDS : this._localBounds;

        if (this._bsphere) {
            this._bsphere.setFromBounds(bounds);
            this._absoluteQRot.mulVec3Res(this._bsphere.center, this._bsphere.center).addA(this._absoluteCartesian);
        }

        if (this._bbox) {
            const vertices = this._bbox.vertices;
            this._bbox.setFromBoundsArr(bounds);
            for (let i = 0; i < vertices.length; i++) {
                this._absoluteQRot.mulVec3Res(vertices[i], vertices[i]).addA(this._absoluteCartesian);
            }
        }
    }

    protected _applyTransformToFeatures() {
        if (this.geoObject) {
            this.geoObject.setScale3v(this._absoluteScale);
            this.geoObject.setRotation(this._absoluteQRot);
            this.geoObject.setPosition3v(this._rootCartesian);
            this.geoObject.setLocalPosition3v(this._absoluteLocalPosition);
        }

        this._rootCartesian.addRes(this._absoluteLocalPosition, this._absoluteCartesian);

        this.billboard && this.billboard.setPosition3v(this._absoluteCartesian);
        this.label && this.label.setPosition3v(this._absoluteCartesian);
    }

    /**
     * Sets local cartesian position without dispatching events.
     * @public
     * @param {Vec3} cartesian - Cartesian position in 3D space.
     * @param {boolean} skipLonLat - Skip geodetic conversion.
     */
    public _setCartesian3vSilent(cartesian: Vec3, skipLonLat: boolean = false) {
        this._cartesian.copy(cartesian);

        for (let i = 0; i < this.childEntities.length; i++) {
            let chi = this.childEntities[i];
            if (chi._relativePosition) {
                continue;
            }
            chi._cartesian.copy(cartesian);
            chi._propagateGlobalPosition(cartesian.x, cartesian.y, cartesian.z);
        }

        this._updateAbsolutePosition();

        if (!skipLonLat) {
            this._updateLonLat();
        }
    }

    protected _updateLonLat() {
        let ec = this._entityCollection;

        if (ec && ec.scene && (ec.scene as Planet).ellipsoid) {
            this._lonLat = (ec.scene as Planet).ellipsoid.cartesianToLonLat(this._absoluteCartesian);

            if (Math.abs(this._lonLat.lat) < mercator.MAX_LAT) {
                this._lonLatMerc = this._lonLat.forwardMercator();
            } else {
                this._lonLatMerc.lon = this._lonLatMerc.lat = 0;
            }
        }
    }

    /**
     * Returns geodetic coordinates.
     * @public
     * @returns {LonLat} Entity geodetic coordinates.
     */
    public getLonLat(): LonLat {
        return this._lonLat.clone();
    }

    /**
     * Sets geodetic coordinates.
     * @public
     * @param {LonLat} lonlat - Geodetic coordinates.
     */
    public setLonLat(lonlat: LonLat) {
        let l = this._lonLat;

        l.lon = lonlat.lon;
        l.lat = lonlat.lat;
        l.height = lonlat.height;

        let ec = this._entityCollection;
        if (ec && ec.scene && (ec.scene as Planet).ellipsoid) {
            if (Math.abs(l.lat) < mercator.MAX_LAT) {
                this._lonLatMerc = l.forwardMercator();
            } else {
                //this._lonLatMerc = null;
            }

            let temp = new Vec3();
            (ec.scene as Planet).ellipsoid.lonLatToCartesianRes(l, temp);

            this.setAbsoluteCartesian3v(temp);
        }
    }

    /**
     * Sets geodetic coordinates.
     * @public
     * @param {number} lon - Longitude.
     * @param {number} lat - Latitude.
     * @param {number} [height] - Height.
     */
    public setLonLat2(lon: number, lat: number, height?: number) {
        let l = this._lonLat;

        l.lon = lon;
        l.lat = lat;
        l.height = height != undefined ? height : l.height;

        let ec = this._entityCollection;
        if (ec && ec.scene && (ec.scene as Planet).ellipsoid) {
            if (Math.abs(l.lat) < mercator.MAX_LAT) {
                this._lonLatMerc = l.forwardMercator();
            } else {
                this._lonLatMerc.lon = this._lonLatMerc.lat = this._lonLatMerc.height = 0;
            }

            let temp = new Vec3();
            (ec.scene as Planet).ellipsoid.lonLatToCartesianRes(l, temp);

            this.setAbsoluteCartesian3v(temp);
        }
    }

    /**
     * Sets entity altitude over the planet.
     * @public
     * @param {number} altitude - Altitude.
     */
    public setAltitude(altitude: number) {
        this._altitude = altitude;
    }

    /**
     * Returns entity altitude over the planet.
     * @public
     * @returns {number} Altitude.
     */
    public getAltitude(): number {
        return this._altitude;
    }

    /**
     * Returns cartesian position.
     * @public
     * @returns {Vec3} Cartesian position.
     */
    public getCartesian(): Vec3 {
        return this._cartesian.clone();
    }

    /**
     * Sets entity billboard.
     * @public
     * @param {Billboard} billboard - Billboard object.
     * @returns {Billboard} Assigned billboard object.
     */
    public setBillboard(billboard: Billboard): Billboard {
        if (this.billboard) {
            this.billboard.remove();
        }
        this.billboard = billboard;
        this.billboard._entity = this;
        this.billboard.setPosition3v(this._cartesian);
        this.billboard.setVisibility(this._visibility);
        this._opacity != null && this.billboard.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.billboardHandler.add(billboard);
        return billboard;
    }

    /**
     * Sets entity label.
     * @public
     * @param {Label} label - Text label.
     * @returns {Label} Assigned label object.
     */
    public setLabel(label: Label): Label {
        if (this.label) {
            this.label.remove();
        }
        this.label = label;
        this.label._entity = this;
        this.label.setPosition3v(this._cartesian);
        this.label.setVisibility(this._visibility);
        this._opacity != null && this.label.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.labelHandler.add(label);
        return label;
    }

    /**
     * Sets entity ray.
     * @public
     * @param {Ray} ray - Ray object.
     * @returns {Ray} Assigned ray object.
     */
    public setRay(ray: Ray): Ray {
        if (this.ray) {
            this.ray.remove();
        }
        this.ray = ray;
        this.ray._entity = this;
        this.ray.setVisibility(this._visibility);
        this._opacity != null && this.ray.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.rayHandler.add(ray);
        return ray;
    }

    /**
     * Sets entity polyline.
     * @public
     * @param {Polyline} polyline - Polyline object.
     * @returns {Polyline} Assigned polyline object.
     */
    public setPolyline(polyline: Polyline): Polyline {
        if (this.polyline) {
            this.polyline.remove();
        }
        this.polyline = polyline;
        this.polyline._entity = this;
        this.polyline.setVisibility(this._visibility);
        this._opacity != null && this.polyline.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.polylineHandler.add(polyline);
        return polyline;
    }

    /**
     * Sets entity pointCloud.
     * @public
     * @param {PointCloud} pointCloud - PointCloud object.
     * @returns {PointCloud} Assigned point cloud object.
     */
    public setPointCloud(pointCloud: PointCloud): PointCloud {
        if (this.pointCloud) {
            this.pointCloud.remove();
        }
        this.pointCloud = pointCloud;
        this.pointCloud._entity = this;
        this.pointCloud.setVisibility(this._visibility);
        this._opacity != null && this.pointCloud.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.pointCloudHandler.add(pointCloud);
        return pointCloud;
    }

    /**
     * Sets entity geometry.
     * @public
     * @param {Geometry} geometry - Geometry object.
     * @returns {Geometry} Assigned geometry object.
     */
    public setGeometry(geometry: Geometry): Geometry {
        if (this.geometry) {
            this.geometry.remove();
        }
        this.geometry = geometry;
        this.geometry._entity = this;
        this.geometry.setVisibility(this._visibility);
        this._opacity != null &&
            this.geometry.setFillOpacity(this._opacity).setLineOpacity(this._opacity).setStrokeOpacity(this._opacity);
        let layer = this._layer;
        if (this._layer) {
            this._layer.removeEntity(this);
        }
        layer && layer.add(this);
        return geometry;
    }

    /**
     * Sets entity geoObject.
     * @public
     * @param {GeoObject} geoObject - GeoObject.
     * @returns {GeoObject} Assigned geo object.
     */
    public setGeoObject(geoObject: GeoObject): GeoObject {
        if (this.geoObject) {
            this.geoObject.remove();
        }
        this.geoObject = geoObject;
        this.geoObject._entity = this;
        this.geoObject.setPosition3v(this._cartesian);
        this.geoObject.setVisibility(this._visibility);
        this._opacity != null && this.geoObject.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.geoObjectHandler.add(geoObject);
        this.updateBounds();
        return geoObject;
    }

    /**
     * Sets entity strip.
     * @public
     * @param {Strip} strip - Strip object.
     * @returns {Strip} Assigned strip object.
     */
    public setStrip(strip: Strip): Strip {
        if (this.strip) {
            this.strip.remove();
        }
        this.strip = strip;
        this.strip._entity = this;
        this.strip.setVisibility(this._visibility);
        this._opacity != null && this.strip.setOpacity(this._opacity);
        this._entityCollection && this._entityCollection.stripHandler.add(strip);
        return strip;
    }

    /**
     * Returns the assigned vector layer.
     * @public
     * @returns {Vector | null}
     */
    public get layer(): Vector | null {
        return this._layer;
    }

    public get rendererEvents(): VectorEventsType | EntityCollectionEvents | null {
        if (this._layer) {
            return this._layer.events;
        } else if (this._entityCollection) {
            return this._entityCollection.events;
        }
        return null;
    }

    /**
     * Appends child entities.
     * @public
     * @param {Entity[]} entities - Child entities.
     * @param {boolean} [forceRelativePosition] - If defined, sets `relativePosition` for each child.
     */
    public appendChildren(entities: Entity[], forceRelativePosition?: boolean) {
        for (let i = 0; i < entities.length; i++) {
            if (forceRelativePosition !== undefined) {
                entities[i].relativePosition = forceRelativePosition;
            }
            this.appendChild(entities[i]);
        }
    }

    /**
     * Appends a child entity.
     * @public
     * @param {Entity} entity - Child entity.
     */
    public appendChild(entity: Entity) {
        entity._entityCollection = this._entityCollection;

        if (!entity._independentPicking) {
            entity._pickingColor = this._pickingColor;
        }

        entity.parent = this;
        this.childEntities.push(entity);

        if (this._entityCollection) {
            this._entityCollection.appendChildEntity(entity);
        } else {
            entity._updateAbsolutePosition();
        }
    }

    /**
     * Applies entity picking color to all supported features.
     * @public
     */
    public setPickingColor() {
        let c = this._pickingColor;

        this.billboard && this.billboard.setPickingColor3v(c);

        this.label && this.label.setPickingColor3v(c);

        this.polyline && this.polyline.setPickingColor3v(c);

        this.ray && this.ray.setPickingColor3v(c);

        this.strip && this.strip.setPickingColor3v(c);

        this.geoObject && this.geoObject.setPickingColor3v(c);

        for (let i = 0; i < this.childEntities.length; i++) {
            this.childEntities[i].setPickingColor();
        }
    }

    /**
     * Returns geodetic extent.
     * @public
     * @returns {Extent} Geodetic extent.
     */
    public getExtent(): Extent {
        let res;
        let c = this._lonLat;

        if (this.billboard || this.label) {
            res = new Extent(new LonLat(c.lon, c.lat), new LonLat(c.lon, c.lat));
        } else {
            res = new Extent(new LonLat(180.0, 90.0), new LonLat(-180.0, -90.0));
        }

        let sw = res.southWest,
            ne = res.northEast;

        if (this.polyline) {
            let e = this.polyline.getExtent();
            if (e.southWest.lon < sw.lon) sw.lon = e.southWest.lon;
            if (e.southWest.lat < sw.lat) sw.lat = e.southWest.lat;
            if (e.northEast.lon > ne.lon) ne.lon = e.northEast.lon;
            if (e.northEast.lat > ne.lat) ne.lat = e.northEast.lat;
        }

        if (this.geometry) {
            let e = this.geometry.getExtent();
            if (e.southWest.lon < sw.lon) sw.lon = e.southWest.lon;
            if (e.southWest.lat < sw.lat) sw.lat = e.southWest.lat;
            if (e.northEast.lon > ne.lon) ne.lon = e.northEast.lon;
            if (e.northEast.lat > ne.lat) ne.lat = e.northEast.lat;
        }

        for (let i = 0; i < this.childEntities.length; i++) {
            let e = this.childEntities[i].getExtent();
            if (e.southWest.lon < sw.lon) sw.lon = e.southWest.lon;
            if (e.southWest.lat < sw.lat) sw.lat = e.southWest.lat;
            if (e.northEast.lon > ne.lon) ne.lon = e.northEast.lon;
            if (e.northEast.lat > ne.lat) ne.lat = e.northEast.lat;
        }

        return res;
    }
}

export { Entity };
