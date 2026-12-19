import type { IMVTDecodedGeometryLayer } from "../tile/decodeMVTFeatures";
import type { IRuleDraw } from "./ruleDraws";

/**
 * What is drawn of a vector tile on the terrain.
 */
export interface ITileDrape {
    /** Draws of the fill and of the line rules for the meshes of the tile. */
    fills: IRuleDraw[];
    lines: IRuleDraw[];
    /** GL buffers of the meshes, made when the tile is first drawn. */
    vertexBuffers: Map<IMVTDecodedGeometryLayer, WebGLBuffer> | null;
    indexBuffers: Map<Uint32Array, WebGLBuffer> | null;
    /** Last frame the tile was drawn. */
    usedFrame: number;
}

/**
 * Returns the GL buffer with the vertices of the mesh.
 */
export function getVertexBuffer(
    gl: WebGL2RenderingContext,
    drape: ITileDrape,
    layer: IMVTDecodedGeometryLayer
): WebGLBuffer {
    if (!drape.vertexBuffers) {
        drape.vertexBuffers = new Map();
    }
    let buffer = drape.vertexBuffers.get(layer);
    if (!buffer) {
        buffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, layer.vertices, gl.STATIC_DRAW);
        drape.vertexBuffers.set(layer, buffer);
    }
    return buffer;
}

/**
 * Returns the GL buffer with the triangles of a rule. Rules that take the same features share it.
 */
export function getIndexBuffer(gl: WebGL2RenderingContext, drape: ITileDrape, indexes: Uint32Array): WebGLBuffer {
    if (!drape.indexBuffers) {
        drape.indexBuffers = new Map();
    }
    let buffer = drape.indexBuffers.get(indexes);
    if (!buffer) {
        buffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexes, gl.STATIC_DRAW);
        drape.indexBuffers.set(indexes, buffer);
    }
    return buffer;
}

/**
 * Deletes the GL buffers of a tile, they are made again when the tile is drawn.
 */
export function releaseTileBuffers(gl: WebGL2RenderingContext | null | undefined, drape: ITileDrape) {
    if (gl) {
        drape.vertexBuffers?.forEach((b) => gl.deleteBuffer(b));
        drape.indexBuffers?.forEach((b) => gl.deleteBuffer(b));
    }
    drape.vertexBuffers = null;
    drape.indexBuffers = null;
}
