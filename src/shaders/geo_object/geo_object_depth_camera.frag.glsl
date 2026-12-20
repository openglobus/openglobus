#version 300 es
precision highp float;

in float casterDepthOffset;

layout (location = 0) out vec4 depthColor;

#include "../common/shadowDefines.glsl"
#include "../common/computeShadowMoments.glsl"

void main() {
    float depth = clamp(gl_FragCoord.z + casterDepthOffset, 0.0, 1.0);

    #if VARIANCE_SHADOW_ENABLED == 1
    vec2 moments = computeShadowMoments(depth);
    depthColor = vec4(moments, 0.0, 1.0);
    #else
    depthColor = vec4(depth, depth, depth, 1.0);
    #endif
}
