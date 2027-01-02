import { ShaderProgram, variantBit } from "../../webgl/ShaderProgram";
import { stringTemplate2 } from "../../utils/shared";
import {
    lightingFeatureDefines,
    lightingFeatureUniforms,
    projectorShaderParams,
    shadowFeatureDefines,
    shadowFeatureUniforms
} from "../common/uniforms";
import type { AtmosphereParameters } from "../atmos/atmos";
import { DEFAULT_PARAMS } from "../atmos/atmos";
import geo_object_vert from "./geo_object.vert.glsl";
import geo_object_deferred_frag from "./geo_object_deferred.frag.glsl";
import geo_object_forward_frag from "./geo_object_forward.frag.glsl";
import geo_object_woit_frag from "./geo_object_woit.frag.glsl";
import geo_object_woit_atmos_frag from "./geo_object_woit_atmos.frag.glsl";
import geo_object_picking_vert from "./geo_object_picking.vert.glsl";
import geo_object_picking_frag from "./geo_object_picking.frag.glsl";
import geo_object_depth_vert from "./geo_object_depth.vert.glsl";
import geo_object_depth_frag from "./geo_object_depth.frag.glsl";
import geo_object_depth_camera_frag from "./geo_object_depth_camera.frag.glsl";

export const GEO_OBJECT_BATCH = variantBit("USE_BATCH");

/**
 * The parts table is a texture,
 * a line of it holds 64 parts,
 * a part takes 7 texels.
 */
export const PARTS_PER_LINE = 64;
export const PART_SIZE = 7;

/** What the texels of a part hold. */
export const PART_TEXELS = {
    TEXEL_ROTATION: 0,
    TEXEL_SCALE: 1,
    TEXEL_LOCAL_POSITION: 2,
    TEXEL_TRANSLATE: 3,
    TEXEL_COLOR: 4,
    TEXEL_MATERIAL: 5,
    TEXEL_PICKING_COLOR: 6
};

const batchDefines = {
    USE_BATCH: false,
    PARTS_PER_LINE,
    PART_SIZE,
    ...PART_TEXELS
};

const batchUniforms = {
    uPartsTable: "sampler2d",
    uRTCPositionHigh: "vec3",
    uRTCPositionLow: "vec3"
};

const batchAttributes = {
    aPart: "float"
};

export const geo_object_deferred = (): ShaderProgram =>
    new ShaderProgram("geo_object_deferred", {
        defines: batchDefines,
        uniforms: {
            viewMatrix: "mat4",
            normalMatrix: "mat3",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            depthOffset: "float",
            depthOffsetNear: "float",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            uColorTexture: "sampler2d",
            uNormalTexture: "sampler2d",
            uMetallicRoughnessTexture: "sampler2d",
            uAOTexture: "sampler2d",
            uUseColorTexture: "float",
            uUseNormalTexture: "float",
            uUseMetallicRoughnessTexture: "float",
            uUseAOTexture: "float",
            materialProperties: "vec3",
            shadeMode: "float",
            uProjectorMask: "float",
            uFrameTransparencyMask: "float",
            uShadowMask: "float",
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aVertexNormal: "vec3",
            aTexCoord: "vec2",
            aLocalPosition: { type: "vec3", divisor: 1 },
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aColor: { type: "vec4", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_vert,
        fragmentShader: geo_object_deferred_frag
    });

export const geo_object_forward = (): ShaderProgram =>
    new ShaderProgram("geo_object_forward", {
        defines: {
            ...shadowFeatureDefines,
            ...batchDefines
        },
        uniforms: {
            viewMatrix: "mat4",
            normalMatrix: "mat3",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            depthOffset: "float",
            depthOffsetNear: "float",
            eyePositionHigh: "vec3",
            eyePositionLow: "vec3",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            lightPosition: "vec3",
            lightAmbient: "vec3",
            lightDiffuse: "vec3",
            lightSpecular: "vec4",
            materialProperties: "vec3",
            uColorTexture: "sampler2d",
            uNormalTexture: "sampler2d",
            uMetallicRoughnessTexture: "sampler2d",
            uAOTexture: "sampler2d",
            uUseColorTexture: "float",
            uUseNormalTexture: "float",
            uUseMetallicRoughnessTexture: "float",
            uUseAOTexture: "float",
            shadeMode: "float",
            uFrameTransparencyMask: "float",
            uShadowMask: "float",
            frameOpacity: "float",
            ...shadowFeatureUniforms,
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aVertexNormal: "vec3",
            aTexCoord: "vec2",
            aLocalPosition: { type: "vec3", divisor: 1 },
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aColor: { type: "vec4", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_vert,
        fragmentShader: stringTemplate2(geo_object_forward_frag, projectorShaderParams)
    });

export const geo_object_woit = (): ShaderProgram =>
    new ShaderProgram("geo_object_woit", {
        defines: {
            ...lightingFeatureDefines,
            ...batchDefines
        },
        uniforms: {
            viewMatrix: "mat4",
            normalMatrix: "mat3",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            depthOffset: "float",
            depthOffsetNear: "float",
            eyePositionHigh: "vec3",
            eyePositionLow: "vec3",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            lightPosition: "vec3",
            lightAmbient: "vec3",
            lightDiffuse: "vec3",
            lightSpecular: "vec4",
            materialProperties: "vec3",
            uColorTexture: "sampler2d",
            uNormalTexture: "sampler2d",
            uMetallicRoughnessTexture: "sampler2d",
            uAOTexture: "sampler2d",
            uUseColorTexture: "float",
            uUseNormalTexture: "float",
            uUseMetallicRoughnessTexture: "float",
            uUseAOTexture: "float",
            shadeMode: "float",
            uProjectorMask: "float",
            uFrameTransparencyMask: "float",
            frameOpacity: "float",
            uShadowMask: "float",
            useReverseDepth: "float",
            ...lightingFeatureUniforms,
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aVertexNormal: "vec3",
            aTexCoord: "vec2",
            aLocalPosition: { type: "vec3", divisor: 1 },
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aColor: { type: "vec4", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_vert,
        fragmentShader: stringTemplate2(geo_object_woit_frag, projectorShaderParams)
    });

export function geo_object_woit_atmos(atmosParams: AtmosphereParameters = DEFAULT_PARAMS): ShaderProgram {
    return new ShaderProgram("geo_object_woit_atmos", {
        defines: {
            ...lightingFeatureDefines,
            ...batchDefines
        },
        uniforms: {
            viewMatrix: "mat4",
            normalMatrix: "mat3",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            depthOffset: "float",
            depthOffsetNear: "float",
            eyePositionHigh: "vec3",
            eyePositionLow: "vec3",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            lightPosition: "vec3",
            lightAmbient: "vec3",
            lightDiffuse: "vec3",
            lightSpecular: "vec4",
            materialProperties: "vec3",
            uColorTexture: "sampler2d",
            uNormalTexture: "sampler2d",
            uMetallicRoughnessTexture: "sampler2d",
            uAOTexture: "sampler2d",
            uUseColorTexture: "float",
            uUseNormalTexture: "float",
            uUseMetallicRoughnessTexture: "float",
            uUseAOTexture: "float",
            shadeMode: "float",
            uProjectorMask: "float",
            uFrameTransparencyMask: "float",
            frameOpacity: "float",
            uShadowMask: "float",
            useReverseDepth: "float",
            atmosLutTexture: "sampler2d",
            aerialPerspectiveTexture: "sampler3d",
            aerialPerspectiveFrame: "mat3",
            aerialPerspectiveParams: "vec4",
            aerialPerspectiveStartDistance: "float",
            aerialPerspectiveIntensity: "float",
            atmosFadeDist: "vec2",
            atmosMaxMinOpacity: "vec3",
            cameraForward: "vec3",
            isOrthographic: "float",
            ...lightingFeatureUniforms,
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aVertexNormal: "vec3",
            aTexCoord: "vec2",
            aLocalPosition: { type: "vec3", divisor: 1 },
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aColor: { type: "vec4", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_vert,
        fragmentShader: stringTemplate2(geo_object_woit_atmos_frag, {
            ...atmosParams,
            ...projectorShaderParams
        })
    });
}

export const geo_object_picking = (): ShaderProgram =>
    new ShaderProgram("geo_object_picking", {
        defines: batchDefines,
        uniforms: {
            viewMatrix: "mat4",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            depthOffset: "float",
            depthOffsetNear: "float",
            pickingScale: "vec3",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aPickingColor: { type: "vec3", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aLocalPosition: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_picking_vert,
        fragmentShader: geo_object_picking_frag
    });

export const geo_object_depth = (): ShaderProgram =>
    new ShaderProgram("geo_object_depth", {
        defines: batchDefines,
        uniforms: {
            viewMatrix: "mat4",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            frustumPickingColor: "float",
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            aLocalPosition: { type: "vec3", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_depth_vert,
        fragmentShader: geo_object_depth_frag
    });

export const geo_object_depth_camera = (): ShaderProgram =>
    new ShaderProgram("geo_object_depth_camera", {
        defines: batchDefines,
        uniforms: {
            viewMatrix: "mat4",
            projectionMatrix: "mat4",
            uScaleByDistance: "vec4",
            uFocusDistance: "float",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3",
            mainEyeOffset: "vec3",
            casterDepthShare: "float",
            ...batchUniforms
        },
        attributes: {
            aVertexPosition: "vec3",
            aRTCPositionHigh: { type: "vec3", divisor: 1 },
            aRTCPositionLow: { type: "vec3", divisor: 1 },
            aScale: { type: "vec3", divisor: 1 },
            aTranslate: { type: "vec3", divisor: 1 },
            aDispose: { type: "float", divisor: 1 },
            qRot: { type: "vec4", divisor: 1 },
            aLocalPosition: { type: "vec3", divisor: 1 },
            ...batchAttributes
        },
        vertexShader: geo_object_depth_vert,
        fragmentShader: geo_object_depth_camera_frag
    });
