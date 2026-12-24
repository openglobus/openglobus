/*
 * Copyright 2026 Michael Gevlich
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { ShaderProgram } from "../webgl/ShaderProgram";

export const DEPTH_RANGE_MAX_FRUSTUMS = 4;

export function depthRange(): ShaderProgram {
    return new ShaderProgram("depthRange", {
        uniforms: {
            sourceTexture: "sampler2D",
            frustumTexture: "sampler2D",
            depthTexture: "sampler2D",
            inverseProjections: "mat4",
            frustumCount: "int",
            sourceSize: "ivec2",
            tileSize: "int",
            axis: "int",
            depthSize: "vec2",
            fromDepth: "int",
            maxDistance: "float",
            depthZeroToOne: "int"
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
            precision highp sampler2D;

            const int MAX_FRUSTUMS = ${DEPTH_RANGE_MAX_FRUSTUMS};

            uniform sampler2D sourceTexture;
            uniform sampler2D frustumTexture;
            uniform sampler2D depthTexture;
            uniform mat4 inverseProjections[MAX_FRUSTUMS];
            uniform int frustumCount;
            uniform ivec2 sourceSize;
            uniform int tileSize;
            uniform int axis;
            uniform vec2 depthSize;
            uniform int fromDepth;
            uniform float maxDistance;
            uniform int depthZeroToOne;

            layout(location = 0) out vec4 fragColor;

            void main(void) {
                ivec2 p = ivec2(gl_FragCoord.xy);
                float minDepth = 1e30;
                float maxDepth = -1.0;

                for (int i = 0; i < tileSize; i++) {
                    ivec2 s = axis == 0 ? ivec2(p.x * tileSize + i, p.y) : ivec2(p.x, p.y * tileSize + i);

                    if (s.x >= sourceSize.x || s.y >= sourceSize.y) {
                        break;
                    }

                    if (fromDepth == 1) {
                        int k = int(floor(texelFetch(frustumTexture, s, 0).r * 25.5 + 0.5)) - 1;

                        if (k < 0 || k >= frustumCount) {
                            continue;
                        }

                        float z = texelFetch(depthTexture, s, 0).r;
                        vec2 ndcXY = (vec2(s) + 0.5) / depthSize * 2.0 - 1.0;
                        vec4 v = inverseProjections[k] * vec4(ndcXY, depthZeroToOne == 1 ? z : z * 2.0 - 1.0, 1.0);
                        float d = -v.z / v.w;

                        if (!(length(v.xyz / v.w) <= maxDistance)) {
                            continue;
                        }

                        minDepth = min(minDepth, d);
                        maxDepth = max(maxDepth, d);
                    } else {
                        vec2 range = texelFetch(sourceTexture, s, 0).rg;
                        minDepth = min(minDepth, range.x);
                        maxDepth = max(maxDepth, range.y);
                    }
                }

                fragColor = vec4(minDepth, maxDepth, 0.0, 1.0);
            }`
    });
}
