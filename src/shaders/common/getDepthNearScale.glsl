// Gets the near plane scale for the depth buffer, to find objects the camera near plane cuts off.
float getDepthNearScale(mat4 projectionMatrix) {
    float invNear = (1.0 + projectionMatrix[2][2]) / projectionMatrix[3][2];
    return max(clamp(invNear, 0.01, 1.0), step(projectionMatrix[3][2], 0.0));
}
