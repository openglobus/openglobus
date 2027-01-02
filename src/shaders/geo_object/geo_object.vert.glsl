#version 300 es
precision highp float;

#include "../common/qrot.glsl"
#include "../common/getDepthOffsetScale.glsl"
#include "./geo_object_instance.glsl"

in vec3 aVertexPosition;
in vec3 aVertexNormal;

in float aUseTexture;
in vec2 aTexCoord;

#ifdef USE_BATCH
out vec3 materialProperties;
#else
in vec4 aColor;
#endif

uniform vec4 uScaleByDistance;
uniform float uFocusDistance;
uniform float depthOffset;
uniform float depthOffsetNear;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;

uniform vec3 eyePositionHigh;
uniform vec3 eyePositionLow;

uniform vec3 rtcEyePositionHigh;
uniform vec3 rtcEyePositionLow;

out vec3 cameraPosition;
out vec3 v_vertex;
out vec3 v_rtcPos;
out vec3 v_viewPosition;
out vec4 vColor;
out vec3 vNormal;
out vec2 vTexCoords;

void main(void) {

    readInstance();

    if (aDispose == 0.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    #ifdef USE_BATCH
    vColor = getPartTexel(TEXEL_COLOR);
    materialProperties = getPartTexel(TEXEL_MATERIAL).xyz;
    #else
    vColor = aColor;
    #endif

    vTexCoords = aTexCoord;

    mat4 viewMatrixRTE = viewMatrix;
    viewMatrixRTE[3] = vec4(0.0, 0.0, 0.0, 1.0);

    vec3 highDiff = aRTCPositionHigh - rtcEyePositionHigh;
    vec3 lowDiff = aRTCPositionLow - rtcEyePositionLow;

    cameraPosition = eyePositionHigh + eyePositionLow;
    vec3 rtcWorldOffset = highDiff + lowDiff;

    highDiff = highDiff * step(1.0, length(highDiff));

    vec4 positionInViewSpace = viewMatrixRTE * vec4(highDiff + lowDiff, 1.0);

    float lookLength = length(positionInViewSpace.xyz);

    vNormal = normalize(qRotate(qRot, aVertexNormal));

    float distMetric = uFocusDistance > 0.0 ? uFocusDistance : lookLength;
    float scd = clamp(distMetric, uScaleByDistance[0], uScaleByDistance[1]) / uScaleByDistance[0];
    scd *= uScaleByDistance[2] > uScaleByDistance[1]
        ? 1.0 - smoothstep(uScaleByDistance[1], uScaleByDistance[2], distMetric)
        : 1.0;
    scd *= uScaleByDistance[3];
    vec3 vert = qRotate(qRot, scd * (aVertexPosition * aScale + aTranslate)) + scd * aLocalPosition;

    vec4 viewPos = viewMatrixRTE * vec4(highDiff + lowDiff + vert, 1.0);
    v_viewPosition = viewPos.xyz;
    gl_Position = projectionMatrix * viewPos;

    if (depthOffset != 0.0) {
        float depthOffsetScale = getDepthOffsetScale(depthOffset, viewPos.xyz, depthOffsetNear);
        vec4 offsetPos = projectionMatrix * vec4(viewPos.xyz + viewPos.xyz * depthOffsetScale, 1.0);
        gl_Position.z = offsetPos.z * gl_Position.w / offsetPos.w;
    }

    v_rtcPos = rtcWorldOffset + vert;
    v_vertex = rtcWorldOffset + cameraPosition + vert;
}
