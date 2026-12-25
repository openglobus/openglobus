#ifndef OG_DEPTH_CAMERA_GLSL
#define OG_DEPTH_CAMERA_GLSL

bool isDepthCameraOrthographic(vec4 params) {
    return params.w >= 0.5;
}

float linearizeDepthCameraDepth(vec4 params, vec3 depthRange, float depth) {
    float near = depthRange.x;
    float far = depthRange.y;
    float ndc = depth * 2.0 - 1.0;
    float perspective = (2.0 * near * far) / max(far + near - ndc * (far - near), 1e-6);
    float orthographic = near + depth * (far - near);

    return mix(perspective, orthographic, isDepthCameraOrthographic(params));
}

float getDepthCameraMetersPerDepth(vec4 params, vec3 depthRange, float depth) {
    float range = depthRange.y - depthRange.x;
    float distance = linearizeDepthCameraDepth(params, depthRange, depth);
    float perspective = distance * distance * range / max(depthRange.x * depthRange.y, 1e-6);

    return mix(perspective, range, isDepthCameraOrthographic(params));
}

#endif
