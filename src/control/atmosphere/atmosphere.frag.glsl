#version 300 es

precision highp float;

#include "../../shaders/atmos/common.glsl"

#define DISABLE_SUN_DISK ${ disableSunDisk }

uniform mat4 viewMatrix;
uniform vec3 sunPos;
uniform vec3 camPos;
uniform vec2 iResolution;
uniform float fov;
uniform float opacity;
uniform float isOrthographic;
uniform vec4 frustumParams;// x=left-right, y=top-bottom, z=right, w=top

uniform sampler2D atmosLutTexture;

#ifdef DRAW_SKY_VIEW
uniform vec2 cameraParams; // x - camera distance from the planet center, y - sun zenith cosine at the camera
#endif

#ifdef USE_SKY_VIEW
uniform sampler2D skyViewTexture;
#endif

#include "../../shaders/atmos/lut_helpers.glsl"

layout (location = 0) out vec4 fragColor;

float valueHSV(vec3 rgb) {
    return max(max(rgb.r, rgb.g), rgb.b);
}

//float luma601(vec3 srgb) {
//    return dot(srgb, vec3(0.299, 0.587, 0.114));
//}

bool intersectEllipsoidToSphere(in vec3 ro, in vec3 rd, in vec3 ellRadii, in float sphereRadius, out float t1, out float t2)
{
    float offset = 0.0,
    distanceToSpace = 0.0;

    if (intersectEllipsoid(ro, rd, ellRadii, offset, distanceToSpace)) {
        vec3 hitEll = ro + rd * offset;
        vec3 nEll = normalEllipsoid(hitEll, ellRadii);
        float t = 0.0;
        bool intersectsSphere = intersectAtmosphereSphere(hitEll, nEll, sphereRadius, t);
        vec3 hitSphere = hitEll + nEll * t;
        t1 = length(hitSphere - ro);

        hitEll = ro + rd * distanceToSpace;
        nEll = normalEllipsoid(hitEll, ellRadii);
        t = 0.0;
        intersectsSphere = intersectAtmosphereSphere(hitEll, nEll, sphereRadius, t);
        hitSphere = hitEll + nEll * t;
        t2 = length(hitSphere - ro);

        return true;
    }
    return false;
}

#ifdef USE_SKY_VIEW
vec3 getSkyView(in vec3 cameraPosition, in vec3 rayDirection, in vec3 lightDirection)
{
    vec3 up = normalize(cameraPosition);
    float rayCosZenith = dot(rayDirection, up);
    vec3 ray = rayDirection - up * rayCosZenith;
    vec3 sun = lightDirection - up * dot(lightDirection, up);

    float zenithHorizonAngle;
    float beta;
    getAerialPerspectiveHorizon(length(cameraPosition), zenithHorizonAngle, beta);

    float zenith = acos(clamp(rayCosZenith, -1.0, 1.0));
    float azimuthCos = clamp(dot(ray, sun) / max(length(ray) * length(sun), 1e-7), -1.0, 1.0);
    vec2 uv = vec2(sqrt(0.5 - 0.5 * azimuthCos), aerialPerspectiveZenithToV(zenith, zenithHorizonAngle, beta));
    vec2 size = vec2(textureSize(skyViewTexture, 0));

    // 0 and 1 are the centers of the edge texels
    uv = (uv * (size - 1.0) + 0.5) / size;

    return texture(skyViewTexture, uv).rgb;
}
#endif

void mainImage(out vec4 outColor)
{
    vec3 cameraPosition = camPos;

    vec3 lightDirection = normalize(sunPos);

    vec2 uv = (2.0 * gl_FragCoord.xy - iResolution.xy) / iResolution.y;
    vec3 rayDirection;

    if (isOrthographic != 0.0) {
        float px = uv.x * iResolution.y / iResolution.x;
        float py = uv.y;
        float dx = 0.5 * frustumParams.x * px;
        float dy = 0.5 * frustumParams.y * py;

        mat4 viewMatrixT = transpose(viewMatrix);
        vec3 right = normalize(viewMatrixT[0].xyz);
        vec3 up = normalize(viewMatrixT[1].xyz);
        vec3 backward = normalize(viewMatrixT[2].xyz);
        vec3 forward = -backward;

        rayDirection = forward;
        cameraPosition = cameraPosition + right * dx + up * dy;
    } else {
        float fieldOfView = fov;
        float z = 1.0 / tan(fieldOfView * 0.5 * PI / 180.0);
        rayDirection = normalize(vec3(uv, -z));
        vec4 rd = transpose(viewMatrix) * vec4(rayDirection, 0.0);
        rayDirection = rd.xyz;
    }

    vec3 light = vec3(0.0);
    vec3 transmittanceFromCameraToSpace = vec3(1.0);
    float offset = 0.0;
    float distanceToSpace = 0.0;

    rayDirection = normalize(rayDirection * SPHERE_TO_ELLIPSOID_SCALE);
    cameraPosition *= SPHERE_TO_ELLIPSOID_SCALE;
    lightDirection = normalize(lightDirection * SPHERE_TO_ELLIPSOID_SCALE);

    if (isOrthographic != 0.0) {
        moveRayOriginNearSphere(cameraPosition, rayDirection, TOP_RADIUS);
    }

    if (length(cameraPosition) < BOTTOM_RADIUS + 100.0) {
        cameraPosition = normalize(cameraPosition) * (BOTTOM_RADIUS + 100.0);
    }

    #ifdef DRAW_SKY_VIEW
    {
        float zenithHorizonAngle;
        float beta;
        getAerialPerspectiveHorizon(cameraParams.x, zenithHorizonAngle, beta);

        // Inverse of getSkyView
        vec2 skyViewUv = (gl_FragCoord.xy - 0.5) / (iResolution - 1.0);
        float zenith = aerialPerspectiveVToZenith(skyViewUv.y, zenithHorizonAngle, beta);
        float azimuthCos = 1.0 - 2.0 * skyViewUv.x * skyViewUv.x;
        float azimuthSin = sqrt(max(1.0 - azimuthCos * azimuthCos, 0.0));

        // Local frame: x - towards the sun, y - up
        cameraPosition = vec3(0.0, cameraParams.x, 0.0);
        lightDirection = vec3(sqrt(max(1.0 - cameraParams.y * cameraParams.y, 0.0)), cameraParams.y, 0.0);
        rayDirection = vec3(sin(zenith) * azimuthCos, cos(zenith), sin(zenith) * azimuthSin);
    }
    #endif

    if (intersectAtmosphereSphere(cameraPosition, rayDirection, TOP_RADIUS, offset, distanceToSpace))
    {
        vec3 rayOrigin = cameraPosition;

        // above atmosphere
        if (offset > 0.0) {
            // intersection of camera ray with atmosphere
            rayOrigin = cameraPosition + rayDirection * offset;
        }

        float height = length(rayOrigin) - BOTTOM_RADIUS;
        float rayAngle = dot(rayOrigin, rayDirection) / length(rayOrigin);
        bool cameraBelow = rayAngle < 0.0;

        transmittanceFromCameraToSpace = transmittanceFromTexture(height, cameraBelow ? -rayAngle : rayAngle);

        float phaseAngle = dot(lightDirection, rayDirection);
        float rayleighPhase = rayleighPhase(phaseAngle);
        float miePhase = miePhase(phaseAngle);

        float distanceToGround = 0.0;

        bool hitGround = intersectAtmosphereSphere(cameraPosition, rayDirection, BOTTOM_RADIUS, distanceToGround) && distanceToGround > 0.0;

        #ifndef DRAW_SKY_VIEW
        if (intersectAtmosphereSphere(cameraPosition, rayDirection, BOTTOM_RADIUS - 250000.0, distanceToGround) && hitGround)
        {
            discard;
//            outColor = vec4(0.47, 0.47, 0.5, 1.0);
//            return;
        }
        #endif

        #ifdef USE_SKY_VIEW
        light = getSkyView(cameraPosition, rayDirection, lightDirection);
        #else
        float rayLength = abs((hitGround ? distanceToGround : distanceToSpace) - max(offset, 0.0));

        // Transmittance is accumulated along the ray: the ratio of LUT values underflows
        // for long rays in a dense atmosphere. Same integration as the aerial perspective volume.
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
        #endif
    }

    // sun disk
    // float distanceToGround;
    // bool hitGround = intersectSphere(cameraPosition, rayDirection, BOTTOM_RADIUS, distanceToGround) && distanceToGround > 0.0;
    // if (!hitGround) {
    //    float angle = dot(rayDirection, lightDirection);
    //    if (angle > cos(SUN_ANGULAR_RADIUS)) {
    //       light = SUN_INTENSITY * transmittanceFromCameraToSpace;
    //    }
    // }

    #if !DISABLE_SUN_DISK && !defined(DRAW_SKY_VIEW)
    {
        float distanceToGround = 0.0;
        bool hitGround = intersectAtmosphereSphere(cameraPosition, rayDirection, BOTTOM_RADIUS, distanceToGround) && distanceToGround > 0.0;
        if (!hitGround)
        {
            vec3 sunLum;
            if (isOrthographic != 0.0) {
                float z = 1.0 / tan(fov * 0.5 * PI / 180.0);
                vec3 viewRay = normalize(vec3(uv, -z));
                vec4 rd = transpose(viewMatrix) * vec4(viewRay, 0.0);
                vec3 pseudoRayDirection = normalize(rd.xyz);
                const float sunOrthoAngularScale = 2.0;
                sunLum = sunWithBloomScaled(pseudoRayDirection, lightDirection, sunOrthoAngularScale) * vec3(1.0, 1.0, 0.8);
            } else {
                sunLum = sunWithBloom(rayDirection, lightDirection) * vec3(1.0, 1.0, 0.8);
            }

            // limit the bloom effect
            sunLum = smoothstep(0.002, 1.0, sunLum);
            light += sunLum * SUN_INTENSITY * transmittanceFromCameraToSpace;
        }
    }
    #endif

    #ifdef DRAW_SKY_VIEW
    outColor = vec4(light, 1.0);
    return;
    #endif

    vec4 color = vec4(opacity * light * 8.0, valueHSV(light) * clamp(opacity, 0.0, 1.0));

    outColor = color;
}

void main(void)
{
    mainImage(fragColor);
}
