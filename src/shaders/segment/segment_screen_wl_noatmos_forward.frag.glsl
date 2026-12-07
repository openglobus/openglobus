#version 300 es

precision highp float;

#include "../common/utils.glsl"
#include "../common/shadeMode.glsl"
#include "./common.glsl"
#include "./nightEmission.glsl"
#include "../common/lighting.glsl"
#include "../common/lightingFeatures.glsl"

uniform vec4 specular;
uniform vec3 diffuse;
uniform vec3 ambient;

uniform sampler2D uNormalMap;
uniform sampler2D nightTexture;
uniform sampler2D specularTexture;
uniform sampler2D defaultTexture;
uniform sampler2D samplerArr[SLICE_SIZE];

uniform vec4 tileOffsetArr[SLICE_SIZE];
uniform vec3 lightPosition;
uniform float layerOpacityArr[SLICE_SIZE];

uniform int samplerCount;

uniform float transitionOpacity;

uniform float nightFactor;
uniform float specularFactor;
uniform float shadeMode;
uniform float frameOpacity;
uniform vec3 cameraPosition;

in vec4 vTextureCoord;
in vec3 v_worldVertex;
in vec3 v_rtcPos;
in vec2 vGlobalTextureCoord;
in float v_height;

vec3 sunPos;

layout (location = 0) out vec4 fragColor;

void main(void) {

    fragColor = texture(defaultTexture, vTextureCoord.xy);
    vec4 src;

    if (samplerCount > 0) blend(fragColor, samplerArr[0], tileOffsetArr[0], layerOpacityArr[0]);
    if (samplerCount > 1) blend(fragColor, samplerArr[1], tileOffsetArr[1], layerOpacityArr[1]);
    if (samplerCount > 2) blend(fragColor, samplerArr[2], tileOffsetArr[2], layerOpacityArr[2]);
    if (samplerCount > 3) blend(fragColor, samplerArr[3], tileOffsetArr[3], layerOpacityArr[3]);

    float alpha = fragColor.a;
    vec3 albedo = fragColor.rgb / max(alpha, 1e-4);

    vec3 texNormal = texture(uNormalMap, vTextureCoord.zw).rgb;
    vec3 normal = normalize((texNormal - 0.5) * 2.0);
    vec4 projectorDecal;
    vec3 projectorLight;
    applyLightingFeatureProjectors(v_rtcPos, normal, projectorDecal, projectorLight);
    float shadowVisibility = getLightingFeatureShadowVisibility(v_rtcPos, normal);

    if (shadeMode == SHADE_UNLIT) {
        fragColor.rgb = applyProjectorDecal(albedo, projectorDecal) * alpha;
        applyPremultipliedSurfaceOpacity(fragColor, transitionOpacity, frameOpacity);
        return;
    }

    float overGround = 1.0 - step(0.1, v_height);

    float specularMask = 0.0;
    if (specularFactor > 0.0) {
        specularMask = specularFactor * texture(specularTexture, vGlobalTextureCoord.st).r * overGround;
    }

    vec3 emission = vec3(0.0);
    if (nightFactor > 0.0) {
        vec4 emissionImageColor = texture(nightTexture, vGlobalTextureCoord.st);
        emission = overGround * getNightEmission(normal, lightPosition, emissionImageColor, nightFactor);
    }

    vec4 lightWeighting;
    vec3 specularWeighting;

    if (shadeMode < SHADE_PBR) {
        // PHONG mode in no-atmos pass.
        getPhongLighting(
            v_worldVertex,
            normal,
            cameraPosition,
            lightPosition,
            ambient,
            diffuse,
            specular,
            specularMask,
            1.0,
            specularWeighting,
            lightWeighting
        );
    } else {
        // TODO: Real terrain PBR is not implemented yet. Keep Phong for PBR mode.
        getPhongLighting(
            v_worldVertex,
            normal,
            cameraPosition,
            lightPosition,
            ambient,
            diffuse,
            specular,
            specularMask,
            1.0,
            specularWeighting,
            lightWeighting
        );
    }
    lightWeighting.rgb = applyDirectLightVisibility(lightWeighting.rgb, ambient, 1.0, shadowVisibility);
    specularWeighting *= shadowVisibility;

    fragColor = vec4(
        applyProjectorDecal(
            albedo * (lightWeighting.rgb + projectorLight) +
            specularWeighting +
            emission,
            projectorDecal
        ) * alpha,
        alpha
    );
    applyPremultipliedSurfaceOpacity(fragColor, transitionOpacity, frameOpacity);
}
