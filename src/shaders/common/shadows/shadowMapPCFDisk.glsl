#include "../noise.glsl"

mat2 getShadowMapDiskRotation() {
    float angle = interleavedGradientNoise(gl_FragCoord.xy) * 6.283185;
    float s = sin(angle);
    float c = cos(angle);
    return mat2(c, s, -s, c);
}

vec2 getShadowMapDiskPoint(int i) {
    float angle = float(i) * 2.39996323;
    return vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / float(SHADOW_MAP_DISK_SAMPLES));
}

vec2 shadowMapPCFDisk(ShadowMapReceiver r) {
    mat2 rotation = getShadowMapDiskRotation() * SHADOW_MAP_DISK_RADIUS;
    vec2 sum = vec2(0.0);

    for (int i = 0; i < SHADOW_MAP_DISK_SAMPLES; i++) {
        vec3 tap = getShadowMapTap(r, rotation * getShadowMapDiskPoint(i) * r.texelSize);
        sum += vec2(getShadowMapTapVisibility(r, tap), 1.0) * tap.z;
    }

    return vec2(sum.x / max(sum.y, 0.0001), sum.y / float(SHADOW_MAP_DISK_SAMPLES));
}
