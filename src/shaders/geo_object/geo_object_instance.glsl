#ifdef USE_BATCH

in float aPart;

// Rows of the parts, see InstanceData.ts
uniform highp sampler2D uPartsTable;

uniform vec3 uRTCPositionHigh;
uniform vec3 uRTCPositionLow;

vec3 aRTCPositionHigh;
vec3 aRTCPositionLow;
vec3 aScale;
vec3 aTranslate;
vec3 aLocalPosition;
vec4 qRot;
float aDispose;

vec4 getPartTexel(int texel) {
    int part = int(aPart);
    return texelFetch(uPartsTable, ivec2(part % PARTS_PER_LINE * PART_SIZE + texel, part / PARTS_PER_LINE), 0);
}

void readInstance() {
    vec4 scale = getPartTexel(TEXEL_SCALE);

    aRTCPositionHigh = uRTCPositionHigh;
    aRTCPositionLow = uRTCPositionLow;
    aScale = scale.xyz;
    aTranslate = getPartTexel(TEXEL_TRANSLATE).xyz;
    aLocalPosition = getPartTexel(TEXEL_LOCAL_POSITION).xyz;
    qRot = getPartTexel(TEXEL_ROTATION);
    aDispose = scale.w;
}

#else

in vec3 aRTCPositionHigh;
in vec3 aRTCPositionLow;
in vec3 aScale;
in vec3 aTranslate;
in vec3 aLocalPosition;
in vec4 qRot;
in float aDispose;

void readInstance() {
}

#endif
