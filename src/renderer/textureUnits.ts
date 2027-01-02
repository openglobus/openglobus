/** Max projectors per forward draw call, MAX_PROJECTORS in projectors.glsl. */
export const MAX_FORWARD_PROJECTORS = 8;

/** Max image/video sources per forward draw call, PROJECTOR_MAX_SOURCES in projectors.glsl. */
export const MAX_FORWARD_PROJECTOR_SOURCES = 3;

// Projectors take start (depth array) .. start + MAX_FORWARD_PROJECTOR_SOURCES (image/video sources),
// so the projector block must end below the shadow start.
export const DEFAULT_PROJECTOR_TEXTURE_UNIT_START = 6;
export const DEFAULT_SHADOW_TEXTURE_UNIT_START = 10;

// Table of parts of a geo object batch, only the vertex shader reads it.
export const PARTS_TABLE_TEXTURE_UNIT = 11;

// Terrain forward shaders use 15 of the 16 fragment texture units (the WebGL2 minimum): SLICE_SIZE layers
// and 6 others, projector depth array and MAX_FORWARD_PROJECTOR_SOURCES sources, shadow.
// MAX_FORWARD_PROJECTOR_SOURCES can grow by one without freeing a unit here.
export const TERRAIN_PROJECTOR_TEXTURE_UNIT_OFFSET = 6;
export const TERRAIN_SHADOW_TEXTURE_UNIT_OFFSET = 10;
