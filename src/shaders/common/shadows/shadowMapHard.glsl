vec2 shadowMapHard(ShadowMapReceiver r) {
    return vec2(step(0.0, getShadowMapTap(r, vec2(0.0)).x), 1.0);
}
