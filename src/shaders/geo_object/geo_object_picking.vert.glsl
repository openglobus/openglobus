precision highp float;

#include "../common/qrot.glsl"
#include "../common/getDepthOffsetScale.glsl"

attribute vec3 aVertexPosition;
attribute vec3 aRTCPositionHigh;
attribute vec3 aRTCPositionLow;
attribute vec3 aPickingColor;
attribute vec3 aScale;
attribute vec3 aTranslate;
attribute float aDispose;
attribute vec4 qRot;

attribute vec3 aLocalPosition;

uniform vec3 rtcEyePositionHigh;
uniform vec3 rtcEyePositionLow;

uniform vec4 uScaleByDistance;
uniform float uFocusDistance;
uniform float depthOffset;
uniform float depthOffsetNear;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec3 pickingScale;

varying vec3 vColor;

void main(void) {

    if (aDispose == 0.0) {
        return;
    }

    vColor = aPickingColor;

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

    vec3 vert = qRotate(qRot, scd * pickingScale * (aVertexPosition * aScale + aTranslate)) + scd * aLocalPosition;

    vec4 viewPos = viewMatrixRTE * vec4(highDiff + lowDiff + vert, 1.0);
    gl_Position = projectionMatrix * viewPos;

    if (depthOffset != 0.0) {
        float depthOffsetScale = getDepthOffsetScale(depthOffset, viewPos.xyz, depthOffsetNear);
        vec4 offsetPos = projectionMatrix * vec4(viewPos.xyz + viewPos.xyz * depthOffsetScale, 1.0);
        gl_Position.z = offsetPos.z * gl_Position.w / offsetPos.w;
    }
}
