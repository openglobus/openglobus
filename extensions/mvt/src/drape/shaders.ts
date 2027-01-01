import { ShaderProgram } from "@openglobus/og";

/**
 * Shaders of the lines and of the polygons of vector tiles drawn on the terrain.
 *
 * Lines are drawn on the screen, on the surface of the terrain tiles: a vertex takes its place
 * on the surface from the grid of the terrain tile, and is moved across the line on the screen
 * by the line width. So a line is as wide and as sharp at any zoom.
 *
 * Polygons are drawn into pages, the textures of terrain tiles: u_scale and u_offset put the mesh
 * coordinates of the vector tile on the page in pixels, the top of the page is north.
 *
 * Colors come premultiplied and linear.
 */

export const LINE_PROGRAM = "mvtDrapeLine";

export const FILL_PROGRAM = "mvtDrapeFill";

const LINE_VERT = `#version 300 es

precision highp float;

// Point on the line, in the mesh coordinates of the vector tile
in vec2 a_pos;
// Way to the line edge in line half widths, scaled by 63; side of the line: 1, -1, 0 on the line
in vec4 a_ext;
// Length of the line up to the point
in float a_dist;

// Points of the terrain tile surface from its center, a row of the grid is a row of the texture
uniform highp sampler2D u_grid;
// Cells along a side of the grid
uniform float u_gridCells;
// The mesh coordinates to the terrain tile: 0..1 across it, from its north-west corner
uniform float u_uvScale;
uniform vec2 u_uvOffset;
// Vertices this far out of the terrain tile aren't drawn
uniform float u_margin;
// Center of the terrain tile from the camera
uniform vec3 u_centerRTE;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
// Screen size, css pixels
uniform vec2 viewport;
// Half of the line width and the width of its smooth edge, css pixels
uniform float u_halfWidth;
uniform float u_edge;
// Pixels in a mesh unit along the line
uniform float u_dashScale;
// The line is pulled to the camera by this part of its distance, and by u_depthMin meters at least
uniform float u_depthBias;
uniform float u_depthMin;
// For the horizon: meters to the units the planet, a bit under its surface, is a sphere of the radius 1 in
uniform vec3 u_invRadii;
// The camera from the planet center in these units, and the distance from it to its horizon
uniform vec3 u_eyeSphere;
uniform float u_eyeHorizon;
// Up at the camera
uniform vec3 u_up;
// The lines fade out near the horizon of a tilted camera. The sines of the angles under the horizontal plane
// of the camera a line is gone at and is whole from; the drop under the camera a point has at least, meters
uniform vec3 u_fade;

out float v_d;
out float v_len;
out vec2 v_uv;
out float v_horizon;
out float v_fade;

// Point of the surface. Out of the tile it goes on as the surface is at its border,
// so a piece of a line that crosses the border is drawn right up to it.
vec3 surface(vec2 uv) {
    vec2 g = uv * u_gridCells;
    vec2 cell = clamp(floor(g), vec2(0.0), vec2(u_gridCells - 1.0));
    vec2 f = g - cell;
    ivec2 c = ivec2(cell);
    vec3 p00 = texelFetch(u_grid, c, 0).xyz;
    vec3 p10 = texelFetch(u_grid, c + ivec2(1, 0), 0).xyz;
    vec3 p01 = texelFetch(u_grid, c + ivec2(0, 1), 0).xyz;
    vec3 p11 = texelFetch(u_grid, c + ivec2(1, 1), 0).xyz;
    return mix(mix(p00, p10, f.x), mix(p01, p11, f.x), f.y);
}

// Above zero while the way from the camera to the point doesn't go through the planet.
// A terrain tile of the first zooms goes on behind the horizon, and nothing else hides its lines
// when they are drawn over all, seen from above.
float horizon(vec3 fromCamera) {
    vec3 d = fromCamera * u_invRadii;
    vec3 p = d + u_eyeSphere;
    return u_eyeHorizon + sqrt(max(dot(p, p) - 1.0, 0.0)) - length(d);
}

vec4 toView(vec3 p) {
    mat4 viewMatrixRTE = viewMatrix;
    viewMatrixRTE[3] = vec4(0.0, 0.0, 0.0, 1.0);
    vec4 v = viewMatrixRTE * vec4(p + u_centerRTE, 1.0);
    // Towards the camera, so the terrain under the line doesn't hide it
    float d = max(length(v.xyz), 1e-3);
    v.xyz *= 1.0 - max(u_depthBias, min(u_depthMin / d, 0.5));
    return v;
}

void main() {
    vec2 uv = a_pos * u_uvScale + u_uvOffset;

    if (uv.x < -u_margin || uv.y < -u_margin || uv.x > 1.0 + u_margin || uv.y > 1.0 + u_margin) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        v_d = 0.0;
        v_len = 0.0;
        v_uv = vec2(-1.0);
        v_horizon = 0.0;
        v_fade = 0.0;
        return;
    }

    v_uv = uv;

    vec3 point = surface(uv);
    vec3 fromCamera = point + u_centerRTE;

    v_horizon = horizon(fromCamera);

    // A point on a slope near the camera is seen at the horizon line too, the least drop keeps it
    float drop = max(-dot(fromCamera, u_up), u_fade.z);
    v_fade = smoothstep(u_fade.x, u_fade.y, drop / max(length(fromCamera), 1e-3));

    vec4 clip = projectionMatrix * toView(point);

    // The edge of the line is where a step across the line goes on the screen
    vec2 n = a_ext.xy / 63.0;
    float miter = length(n);

    vec2 offset = vec2(0.0);

    if (miter > 0.0) {
        vec4 clipN = projectionMatrix * toView(surface(uv + n / miter * (0.25 / u_gridCells)));
        vec2 dir = (clipN.xy / clipN.w - clip.xy / clip.w) * viewport;
        float l = length(dir);
        if (l > 1e-6) {
            offset = dir / l * miter * (u_halfWidth + u_edge);
        }
    }

    v_d = a_ext.z * (u_halfWidth + u_edge);
    v_len = a_dist * u_dashScale;

    gl_Position = vec4(clip.xy + offset * 2.0 / viewport * clip.w, clip.z, clip.w);
}
`;

const LINE_FRAG = `#version 300 es

precision highp float;

uniform vec4 u_color;
uniform float u_halfWidth;
uniform float u_edge;
// Opacity of a line thinner than a pixel, it is drawn a pixel wide
uniform float u_thin;
// Dash and gap lengths, pixels. No dashes with a zero dash
uniform vec2 u_dash;

in float v_d;
in float v_len;
in vec2 v_uv;
in float v_horizon;
in float v_fade;

layout (location = 0) out vec4 outColor;

void main() {
    // The terrain tile next to this one draws the line on its side of the border
    if (v_uv.x < 0.0 || v_uv.y < 0.0 || v_uv.x > 1.0 || v_uv.y > 1.0) {
        discard;
    }

    // Behind the horizon
    if (v_horizon < 0.0) {
        discard;
    }

    float a = clamp((u_halfWidth - abs(v_d)) / u_edge + 0.5, 0.0, 1.0) * u_thin * v_fade;

    if (u_dash.x > 0.0) {
        float t = mod(v_len, u_dash.x + u_dash.y);
        a *= clamp(min(t, u_dash.x - t) / u_edge + 0.5, 0.0, 1.0);
    }

    if (a <= 0.002) {
        discard;
    }

    outColor = u_color * a;
}
`;

const FILL_VERT = `#version 300 es

precision highp float;

in vec2 a_pos;

uniform float u_scale;
uniform vec2 u_offset;
uniform float u_size;

void main() {
    vec2 px = a_pos * u_scale + u_offset;
    gl_Position = vec4(px * 2.0 / u_size - 1.0, 0.0, 1.0);
}
`;

const FILL_FRAG = `#version 300 es

precision highp float;

uniform vec4 u_color;

layout (location = 0) out vec4 outColor;

void main() {
    outColor = u_color;
}
`;

export function createLineProgram(): ShaderProgram {
    return new ShaderProgram(LINE_PROGRAM, {
        uniforms: {
            u_grid: "sampler2d",
            u_gridCells: "float",
            u_uvScale: "float",
            u_uvOffset: "vec2",
            u_margin: "float",
            u_centerRTE: "vec3",
            viewMatrix: "mat4",
            projectionMatrix: "mat4",
            viewport: "vec2",
            u_halfWidth: "float",
            u_edge: "float",
            u_dashScale: "float",
            u_depthBias: "float",
            u_depthMin: "float",
            u_invRadii: "vec3",
            u_eyeSphere: "vec3",
            u_eyeHorizon: "float",
            u_up: "vec3",
            u_fade: "vec3",
            u_color: "vec4",
            u_thin: "float",
            u_dash: "vec2"
        },
        attributes: {
            a_pos: "vec2",
            a_ext: "vec4",
            a_dist: "float"
        },
        vertexShader: LINE_VERT,
        fragmentShader: LINE_FRAG
    });
}

export function createFillProgram(): ShaderProgram {
    return new ShaderProgram(FILL_PROGRAM, {
        uniforms: {
            u_scale: "float",
            u_offset: "vec2",
            u_size: "float",
            u_color: "vec4"
        },
        attributes: {
            a_pos: "vec2"
        },
        vertexShader: FILL_VERT,
        fragmentShader: FILL_FRAG
    });
}
