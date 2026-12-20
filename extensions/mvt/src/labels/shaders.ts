import { ShaderProgram } from "@openglobus/og";

/**
 * Label shaders. Every glyph and every dot is an instance of one quad.
 *
 * The anchor is the label point in world coordinates, split in two floats as the engine does,
 * so the labels don't jitter near the ground. The quad is built around the projected anchor
 * in css pixels, y is up. A glyph of a label along a line is moved from the anchor to its place
 * on the line and turned there, the layer tells where it is in every frame.
 *
 * Text is drawn in two passes over the same instances, halos first and fills over them,
 * so a halo never covers a letter of its own or of a neighbour label.
 */

export const LABEL_PROGRAM = "mvtLabel";

export const LABEL_PICKING_PROGRAM = "mvtLabelPicking";

/** Fonts in the engine font atlas texture array. */
const MAX_FONTS = 11;

const ANCHOR_GLSL = `
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 eyePositionHigh;
uniform vec3 eyePositionLow;
uniform vec2 viewport;
uniform float planetRadius2;
uniform float depthOffset;
uniform float depthOffsetNear;

// Projected anchor in css pixels
vec2 anchorScreen;

// 1.0 in front of the horizon
float anchorVisibility;

// Anchor in clip space, pulled to the camera by depthOffset
vec4 projectAnchor(vec3 posHigh, vec3 posLow) {
    vec3 cameraPos = eyePositionHigh + eyePositionLow;
    vec3 pos = posHigh + posLow;

    float horizonDist = sqrt(max(dot(cameraPos, cameraPos) - planetRadius2, 0.0))
        + sqrt(max(dot(pos, pos) - planetRadius2, 0.0));

    anchorVisibility = step(length(pos - cameraPos), horizonDist);

    mat4 viewMatrixRTE = viewMatrix;
    viewMatrixRTE[3] = vec4(0.0, 0.0, 0.0, 1.0);

    vec4 posRTE = viewMatrixRTE * vec4((posHigh - eyePositionHigh) + (posLow - eyePositionLow), 1.0);

    vec4 baseProjPos = projectionMatrix * posRTE;
    anchorScreen = (0.5 * baseProjPos.xy / baseProjPos.w + 0.5) * viewport;

    if (depthOffset != 0.0) {
        float invLen = inversesqrt(max(dot(posRTE.xyz, posRTE.xyz), 1e-12));
        float zForward = max(-posRTE.z, depthOffsetNear);
        float depthOffsetScale = max(depthOffset * invLen, depthOffsetNear / zForward - 1.0);
        posRTE.xyz += posRTE.xyz * depthOffsetScale;
    }

    return projectionMatrix * posRTE;
}

vec4 toClip(vec2 screen, vec4 projPos, float visibility) {
    vec4 clipPos = vec4((2.0 * screen / viewport - 1.0) * projPos.w, projPos.z, projPos.w);
    return mix(vec4(2.0, 2.0, 2.0, 1.0), clipPos, visibility);
}
`;

const LABEL_VERT = `#version 300 es

precision highp float;

in vec2 a_corner;
in vec3 a_posHigh;
in vec3 a_posLow;
// Glyph quad from the label point, em, y is up: left, top, width, height
in vec4 a_plane;
// Atlas u0, v top, u1, v bottom
in vec4 a_uv;
// Pixel offset x, y; font index, -1 for a dot; glyph baseline y, em, or dot radius, pixels
in vec4 a_offset;
// Halo width and blur, pixels (a dot: ring width); stroke growth in distance field units; italic shear
in vec4 a_style;
in vec4 a_color;
in vec4 a_halo;
// Font size, pixels; opacity
in vec2 a_dyn;
// A glyph of a label along a line: its center from the label point, pixels, and its angle
in vec3 a_turn;

uniform float opacity;

out vec2 v_uv;
out vec2 v_local;
out vec4 v_color;
out vec4 v_halo;
flat out vec4 v_style;
flat out int v_font;
flat out float v_radius;

${ANCHOR_GLSL}

vec3 toLinear(vec3 c) {
    return pow(c, vec3(2.2));
}

void main() {
    float alpha = a_dyn.y * opacity;

    if (alpha <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    vec4 projPos = projectAnchor(a_posHigh, a_posLow);

    v_font = int(a_offset.z);
    v_style = a_style;
    v_color = vec4(toLinear(a_color.rgb), a_color.a * alpha);
    v_halo = vec4(toLinear(a_halo.rgb), a_halo.a * alpha);

    vec2 px;

    if (v_font < 0) {
        // Dot: fill radius, ring and a pixel for the edge
        float extent = a_offset.w + a_style.x + 1.0;
        v_radius = a_offset.w;
        v_local = (a_corner * 2.0 - 1.0) * extent;
        v_uv = vec2(0.0);
        px = v_local + a_offset.xy;
    } else {
        vec2 p = vec2(a_plane.x + a_corner.x * a_plane.z, a_plane.y - a_corner.y * a_plane.w);
        // Italic: shear around the glyph baseline
        p.x += a_style.w * (p.y - a_offset.w);
        v_radius = 0.0;
        v_local = vec2(0.0);
        v_uv = vec2(mix(a_uv.x, a_uv.z, a_corner.x), mix(a_uv.y, a_uv.w, a_corner.y));
        p *= a_dyn.x;
        // Turned around the glyph center, zeros for a label at a point
        float c = cos(a_turn.z);
        float s = sin(a_turn.z);
        px = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + a_turn.xy + a_offset.xy;
    }

    gl_Position = toClip(anchorScreen + px, projPos, anchorVisibility);
}
`;

const LABEL_FRAG = `#version 300 es

precision highp float;

uniform highp sampler2DArray fontTextureArr;
uniform vec4 sdfParamsArr[${MAX_FONTS}];
// 0 - halos and dot rings, 1 - fills
uniform int u_pass;
// Device pixels in a css pixel
uniform float pixelRatio;

in vec2 v_uv;
in vec2 v_local;
in vec4 v_color;
in vec4 v_halo;
flat in vec4 v_style;
flat in int v_font;
flat in float v_radius;

layout (location = 0) out vec4 outScreen;

float median(float r, float g, float b) {
    return max(min(r, g), min(max(r, g), b));
}

void main() {
    vec4 color;
    float coverage;

    if (v_font < 0) {
        // Distances in device pixels
        float d = length(v_local) * pixelRatio;
        float r = v_radius * pixelRatio;
        float fill = clamp(r - d + 0.5, 0.0, 1.0);
        if (u_pass == 1) {
            color = v_color;
            coverage = fill;
        } else {
            color = v_halo;
            coverage = clamp(r + v_style.x * pixelRatio - d + 0.5, 0.0, 1.0);
        }
    } else {
        // x, y - atlas size, z - 1.0 if alpha has the true distance (mtsdf), w - distance range in atlas pixels
        vec4 sdfParams = sdfParamsArr[v_font];
        vec4 texel = texture(fontTextureArr, vec3(v_uv, float(v_font)));

        float pxRange = max(sdfParams.w, 1e-6);
        vec2 unitRange = vec2(pxRange) / sdfParams.xy;
        vec2 screenTexSize = vec2(1.0) / max(fwidth(v_uv), vec2(1e-6));
        // Device pixels the distance range covers
        float screenPxRange = max(0.5 * dot(unitRange, screenTexSize), 1.0);

        if (u_pass == 1) {
            float sd = median(texel.r, texel.g, texel.b);
            color = v_color;
            coverage = clamp((sd - 0.5 + v_style.z) * screenPxRange + 0.5, 0.0, 1.0);
        } else {
            if (v_style.x <= 0.0) {
                discard;
            }
            // The true distance keeps halo corners round
            float sd = sdfParams.z > 0.5 ? texel.a : median(texel.r, texel.g, texel.b);
            float dist = (sd - 0.5 + v_style.z) * screenPxRange;
            float width = v_style.x * pixelRatio;
            float blur = 0.5 + 0.5 * v_style.y * pixelRatio;
            // The atlas has the distance only up to half of its range: a halo that goes farther is made
            // narrower, so it ends there and has no edge where the glyph quad ends
            float room = max(0.5 - 1.0 / pxRange, 0.0) * screenPxRange;
            float fit = min(1.0, room / max(width + blur, 1e-6));
            width *= fit;
            blur *= fit;
            color = v_halo;
            coverage = smoothstep(-width - blur, -width + blur, dist);
        }
    }

    float alpha = color.a * coverage;

    if (alpha <= 1e-4) {
        discard;
    }

    outScreen = vec4(color.rgb * alpha, alpha);
}
`;

const PICKING_VERT = `#version 300 es

precision highp float;

in vec2 a_corner;
in vec3 a_posHigh;
in vec3 a_posLow;
// Label box around the anchor, css pixels, y is up: min x, min y, max x, max y
in vec4 a_box;
in vec3 a_pickingColor;

out vec3 v_color;

${ANCHOR_GLSL}

void main() {
    vec4 projPos = projectAnchor(a_posHigh, a_posLow);
    v_color = a_pickingColor;
    vec2 px = mix(a_box.xy, a_box.zw, a_corner);
    gl_Position = toClip(anchorScreen + px, projPos, anchorVisibility);
}
`;

const PICKING_FRAG = `#version 300 es

precision highp float;

in vec3 v_color;

layout (location = 0) out vec4 outScreen;

void main() {
    outScreen = vec4(v_color, 1.0);
}
`;

const ANCHOR_UNIFORMS = {
    viewMatrix: "mat4",
    projectionMatrix: "mat4",
    eyePositionHigh: "vec3",
    eyePositionLow: "vec3",
    viewport: "vec2",
    planetRadius2: "float",
    depthOffset: "float",
    depthOffsetNear: "float"
};

/**
 * Creates the labels shader program.
 * @returns {ShaderProgram} -
 */
export function createLabelProgram(): ShaderProgram {
    return new ShaderProgram(LABEL_PROGRAM, {
        uniforms: {
            ...ANCHOR_UNIFORMS,
            opacity: "float",
            pixelRatio: "float",
            u_pass: "int",
            fontTextureArr: "sampler2darray",
            sdfParamsArr: "vec4"
        },
        attributes: {
            a_corner: "vec2",
            a_posHigh: { type: "vec3", divisor: 1 },
            a_posLow: { type: "vec3", divisor: 1 },
            a_plane: { type: "vec4", divisor: 1 },
            a_uv: { type: "vec4", divisor: 1 },
            a_offset: { type: "vec4", divisor: 1 },
            a_style: { type: "vec4", divisor: 1 },
            a_color: { type: "vec4", divisor: 1 },
            a_halo: { type: "vec4", divisor: 1 },
            a_dyn: { type: "vec2", divisor: 1 },
            a_turn: { type: "vec3", divisor: 1 }
        },
        vertexShader: LABEL_VERT,
        fragmentShader: LABEL_FRAG
    });
}

/**
 * Creates the labels picking shader program: a box of the picking color for every label.
 * @returns {ShaderProgram} -
 */
export function createLabelPickingProgram(): ShaderProgram {
    return new ShaderProgram(LABEL_PICKING_PROGRAM, {
        uniforms: { ...ANCHOR_UNIFORMS },
        attributes: {
            a_corner: "vec2",
            a_posHigh: { type: "vec3", divisor: 1 },
            a_posLow: { type: "vec3", divisor: 1 },
            a_box: { type: "vec4", divisor: 1 },
            a_pickingColor: { type: "vec3", divisor: 1 }
        },
        vertexShader: PICKING_VERT,
        fragmentShader: PICKING_FRAG
    });
}
