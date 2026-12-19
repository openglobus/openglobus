#version 300 es

precision highp float;

uniform float frustumPickingColor;

flat in float depthNearScale;

layout (location = 0) out vec4 frustumColor;
layout (location = 1) out vec4 depthColor;

void main(void) {
    frustumColor = vec4(frustumPickingColor, frustumPickingColor, frustumPickingColor, 1.0);

    float depth = gl_FragCoord.z / depthNearScale;
    depthColor = vec4(depth, depth, depth, 1.0);
}
