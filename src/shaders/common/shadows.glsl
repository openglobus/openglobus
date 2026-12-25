const int MAX_SHADOW_MAPS = 7;

// u_shadowMapParams layout:
// x = depthBiasWorld   // occlusion bias in meters, from DepthCamera.depthBiasWorld
// y = normalBiasWorld  // bias along receiver normal in meters, from DepthCamera.normalBias
// z = unused
// w = isOrthographic   // 0.0 = perspective, 1.0 = orthographic

// u_shadowMapDepthRange layout:
// x = near, y = far    // light clip planes in meters, turn stored depth back into meters
// z = texelScale       // world size of one shadow texel along the longer side of the map: absolute
//                      // for an orthographic light, per meter of distance for a perspective one

uniform mat4 u_shadowMapViewProjRTE[MAX_SHADOW_MAPS];
uniform vec4 u_shadowMapParams[MAX_SHADOW_MAPS];
uniform vec3 u_shadowMapDepthRange[MAX_SHADOW_MAPS];
uniform vec3 u_shadowMapEyeRel[MAX_SHADOW_MAPS];
uniform int u_shadowMapLayer[MAX_SHADOW_MAPS];
uniform int u_shadowMapCount;
uniform vec3 u_shadowMapCameraEye;

uniform highp sampler2DArray u_shadowMapDepthArray;

#include "./shadowDefines.glsl"
#include "./depthCamera.glsl"
#include "./shadows/shadowMapReceiver.glsl"
#include "./shadows/shadowMapHard.glsl"
#include "./shadows/shadowMapPCF.glsl"
#include "./shadows/shadowMapPCFDisk.glsl"

float getShadowMapTexelWorld(int index, vec3 rtcPos) {
    float texelScale = u_shadowMapDepthRange[index].z;
    float lightDistance = length(u_shadowMapEyeRel[index] - rtcPos);

    return mix(lightDistance * texelScale, texelScale, isDepthCameraOrthographic(u_shadowMapParams[index]));
}

// Border over which a map hands over to the next one.
#ifndef SHADOW_MAP_EDGE_FADE_TEXELS
#define SHADOW_MAP_EDGE_FADE_TEXELS 4.0
#endif

float getShadowMapEdgeFade(vec2 uv) {
    vec2 texSize = vec2(textureSize(u_shadowMapDepthArray, 0).xy);
    vec2 toEdgeInTexels = min(uv, vec2(1.0) - uv) * texSize;

    return smoothstep(0.0, SHADOW_MAP_EDGE_FADE_TEXELS, min(toEdgeInTexels.x, toEdgeInTexels.y));
}

vec3 getShadowMapLightDirection(int index, vec3 rtcPos) {
    vec3 perspectiveDirection = normalize(u_shadowMapEyeRel[index] - rtcPos);

    vec3 orthographicForward = normalize(vec3(
        u_shadowMapViewProjRTE[index][0].z,
        u_shadowMapViewProjRTE[index][1].z,
        u_shadowMapViewProjRTE[index][2].z
    ));

    vec3 orthographicDirection = -orthographicForward;
    return normalize(mix(perspectiveDirection, orthographicDirection, bvec3(isDepthCameraOrthographic(u_shadowMapParams[index]))));
}

// Texel size the surface crosses along its slope: an orthographic map may be much finer one way than the other.
float getShadowMapSlopeTexelWorld(int index, vec3 N, float texelWorld) {
    mat4 m = u_shadowMapViewProjRTE[index];

    vec3 u = vec3(m[0].x, m[1].x, m[2].x);
    vec3 v = vec3(m[0].y, m[1].y, m[2].y);

    vec2 texSize = vec2(textureSize(u_shadowMapDepthArray, 0).xy);

    float slopeTexel = 2.0 * (abs(dot(N, u)) / (dot(u, u) * texSize.x) + abs(dot(N, v)) / (dot(v, v) * texSize.y));

    return mix(texelWorld, min(slopeTexel, texelWorld), isDepthCameraOrthographic(u_shadowMapParams[index]));
}

float getShadowMapSlopeBias(float ndotl, float texelWorld) {
    float slopeTexels = min(
        (1.0 - ndotl) / max(ndotl, 0.05) * SHADOW_MAP_SLOPE_DEPTH_BIAS,
        SHADOW_MAP_MAX_SLOPE_DEPTH_BIAS
    );

    return slopeTexels * texelWorld;
}

#if SHADOW_METHOD == SHADOW_METHOD_PCF_DISK
#define SHADOW_MAP_NORMAL_OFFSET_TEXELS SHADOW_MAP_DISK_RADIUS
#else
#define SHADOW_MAP_NORMAL_OFFSET_TEXELS SHADOW_MAP_NORMAL_TEXEL_BIAS
#endif

//
// 0 on a wall the light only grazes, 1 on slopes below 60 degrees.
//
float getShadowMapGrazingFade(vec3 rtcPos, vec3 faceNormal, vec3 lightDir) {
    float level = smoothstep(0.2, 0.5, dot(faceNormal, normalize(u_shadowMapCameraEye + rtcPos)));
    float fade = smoothstep(0.0, SHADOW_MAP_GRAZING_NDOTL, dot(faceNormal, lightDir));

    return mix(fade, 1.0, level);
}

// Change of (uv, depth) in the map while the point moves by dP.
vec3 getShadowMapStep(int index, vec4 clip, vec3 dP) {
    vec4 d = u_shadowMapViewProjRTE[index] * vec4(dP, 0.0);

    return 0.5 * (d.xyz - d.w * clip.xyz / clip.w) / clip.w;
}

// Visibility and its weight.
vec2 getShadowMapVisibilityData(int index, vec3 rtcPos, vec3 N, vec3 faceNormal, vec3 dPdx, vec3 dPdy) {
    float texelWorld = getShadowMapTexelWorld(index, rtcPos);
    float slopeTexelWorld = getShadowMapSlopeTexelWorld(index, N, texelWorld);
    float normalOffset = u_shadowMapParams[index].y + slopeTexelWorld * SHADOW_MAP_NORMAL_OFFSET_TEXELS;

    vec4 clip = u_shadowMapViewProjRTE[index] * vec4(rtcPos + N * normalOffset - u_shadowMapEyeRel[index], 1.0);
    vec3 ndc = clip.xyz / clip.w;

    if (clip.w <= 1e-6 || any(greaterThan(abs(ndc), vec3(1.0)))) {
        return vec2(0.0);
    }

    vec3 lightDir = getShadowMapLightDirection(index, rtcPos);
    vec3 dx = getShadowMapStep(index, clip, dPdx);
    vec3 dy = getShadowMapStep(index, clip, dPdy);

    ShadowMapReceiver r;

    r.layer = float(u_shadowMapLayer[index]);

    r.uv = ndc.xy * 0.5 + 0.5;

    r.depth = ndc.z * 0.5 + 0.5;
    r.depthToMeters = getDepthCameraMetersPerDepth(u_shadowMapParams[index], u_shadowMapDepthRange[index], r.depth);
    r.depthSlope = getShadowMapDepthSlope(dx, dy);

    r.bias = u_shadowMapParams[index].x + getShadowMapSlopeBias(max(dot(N, lightDir), 0.0), slopeTexelWorld);

    r.transitionWidth = min(texelWorld * SHADOW_MAP_MIN_TRANSITION_TEXELS, SHADOW_MAP_MIN_TRANSITION);

    r.texelSize = 1.0 / vec2(textureSize(u_shadowMapDepthArray, 0).xy);

    #if SHADOW_METHOD == SHADOW_METHOD_HARD
    vec2 visibility = shadowMapHard(r);
    #elif SHADOW_METHOD == SHADOW_METHOD_PCF
    vec2 visibility = shadowMapPCF(r);
    #elif SHADOW_METHOD == SHADOW_METHOD_PCF_DISK
    vec2 visibility = shadowMapPCFDisk(r);
    #endif

    return visibility * vec2(getShadowMapGrazingFade(rtcPos, faceNormal, lightDir), getShadowMapEdgeFade(r.uv));
}

// Maps in order, finest first: each takes only the coverage the ones before it left.
// dPdx and dPdy are the screen derivatives of rtcPos, over one surface.
float getShadowMapsDirectVisibility(vec3 rtcPos, vec3 normal, vec3 dPdx, vec3 dPdy) {
    vec3 N = normalize(normal);

    // Normal of the triangle, without the normal map.
    // The shading normal is kept where the derivatives cross an edge.
    vec3 faceNormal = normalize(cross(dPdx, dPdy));
    faceNormal = faceforward(faceNormal, rtcPos, faceNormal);
    faceNormal = mix(N, faceNormal, bvec3(dot(faceNormal, N) > 0.5));

    float remaining = 1.0;
    float shadow = 0.0;

    for (int i = 0; i < MAX_SHADOW_MAPS; i++) {
        if (i >= u_shadowMapCount || remaining <= 0.001) {
            break;
        }

        vec2 visibilityData = getShadowMapVisibilityData(i, rtcPos, N, faceNormal, dPdx, dPdy);
        float visibility = clamp(visibilityData.x, 0.0, 1.0);
        float weight = clamp(visibilityData.y, 0.0, 1.0) * remaining;

        shadow += (1.0 - visibility) * weight;
        remaining -= weight;
    }

    return clamp(1.0 - shadow * SHADOW_MAP_INTENSITY, 0.0, 1.0);
}
