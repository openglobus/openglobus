//
// Change of the view position to the next pixel, over one surface: dFdx and dFdy cross the edges.
// Zero at an edge.
//
vec3 getSurfaceStep(ivec2 fragCoord, ivec2 axis, vec3 viewPos) {
    vec3 next = texelFetch(viewPositionTexture, fragCoord + axis, 0).xyz;
    vec3 prev = texelFetch(viewPositionTexture, fragCoord - axis, 0).xyz;
    bool isEdge = distance(next + prev, 2.0 * viewPos) > 0.2 * distance(next, prev);

    return isEdge ? vec3(0.0) : 0.5 * (next - prev);
}

float getDeferredShadowVisibility(ivec2 fragCoord, vec3 viewPos, vec3 rtcPos, vec3 normal) {
    #ifdef USE_SHADOW_MAPS
    vec3 dPdx = normalMatrix * getSurfaceStep(fragCoord, ivec2(1, 0), viewPos);
    vec3 dPdy = normalMatrix * getSurfaceStep(fragCoord, ivec2(0, 1), viewPos);

    // At an edge the tangent plane stands for the surface
    if (dPdx == vec3(0.0) || dPdy == vec3(0.0)) {
        dPdx = viewPos.z * cross(normal, abs(normal.x) < 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0));
        dPdy = cross(normal, dPdx);
    }

    return getShadowMapsDirectVisibility(rtcPos, normal, dPdx, dPdy);
    #else
    return 1.0;
    #endif
}
