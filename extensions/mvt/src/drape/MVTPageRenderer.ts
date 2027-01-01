import { Framebuffer } from "@openglobus/og";
import type { Renderer } from "@openglobus/og";
import { parseColor } from "../labels/label";
import { evaluateZoomValue } from "../labels/styleValue";
import type { MVTZoomValue } from "../labels/types";
import { FILL_VERTEX_BYTES, GEOMETRY_EXTENT, maskHasBox } from "../tile/geometry";
import { createFillProgram, FILL_PROGRAM } from "./shaders";
import { getIndexBuffer, getVertexBuffer } from "./tileBuffers";
import type { ITileDrape } from "./tileBuffers";
import type { IMVTFillRule } from "./types";

/**
 * Rule with its values parsed.
 */
interface IResolvedRule {
    minZoom: number;
    maxZoom: number;
    /** Linear color, not premultiplied. */
    r: number;
    g: number;
    b: number;
    a: number;
    opacity: MVTZoomValue | undefined;
}

const NO_PROPERTIES = {};

function toLinear(byte: number): number {
    return Math.pow(byte / 255, 2.2);
}

function resolveRule(rule: IMVTFillRule): IResolvedRule {
    const c = parseColor(rule.color, "#ffffff");
    return {
        minZoom: rule.minZoom ?? -Infinity,
        maxZoom: rule.maxZoom ?? Infinity,
        r: toLinear(c[0]),
        g: toLinear(c[1]),
        b: toLinear(c[2]),
        a: c[3] / 255,
        opacity: rule.opacity
    };
}

/**
 * Draws polygons of vector tiles into pages, the textures of terrain tiles. A polygon covers the terrain
 * between its points, so it is a part of the terrain picture. Lines are drawn another way, on the screen,
 * see MVTLineRenderer.
 *
 * drawPage draws into what is bound: the framebuffer, the viewport and the clearing are of its caller.
 * Here the caller is renderToTexture with a texture per terrain tile. A render target shared by the
 * terrain tiles would set the rectangle of the page in it and call drawPage the same way.
 * @class
 */
export class MVTPageRenderer {
    /**
     * Makes mipmaps of the pages. A page smaller on the screen than its texture doesn't flicker with them,
     * and is a bit softer.
     * @public
     * @type {boolean}
     */
    public mipmaps: boolean;

    protected _renderer: Renderer | null;

    protected _framebuffer: Framebuffer | null;

    protected _framebufferSize: number;

    protected _fillRules: IResolvedRule[];

    /** Textures drawn since begin, their mipmaps are made in end. */
    protected _drawn: WebGLTexture[];

    constructor() {
        this.mipmaps = true;
        this._renderer = null;
        this._framebuffer = null;
        this._framebufferSize = 0;
        this._fillRules = [];
        this._drawn = [];
    }

    public get isAttached(): boolean {
        return this._renderer !== null;
    }

    /**
     * Sets the rules the pages are drawn with. The draws of a tile refer to them by index.
     * @public
     */
    public setRules(fills: IMVTFillRule[]) {
        this._fillRules = fills.map(resolveRule);
    }

    /**
     * Makes the programs and the framebuffer. The renderer has to be initialized.
     * @public
     */
    public attach(renderer: Renderer) {
        if (this._renderer || !renderer.handler.gl) {
            return;
        }

        const h = renderer.handler;

        // The program is shared by the layers
        if (!h.programs[FILL_PROGRAM]) {
            h.addProgram(createFillProgram());
        }

        this._renderer = renderer;
        this._framebufferSize = 256;
        this._framebuffer = new Framebuffer(h, { width: 256, height: 256, useDepth: false });
        this._framebuffer.init();
    }

    /**
     * Frees the framebuffer.
     * @public
     */
    public detach() {
        if (this._framebuffer) {
            this._framebuffer.destroy();
            this._framebuffer = null;
        }
        this._renderer = null;
        this._drawn.length = 0;
    }

    /**
     * Creates the texture of a page.
     * @public
     * @param {number} size - Page size, pixels.
     * @returns {WebGLTexture | null} -
     */
    public createTexture(size: number): WebGLTexture | null {
        const gl = this._renderer!.handler.gl!;
        const texture = gl.createTexture();

        gl.bindTexture(gl.TEXTURE_2D, texture);
        // Linear colors are kept as sRGB, as the imagery is: more shades in the dark
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);

        return texture;
    }

    /**
     * Whether a rule draws something of the tile in the page.
     * @public
     * @param {ITileDrape} drape - Draws of the tile.
     * @param {number} tileZ - Vector tile zoom and indexes.
     * @param {number} tileX -
     * @param {number} tileY -
     * @param {number} pageZ - Terrain tile zoom and indexes.
     * @param {number} pageX -
     * @param {number} pageY -
     * @param {number} styleZoom - Zoom the rules are evaluated at.
     * @returns {boolean} -
     */
    public hasGeometry(
        drape: ITileDrape,
        tileZ: number,
        tileX: number,
        tileY: number,
        pageZ: number,
        pageX: number,
        pageY: number,
        styleZoom: number
    ): boolean {
        const s = Math.pow(2, pageZ - tileZ);

        // The page in the mesh coordinates of the tile
        const size = GEOMETRY_EXTENT / s,
            x = (pageX / s - tileX) * GEOMETRY_EXTENT,
            y = (pageY / s - tileY) * GEOMETRY_EXTENT;

        for (let i = 0; i < drape.fills.length; i++) {
            const d = drape.fills[i],
                rule = this._fillRules[d.rule];
            if (rule && styleZoom >= rule.minZoom && styleZoom < rule.maxZoom) {
                if (maskHasBox(d.mask, x, y, x + size, y + size)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Sets the GL state of the pages drawing and binds the framebuffer.
     * @public
     */
    public begin() {
        const r = this._renderer!,
            gl = r.handler.gl!;

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        // Premultiplied colors
        r.enableBlendOneSrcAlpha();

        this._framebuffer!.activate();
        this._drawn.length = 0;
    }

    /**
     * Gives the GL state back to the engine and makes the mipmaps of the drawn pages.
     * @public
     */
    public end() {
        const r = this._renderer!,
            gl = r.handler.gl!;

        this._framebuffer!.deactivate();

        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

        // A page far away or seen at an angle is smaller on the screen than its texture
        for (let i = 0; i < this._drawn.length; i++) {
            gl.bindTexture(gl.TEXTURE_2D, this._drawn[i]);
            if (this.mipmaps) {
                gl.generateMipmap(gl.TEXTURE_2D);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
            } else {
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            }
        }

        gl.bindTexture(gl.TEXTURE_2D, null);

        this._drawn.length = 0;

        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        r.enableBlendDefault();
    }

    /**
     * Draws a page into the texture. To be called between begin and end.
     * @public
     * @param {WebGLTexture} texture - Page texture, pixelSize wide.
     * @returns {number} - Draw calls made.
     */
    public renderToTexture(
        texture: WebGLTexture,
        drape: ITileDrape,
        tileZ: number,
        tileX: number,
        tileY: number,
        pageZ: number,
        pageX: number,
        pageY: number,
        pixelSize: number,
        styleZoom: number
    ): number {
        const gl = this._renderer!.handler.gl!,
            f = this._framebuffer!;

        if (this._framebufferSize !== pixelSize) {
            this._framebufferSize = pixelSize;
            f.setSize(pixelSize, pixelSize);
        }

        f.bindOutputTexture(texture);

        gl.viewport(0, 0, pixelSize, pixelSize);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        this._drawn.push(texture);

        return this.drawPage(gl, drape, tileZ, tileX, tileY, pageZ, pageX, pageY, pixelSize, styleZoom);
    }

    /**
     * Draws the polygons of the tile into the page that is bound, in the order of their rules.
     * The viewport is the page, it is cleared by the caller.
     * @public
     * @param {WebGL2RenderingContext} gl - WebGL context.
     * @param {ITileDrape} drape - Draws of the vector tile.
     * @param {number} tileZ - Vector tile zoom and indexes.
     * @param {number} tileX -
     * @param {number} tileY -
     * @param {number} pageZ - Terrain tile zoom and indexes. The page is the tile or a part of it.
     * @param {number} pageX -
     * @param {number} pageY -
     * @param {number} pixelSize - Page size, pixels.
     * @param {number} styleZoom - Zoom the rules are evaluated at.
     * @returns {number} - Draw calls made.
     */
    public drawPage(
        gl: WebGL2RenderingContext,
        drape: ITileDrape,
        tileZ: number,
        tileX: number,
        tileY: number,
        pageZ: number,
        pageX: number,
        pageY: number,
        pixelSize: number,
        styleZoom: number
    ): number {
        const programs = this._renderer!.handler.programs;

        // Mesh coordinates to the page pixels
        const s = Math.pow(2, pageZ - tileZ);
        const scale = (pixelSize * s) / GEOMETRY_EXTENT,
            offsetX = (tileX * s - pageX) * pixelSize,
            offsetY = (tileY * s - pageY) * pixelSize;

        let draws = 0,
            program = null;

        for (let i = 0; i < drape.fills.length; i++) {
            const d = drape.fills[i],
                rule = this._fillRules[d.rule];

            if (!rule || styleZoom < rule.minZoom || styleZoom >= rule.maxZoom) {
                continue;
            }

            const alpha = rule.a * evaluateZoomValue(rule.opacity, NO_PROPERTIES, styleZoom, 1);

            if (!(alpha > 0)) {
                continue;
            }

            if (!program) {
                program = programs[FILL_PROGRAM];
                program.activate();
                gl.uniform1f(program.uniforms.u_scale, scale);
                gl.uniform2f(program.uniforms.u_offset, offsetX, offsetY);
                gl.uniform1f(program.uniforms.u_size, pixelSize);
            }

            gl.uniform4f(program.uniforms.u_color, rule.r * alpha, rule.g * alpha, rule.b * alpha, alpha);

            gl.bindBuffer(gl.ARRAY_BUFFER, getVertexBuffer(gl, drape, d.layer));
            gl.vertexAttribPointer(program.attributes.a_pos, 2, gl.SHORT, false, FILL_VERTEX_BYTES, 0);

            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, getIndexBuffer(gl, drape, d.indexes));
            gl.drawElements(gl.TRIANGLES, d.indexes.length, gl.UNSIGNED_INT, 0);

            draws++;
        }

        return draws;
    }
}
