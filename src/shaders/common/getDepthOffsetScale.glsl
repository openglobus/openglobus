float getDepthOffsetScale(float depthOffset, vec3 viewPos, float depthOffsetNear) {
    float invLen = inversesqrt(max(dot(viewPos, viewPos), 1e-12));

    //
    // An orthographic view has points behind the camera
    //
    float zForward = max(abs(viewPos.z), depthOffsetNear);
    return max(depthOffset * invLen * sign(-viewPos.z), depthOffsetNear / zForward + 1e-6 - 1.0);
}

vec3 applyDepthOffset(float depthOffset, vec3 viewPos, float depthOffsetNear, float isOrthographic) {
    float depthOffsetScale = getDepthOffsetScale(depthOffset, viewPos, depthOffsetNear);
    return viewPos + viewPos * vec3(vec2(1.0 - isOrthographic), 1.0) * depthOffsetScale;
}
