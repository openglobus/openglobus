import { ShaderProgram } from "../webgl/ShaderProgram";

export const MAX_DEPTH_QUERY_POINTS = 16;

/** Side of the texel window around the mouse in the "query" depth read mode. */
export const DEPTH_QUERY_WINDOW = 64;

/**
 * Packs the depth framebuffer (frustum index RGBA8 + depth RGBA16F) into one RGBA8 texel:
 * rgb - 24 bit depth, a - frustum color byte (0 - no geometry, see Camera.frustumColorIndex).
 * RGBA/UNSIGNED_BYTE is the readback format every WebGL2 implementation reads natively.
 *
 * queryMode = 0: every fragment packs the texel under itself (the target is the depth framebuffer size).
 * queryMode = 1: the target is max(DEPTH_QUERY_WINDOW, MAX_DEPTH_QUERY_POINTS) x (DEPTH_QUERY_WINDOW + 1),
 *                row 0: fragment i packs the texel queryPoints[i],
 *                rows 1..DEPTH_QUERY_WINDOW: the texel window with the lower left corner at queryWindow.
 */
export function depthPack(): ShaderProgram {
    return new ShaderProgram("depthPack", {
        uniforms: {
            frustumTexture: "sampler2D",
            depthTexture: "sampler2D",
            queryMode: "int",
            queryPoints: "vec2",
            queryWindow: "vec2"
        },
        attributes: {
            corners: "vec2"
        },
        vertexShader: `#version 300 es

            in vec2 corners;

            void main(void) {
                gl_Position = vec4(corners, 0.0, 1.0);
            }`,
        fragmentShader: `#version 300 es

            precision highp float;
            precision highp int;

            #define MAX_POINTS ${MAX_DEPTH_QUERY_POINTS}

            uniform sampler2D frustumTexture;
            uniform sampler2D depthTexture;
            uniform int queryMode;
            // depth framebuffer texel coordinates
            uniform vec2 queryPoints[MAX_POINTS];
            uniform vec2 queryWindow;

            layout(location = 0) out vec4 fragColor;

            void main(void) {
                ivec2 p = ivec2(gl_FragCoord.xy);

                if (queryMode == 1) {
                    if (p.y == 0) {
                        // constant indexing only, some mobile drivers are unhappy with dynamic indexing
                        vec2 q = vec2(0.0);
                        for (int i = 0; i < MAX_POINTS; i++) {
                            if (i == p.x) {
                                q = queryPoints[i];
                            }
                        }
                        p = ivec2(q);
                    } else {
                        p = ivec2(queryWindow) + ivec2(p.x, p.y - 1);
                    }
                    p = clamp(p, ivec2(0), textureSize(depthTexture, 0) - 1);
                }

                float d = clamp(texelFetch(depthTexture, p, 0).r, 0.0, 1.0);
                float f = texelFetch(frustumTexture, p, 0).r;

                // d = 1.0 gives 2^24 in float32, it would wrap to 0 without the min
                uint u = min(uint(d * 16777215.0 + 0.5), 16777215u);

                fragColor = vec4(
                    float((u >> 16u) & 255u),
                    float((u >> 8u) & 255u),
                    float(u & 255u),
                    floor(f * 255.0 + 0.5)
                ) / 255.0;
            }`
    });
}
