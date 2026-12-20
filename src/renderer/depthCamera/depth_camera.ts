import { ShaderProgram } from "../../webgl";
import computeShadowMoments from "../../shaders/common/computeShadowMoments.glsl";
import shadowDefines from "../../shaders/common/shadowDefines.glsl";

export function depth_camera() {
    return new ShaderProgram("depth_camera", {
        uniforms: {
            projectionMatrix: "mat4",
            viewMatrix: "mat4",
            height: "float",
            casterDepthShare: "float",
            rtcEyePositionHigh: "vec3",
            rtcEyePositionLow: "vec3"
        },
        attributes: {
            aVertexPositionHigh: "vec3",
            aVertexPositionLow: "vec3"
        },

        vertexShader: `#version 300 es

            precision highp float;

            in vec3 aVertexPositionHigh;
            in vec3 aVertexPositionLow;

            uniform mat4 projectionMatrix;
            uniform mat4 viewMatrix;
            uniform vec3 rtcEyePositionHigh;
            uniform vec3 rtcEyePositionLow;
            uniform float height;
            uniform float casterDepthShare;

            out float casterDepthOffset;

            void main(void) {

                mat4 viewMatrixRTE = viewMatrix;
                viewMatrixRTE[3] = vec4(0.0, 0.0, 0.0, 1.0);

                mat4 m = projectionMatrix * viewMatrixRTE;

                vec3 nh = height * normalize(aVertexPositionHigh + aVertexPositionLow);

                vec3 highDiff = aVertexPositionHigh - rtcEyePositionHigh;
                vec3 lowDiff = aVertexPositionLow - rtcEyePositionLow + nh;

                gl_Position =  m * vec4(highDiff * step(1.0, length(highDiff)) + lowDiff, 1.0);

                // Depth clamp without EXT_depth_clamp: casters in front of near are not clipped, but get its depth.
                // The depth is squeezed here and restored in the fragment shader.
                float depth = gl_Position.z;
                gl_Position.z = mix(depth, gl_Position.w, casterDepthShare);
                casterDepthOffset = 0.5 * (depth - gl_Position.z);
            }`,

        fragmentShader: `#version 300 es

            precision highp float;

            in float casterDepthOffset;

            layout(location = 0) out vec4 depthColor;

            ${shadowDefines}
            ${computeShadowMoments}

            void main(void) {
                float depth = clamp(gl_FragCoord.z + casterDepthOffset, 0.0, 1.0);

                #if VARIANCE_SHADOW_ENABLED == 1
                    vec2 moments = computeShadowMoments(depth);
                    depthColor = vec4(moments, 0.0, 1.0);
                #else
                    depthColor = vec4(depth, depth, depth, 1.0);
                #endif
            }`
    });
}
