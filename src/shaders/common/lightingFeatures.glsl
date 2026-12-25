// Projectors and shadows compiled in only when the program variant has their switch on
// (lightingFeatureDefines in uniforms.ts).

#ifdef USE_PROJECTORS
#include "./projectors.glsl"
#else
vec3 applyProjectorDecal(vec3 surfaceColor, vec4 projectorDecal) {
    return surfaceColor;
}
#endif

#ifdef USE_SHADOW_MAPS
#include "./shadows.glsl"
#endif

void applyLightingFeatureProjectors(vec3 rtcPos, vec3 normal, out vec4 projectorDecal, out vec3 projectorLight) {
    #ifdef USE_PROJECTORS
    applyProjectors(rtcPos, normal, projectorDecal, projectorLight);
    #else
    projectorDecal = vec4(0.0);
    projectorLight = vec3(0.0);
    #endif
}

float getLightingFeatureShadowVisibility(vec3 rtcPos, vec3 normal) {
    #ifdef USE_SHADOW_MAPS
    return getShadowMapsDirectVisibility(rtcPos, normal, dFdx(rtcPos), dFdy(rtcPos));
    #else
    return 1.0;
    #endif
}
