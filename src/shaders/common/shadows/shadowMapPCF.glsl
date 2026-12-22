vec2 shadowMapPCF(ShadowMapReceiver r) {
    vec2 sum = vec2(0.0);

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 offset = vec2(float(x), float(y));
            vec3 tap = getShadowMapTap(r, offset * r.texelSize);
            float weight = (2.0 - abs(offset.x)) * (2.0 - abs(offset.y)) * tap.z;
            sum += vec2(getShadowMapTapVisibility(r, tap), 1.0) * weight;
        }
    }

    return vec2(sum.x / max(sum.y, 0.0001), sum.y / 16.0);
}
