import "../css/og.css";

import * as jd from "./astro/jd";
import * as math from "./math";
import * as mercator from "./mercator";
import * as utils from "./utils/shared";
import * as bv from "./bv/index";
import * as control from "./control";
import * as scene from "./scene/index";
import * as terrain from "./terrain/index";
import * as layer from "./layer/index";
import * as ui from "./ui/index";
import * as webgl from "./webgl/index";

export * from "./control/Control";
export * from "./entity/index";
export * from "./layer/index";
export * from "./Globe";
export { proj4 } from "./proj/proj4";
export { EPSG3857 } from "./proj/EPSG3857";
export { EPSG4326 } from "./proj/EPSG4326";
export { BaseWorker } from "./utils/BaseWorker";
export type { Segment } from "./segment/Segment";
export type { Node as QuadTreeNode } from "./quadTree/Node";
export type { FontAtlas } from "./utils/FontAtlas";
export type { FetchCache } from "./utils/Loader";

export type { IControlParams } from "./control/Control";
export type { IMouseState, ITouchState } from "./renderer/RendererEvents";
export type { IDeferredShadingPass } from "./renderer/IDeferredShadingPass";
export type { ITransparencyPass } from "./renderer/ITransparencyPass";
export type {
    ProjectorSource,
    ProjectorSourceKind,
    ProjectorRenderMode,
    IProjectorParams
} from "./renderer/projectors/Projector";
export { Projector } from "./renderer/projectors/Projector";
export type { IShadowMapParams } from "./renderer/shadows/ShadowMap";
export { ShadowMap } from "./renderer/shadows/ShadowMap";
export { CascadeShadowMap } from "./renderer/cascadeShadows/CascadeShadowMap";
export type { IDepthCameraParams } from "./renderer/depthCamera/DepthCamera";
export { DepthCamera } from "./renderer/depthCamera/DepthCamera";
export { DepthCameraHandler } from "./renderer/depthCamera/DepthCameraHandler";
export type { IEntityGizmoParams } from "./control/entityGizmo/EntityGizmo";
export { EntityGizmo } from "./control/entityGizmo/EntityGizmo";
export type {
    EditMode,
    EditModeName,
    GizmoSelectTarget,
    GizmoTools,
    GizmoTransformHandle,
    GizmoTransformKind,
    IEntityGizmoSceneParams,
    IGizmoTransformEvent
} from "./control/entityGizmo/EntityGizmoScene";
export { EntityGizmoScene } from "./control/entityGizmo/EntityGizmoScene";
export { PhongDeferredShading } from "./renderer/PhongDeferredShading";
export { AtmosphereDeferredShading } from "./renderer/AtmosphereDeferredShading";
export { WOITPass } from "./renderer/WOITPass";
export { ProjectorsPass } from "./renderer/projectors/ProjectorsPass";
export { ProjectorManager } from "./renderer/projectors/ProjectorManager";
export { ShadowManager } from "./renderer/shadows/ShadowManager";
export { SHADE_UNLIT, SHADE_PHONG, SHADE_PBR, type ShadeMode, type ShadeModeInput } from "./shadeModeConstants";
export type { CameraFootprintCorners, ICameraFootprintParams } from "./utils/cameraFootprint";
export { CameraFootprint, getCameraFootprint } from "./utils/cameraFootprint";
export type {
    ILightSpaceBounds,
    IOrthoBounds,
    IShadowCameraFitParams,
    IShadowCameraFitStats
} from "./utils/shadowCameraFit";
export { ShadowCameraFit } from "./utils/shadowCameraFit";
export type { IShadowCascadeFitParams } from "./utils/shadowCascadeFit";
export { ShadowCascadeFit } from "./utils/shadowCascadeFit";
export type { ITimeZoneData, ITimeZoneFeature, ITimeZoneProviderParams } from "./utils/tz";
export { TimeZoneProvider, tzOffsetMinutes } from "./utils/tz";
export { setTheme, getTheme } from "./theme";

export * from "./extensions/index";

import { version } from "./version";
export { version };
((globalThis as any).og ??= {}).version = version;

import { setOgUrl } from "./extensions/load";
//@ts-ignore the package builds as ES module
setOgUrl(import.meta.url);

import { Geoid } from "./terrain/Geoid";

import { input } from "./input/input";

import { Ellipsoid, wgs84, moon, mars } from "./ellipsoid/index";

import { Camera, PlanetCamera } from "./camera/index";

import { Line2, Line3, Mat3, Mat4, Plane, Quat, Ray, Vec2, Vec3, Vec4 } from "./math/index";

import { Renderer } from "./renderer/Renderer";
import { Clock } from "./Clock";
import { TimelineModel } from "./control/timeline/TimelineModel";
import { Events, type EventsHandler, createEvents } from "./Events";
import { Extent } from "./Extent";
import { LonLat } from "./LonLat";
import { Scene } from "./scene/Scene";
import { Planet } from "./scene/Planet";
import { Slice } from "./segment/Slice";
import { Popup } from "./Popup";
import { Loader, type IResponse } from "./utils/Loader";
import { NetworkMonitor, type INetworkMonitorParams, type NetworkMonitorEvents } from "./utils/NetworkMonitor";

import {
    CubeQuadTreeStrategy,
    EarthQuadTreeStrategy,
    EquiangularCubeQuadTreeStrategy,
    EquiQuadTreeStrategy,
    QuadTreeStrategy,
    quadTreeStrategyType,
    Wgs84QuadTreeStrategy
} from "./quadTree/index";

import { Object3d } from "./Object3d";

import { Handler, ShaderProgram, Framebuffer, Multisample } from "./webgl/index";

import {
    EmptyTerrain,
    GlobusTerrain,
    RgbTerrain,
    CubeRgbTerrain,
    BilTerrain,
    GlobusRgbTerrain,
    MapterhornTerrain,
    ProceduralTerrain,
    GeoTiffTerrain,
    rgbToHeightByEncoding,
    rgbToHeightRgb,
    rgbToHeightTerrarium,
    resolveRgbToHeightFunc
} from "./terrain/index";

import { MoveAxisEntity } from "./control/entityGizmo/MoveAxisEntity";
import { Gltf } from "./utils/gltf/gltfParser";
import { Easing } from "./utils/easing";
import type { EasingFunction } from "./utils/easing";

export {
    bv,
    jd,
    math,
    mercator,
    utils,
    input,
    control,
    scene,
    quadTreeStrategyType,
    wgs84,
    moon,
    mars,
    terrain,
    layer,
    ui,
    webgl,
    Easing,
    EasingFunction,
    Framebuffer,
    EmptyTerrain,
    GlobusTerrain,
    RgbTerrain,
    CubeRgbTerrain,
    GlobusRgbTerrain,
    MapterhornTerrain,
    ProceduralTerrain,
    GeoTiffTerrain,
    rgbToHeightByEncoding,
    rgbToHeightRgb,
    rgbToHeightTerrarium,
    resolveRgbToHeightFunc,
    BilTerrain,
    Camera,
    Ellipsoid,
    Planet,
    PlanetCamera,
    ShaderProgram,
    Slice,
    Handler,
    Multisample,
    Renderer,
    Clock,
    TimelineModel,
    Events,
    EventsHandler,
    createEvents,
    Extent,
    LonLat,
    Scene,
    Line2,
    Line3,
    Mat3,
    Mat4,
    Plane,
    Quat,
    Ray,
    Vec2,
    Vec3,
    Vec4,
    Geoid,
    Popup,
    QuadTreeStrategy,
    EquiQuadTreeStrategy,
    EarthQuadTreeStrategy,
    Wgs84QuadTreeStrategy,
    CubeQuadTreeStrategy,
    EquiangularCubeQuadTreeStrategy,
    Object3d,
    Gltf,
    MoveAxisEntity,
    Loader,
    NetworkMonitor,
    INetworkMonitorParams,
    NetworkMonitorEvents,
    IResponse
};

export * from "./control";
