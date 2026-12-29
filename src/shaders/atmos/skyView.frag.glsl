#version 300 es

// Fills the sky-view LUT, a small texture with the sky colour: x - view azimuth from the sun, y - view zenith angle.
// Program: skyView() in atmos/atmos.ts, drawn in Atmosphere._drawSkyView().
// The LUT is read by getSkyView() in control/atmosphere/atmosphere.frag.glsl.

precision highp float;

#include "./common.glsl"

uniform sampler2D atmosLutTexture;

#include "./lut_helpers.glsl"
#include "./skyMarch.glsl"

uniform vec2 iResolution;
uniform vec2 cameraParams; // x - camera distance from the planet center, y - sun zenith cosine at the camera

layout (location = 0) out vec4 fragColor;

// Inverse of getSkyView in atmosphere.frag.glsl
void main(void)
{
    float zenithHorizonAngle;
    float beta;
    getAerialPerspectiveHorizon(cameraParams.x, zenithHorizonAngle, beta);

    vec2 uv = (gl_FragCoord.xy - 0.5) / (iResolution - 1.0);
    float zenith = aerialPerspectiveVToZenith(uv.y, zenithHorizonAngle, beta);
    float azimuthCos = 1.0 - 2.0 * uv.x * uv.x;
    float azimuthSin = sqrt(max(1.0 - azimuthCos * azimuthCos, 0.0));

    // Local frame: x - towards the sun, y - up
    vec3 cameraPosition = vec3(0.0, cameraParams.x, 0.0);
    vec3 lightDirection = vec3(sqrt(max(1.0 - cameraParams.y * cameraParams.y, 0.0)), cameraParams.y, 0.0);
    vec3 rayDirection = vec3(sin(zenith) * azimuthCos, cos(zenith), sin(zenith) * azimuthSin);

    float offset = 0.0;
    float distanceToSpace = 0.0;
    intersectAtmosphereSphere(cameraPosition, rayDirection, TOP_RADIUS, offset, distanceToSpace);

    fragColor = vec4(marchSkyLight(cameraPosition, rayDirection, lightDirection, offset, distanceToSpace), 1.0);
}
