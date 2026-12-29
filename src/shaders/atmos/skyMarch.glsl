// Sky colour along the view ray, counted step by step through the atmosphere.
// Used in:
//   atmos/skyView.frag.glsl - fills the sky-view LUT
//   control/atmosphere/atmosphere.frag.glsl - draws the sky without the LUT: outside the atmosphere, orthographic camera
// Include after atmos/common.glsl and atmos/lut_helpers.glsl.

#ifndef ATMOS_SKY_MARCH_GLSL
#define ATMOS_SKY_MARCH_GLSL

vec3 marchSkyLight(in vec3 cameraPosition, in vec3 rayDirection, in vec3 lightDirection, in float offset, in float distanceToSpace)
{
    vec3 rayOrigin = cameraPosition + rayDirection * max(offset, 0.0);
    float height = length(rayOrigin) - BOTTOM_RADIUS;

    float phaseAngle = dot(lightDirection, rayDirection);
    float rayleighPhase = rayleighPhase(phaseAngle);
    float miePhase = miePhase(phaseAngle);

    float distanceToGround = 0.0;
    bool hitGround = intersectAtmosphereSphere(cameraPosition, rayDirection, BOTTOM_RADIUS, distanceToGround) && distanceToGround > 0.0;

    vec3 light = vec3(0.0);

    float rayLength = abs((hitGround ? distanceToGround : distanceToSpace) - max(offset, 0.0));

    // Transmittance is accumulated along the ray: the ratio of LUT values underflows
    // for long rays in a dense atmosphere.
    // Same integration as the aerial perspective volume.
    vec3 transmittanceCamera = vec3(1.0);
    vec3 transmittanceLight = vec3(1.0);
    float tPrev = 0.0;

    for (int i = 0; i < SAMPLE_COUNT; i++)
    {
        // Inside the atmosphere the samples are denser near the camera
        float f = float(i + 1) / float(SAMPLE_COUNT);
        float tNext = rayLength * (offset > 0.0 ? f : f * f);
        float segmentLength = tNext - tPrev;
        vec3 position = rayOrigin + (tPrev + 0.5 * segmentLength) * rayDirection;
        tPrev = tNext;

        float height = length(position) - BOTTOM_RADIUS;
        vec3 up = position / length(position);
        float lightAngle = dot(up, lightDirection);
        transmittanceLight = transmittanceFromTexture(height, lightAngle);

        vec2 opticalDensity = exp(-height / rayleighMieHeights);
        float ozoneDensity = 1.0 - min(abs(height - ozoneDensityHeight) / ozoneDensityWide, 1.0);
        vec3 rayleighScattering = rayleighScatteringCoefficient * opticalDensity.x;
        float mieScattering = mieScatteringCoefficient * opticalDensity.y;
        vec3 extinction = rayleighScattering + mieExtinctionCoefficient * opticalDensity.y + ozoneAbsorptionCoefficient * ozoneDensity;

        vec3 scatteredLight = transmittanceLight * (rayleighScattering * rayleighPhase + mieScattering * miePhase);
        scatteredLight += multipleScatteringContributionFromTexture(height, lightAngle) * (rayleighScattering + mieScattering);

        vec3 segmentTransmittance = exp(-extinction * segmentLength);
        light += transmittanceCamera * (scatteredLight - scatteredLight * segmentTransmittance) / extinction;
        transmittanceCamera *= segmentTransmittance;
    }

    light *= SUN_INTENSITY * SCATTERING_COLOR;

    if (hitGround)
    {
        vec3 hitPoint = cameraPosition + rayDirection * distanceToGround;
        vec3 up = hitPoint / length(hitPoint);
        float diffuseAngle = max(dot(up, lightDirection), 0.0);
        float lightAngle = dot(up, lightDirection);
        light += transmittanceCamera * GROUND_ALBEDO * multipleScatteringContributionFromTexture(height, lightAngle) * SUN_INTENSITY * SCATTERING_COLOR;
        light += transmittanceCamera * transmittanceLight * GROUND_ALBEDO * diffuseAngle * SUN_INTENSITY;
    }

    return light;
}

#endif
