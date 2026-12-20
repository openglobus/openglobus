#version 300 es
precision highp float;

#include "../common/qrot.glsl"
#include "../common/getDepthNearScale.glsl"

in vec3 aVertexPosition;
in vec3 aRTCPositionHigh;
in vec3 aRTCPositionLow;
in vec3 aScale;
in vec3 aTranslate;
in float aDispose;
in vec4 qRot;
in vec3 aLocalPosition;

uniform vec3 rtcEyePositionHigh;
uniform vec3 rtcEyePositionLow;
uniform vec4 uScaleByDistance;
uniform float uFocusDistance;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform float casterDepthShare;

flat out float depthNearScale;
out float casterDepthOffset;

void main(void) {

    if (aDispose == 0.0) {
        return;
    }

    mat4 viewMatrixRTE = viewMatrix;
    viewMatrixRTE[3] = vec4(0.0, 0.0, 0.0, 1.0);

    vec3 highDiff = aRTCPositionHigh - rtcEyePositionHigh;
    vec3 lowDiff = aRTCPositionLow - rtcEyePositionLow;

    highDiff = highDiff * step(1.0, length(highDiff));

    vec4 positionInViewSpace = viewMatrixRTE * vec4(highDiff + lowDiff, 1.0);

    float lookLength = length(positionInViewSpace.xyz);

    float distMetric = uFocusDistance > 0.0 ? uFocusDistance : lookLength;
    float scd = clamp(distMetric, uScaleByDistance[0], uScaleByDistance[1]) / uScaleByDistance[0];
    scd *= uScaleByDistance[2] > uScaleByDistance[1]
    ? 1.0 - smoothstep(uScaleByDistance[1], uScaleByDistance[2], distMetric)
    : 1.0;
    scd *= uScaleByDistance[3];

    vec3 vert = qRotate(qRot, scd * (aVertexPosition * aScale + aTranslate)) + scd * aLocalPosition;

    vec4 viewPos = viewMatrixRTE * vec4(highDiff + lowDiff + vert, 1.0);
    gl_Position = projectionMatrix * viewPos;

    depthNearScale = getDepthNearScale(projectionMatrix);
    gl_Position.z += projectionMatrix[3][2] * (depthNearScale - 1.0);

    // Depth clamp without EXT_depth_clamp:
    // casters in front of near are not clipped, but get its depth.
    // The depth is squeezed here and restored in the fragment shader.
    float depth = gl_Position.z;
    gl_Position.z = mix(depth, gl_Position.w, casterDepthShare);
    casterDepthOffset = 0.5 * (depth - gl_Position.z);
}
