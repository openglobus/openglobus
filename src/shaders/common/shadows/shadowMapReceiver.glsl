// Nothing was rendered along the ray. Exactly far: less drops the casters near the far plane.
#ifndef SHADOW_MAP_EMPTY_DEPTH
#define SHADOW_MAP_EMPTY_DEPTH 1.0
#endif

struct ShadowMapReceiver {
    float layer;
    vec2 uv;
    float depth;
    float depthToMeters;
    vec2 depthSlope;
    float bias;
    float transitionWidth;
    vec2 texelSize;
};

//
// Depth of the receiver plane per unit of uv. dx and dy are the screen derivatives of (uv, depth).
//
vec2 getShadowMapDepthSlope(vec3 dx, vec3 dy) {
    float det = dx.x * dy.y - dx.y * dy.x;
    vec2 slope = vec2(dx.z * dy.y - dy.z * dx.y, dy.z * dx.x - dx.z * dy.x) / det;

    return mix(slope, vec2(0.0), bvec2(abs(det) < 1e-8));
}

//
// x is how far the stored depth lies behind the receiver plane, in meters, y is 1 over a caster, z is 1 inside the map.
//
vec3 getShadowMapTap(ShadowMapReceiver r, vec2 tapOffset) {
    vec2 tapUv = r.uv + tapOffset;
    vec2 safeUv = clamp(tapUv, vec2(0.0), vec2(1.0));
    float mapDepth = textureLod(u_shadowMapDepthArray, vec3(safeUv, r.layer), 0.0).r;

    return vec3(
        (mapDepth - r.depth - dot(r.depthSlope, tapOffset)) * r.depthToMeters + r.bias,
        1.0 - step(SHADOW_MAP_EMPTY_DEPTH, mapDepth),
        float(tapUv == safeUv)
    );
}

float getShadowMapTapVisibility(ShadowMapReceiver r, vec3 tap) {
    return mix(1.0, smoothstep(-2.0 * r.transitionWidth, 0.0, tap.x), tap.y);
}
