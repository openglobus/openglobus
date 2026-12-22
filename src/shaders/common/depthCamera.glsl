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

#endif
