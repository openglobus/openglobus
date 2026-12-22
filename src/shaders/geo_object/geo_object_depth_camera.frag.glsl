#version 300 es
precision highp float;

in float casterDepthOffset;

layout (location = 0) out vec4 depthColor;

void main() {
    float depth = clamp(gl_FragCoord.z + casterDepthOffset, 0.0, 1.0);
    depthColor = vec4(depth, depth, depth, 1.0);
}
