//
// Soft edge of a shadow. The idea of weights by the place of the point in its texel is from Ignacio Castano:
// https://www.ludicon.com/castano/blog/articles/shadow-mapping-summary-part-1/
//
vec2 shadowMapPCF(ShadowMapReceiver r) {
    // Place of the point in its texel, so that the edge of a shadow has no steps of texels
    vec2 f = fract(r.uv / r.texelSize) - 0.5;
    vec2 sum = vec2(0.0);

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 offset = vec2(float(x), float(y)) - f;
            vec3 tap = getShadowMapTap(r, offset * r.texelSize);

            // Smoothing
            vec2 t = 1.5 - abs(offset);
            vec2 s = max(t - 1.0, 0.0);
            vec2 w = 0.5 * t * t - 1.5 * s * s;

            sum += vec2(getShadowMapTapVisibility(r, tap), 1.0) * (w.x * w.y * tap.z);
        }
    }

    return vec2(sum.x / max(sum.y, 0.0001), sum.y);
}
