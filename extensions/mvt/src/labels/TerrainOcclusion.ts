import { Framebuffer } from "@openglobus/og";
import type { Planet, PlanetCamera, Renderer } from "@openglobus/og";

/**
 * Labels behind the terrain: a mountain between the camera and a town hides the name of the town.
 *
 * The engine draws the depth of the terrain in every frame into a small frame buffer, the camera takes
 * its distances to the ground from it. Here the buffer is read back while the view or the terrain changes,
 * together with the camera it was drawn by. A label point is projected by that camera, and how far it is
 * is compared with how far the terrain drawn at its pixel is. So the answer is the one of the frame
 * the depth is of, a few frames old, whatever the camera does meanwhile.
 */

// The terrain in front of a label point hides it when it is closer to the camera than the point by this part
// of the distance. The label point is on the terrain itself: the terrain drawn at its pixel is about as far
// as the point is, a bit closer or farther by the pixel size and by the level of detail of the terrain.
const HIDE_TOLERANCE = 0.02;

// A hidden label is shown again from a smaller difference, so it doesn't blink at the edge
const SHOW_TOLERANCE = 0.01;

// A label whose point is a bit out of the screen is seen there in part: its text comes into the screen
// from the side, and a name over its dot from below. Such a point is tested by the nearest pixel of the frame,
// this far out of it, parts of the frame size: it is seen when the terrain there is about as far as the point,
// so it is the same ground. On even ground the depth is the same along a row of the screen and grows upwards,
// so a point over the frame can't be tested by the row under it.
const EDGE_X = 0.08;
const EDGE_BOTTOM = 0.06;

/** The terrain doesn't hide the point. */
export const OCCLUSION_SEEN = 0;

/** The terrain hides the point. */
export const OCCLUSION_HIDDEN = 1;

/** The point is out of the frame the depth is of: it has come to the screen since. */
export const OCCLUSION_UNKNOWN = -1;

// Terrain closer than the point by less than this part of the distance may be the ground the point is on,
// drawn a bit higher than the point is while the level of detail of the terrain changes. The pixels around
// tell then. Terrain that is closer than that is in front of the point, whatever is around.
const NEAR_TOLERANCE = 0.1;

// Ground seen along its surface, as near the horizon: the depth changes a lot from a pixel to the next one there,
// and the ground of the point may be that much closer in its pixel. The part of the distance is this many times
// the change in a pixel on even ground.
const NEAR_PIXELS = 2;

// Pixels of the depth around the one of the label point: the point is seen when the terrain is far enough
// in any of them. A point a bit under the drawn surface is hidden by the ground a pixel or two under it
// on the screen.
const TAPS = [0, 1, -1, 0, 1, 0, 0, -1, -1, 1, 1, 1, -1, -1, 1, -1, 0, 2];

// The terrain at the edge of the frame is the ground of a point out of the frame when it is about as far:
// not farther than the point by more than this part of the distance. Under the frame the ground is closer
// than in its last row.
const EDGE_TOLERANCE = 0.25;

/**
 * Camera a depth was drawn by.
 */
export interface IDepthCamera {
    eyeX: number;
    eyeY: number;
    eyeZ: number;
    /** View matrix, its rotation is used: the points are taken from the eye. */
    view: Float64Array;
    /** Projection matrix of the nearest frustum, x and y on the screen are the same in all of them. */
    projection: Float64Array;
    /** What the depth is made of in the projection of every frustum: its elements 10, 11, 14 and 15. */
    frustums: Float64Array;
    frustumCount: number;
    /** The depth is the z of the clip space, from 0 to 1. Otherwise that z is from -1 to 1. */
    zeroToOne: boolean;
}

export function createDepthCamera(): IDepthCamera {
    return {
        eyeX: 0,
        eyeY: 0,
        eyeZ: 0,
        view: new Float64Array(16),
        projection: new Float64Array(16),
        frustums: new Float64Array(16),
        frustumCount: 0,
        zeroToOne: false
    };
}

/**
 * Writes down the camera of the frame.
 * @param {PlanetCamera} cam - Camera.
 * @param {IDepthCamera} out - Result.
 */
export function captureDepthCamera(cam: PlanetCamera, out: IDepthCamera) {
    const frustums = cam.frustums;

    out.eyeX = cam.eye.x;
    out.eyeY = cam.eye.y;
    out.eyeZ = cam.eye.z;
    out.view.set(cam.getViewMatrix());
    out.projection.set(frustums[0].projectionMatrix._m);
    out.zeroToOne = cam.depthZeroToOne;

    if (out.frustums.length < frustums.length * 4) {
        out.frustums = new Float64Array(frustums.length * 4);
    }

    for (let i = 0; i < frustums.length; i++) {
        const m = frustums[i].projectionMatrix._m;
        out.frustums[i * 4] = m[10];
        out.frustums[i * 4 + 1] = m[11];
        out.frustums[i * 4 + 2] = m[14];
        out.frustums[i * 4 + 3] = m[15];
    }

    out.frustumCount = frustums.length;
}

/**
 * Depth of the terrain in a frame, as the engine packs it for reading: three bytes of the depth
 * and the frustum it is of in every pixel, rows from the bottom of the screen.
 * @class
 */
export class TerrainDepth {
    public data: Uint8Array | null;

    public width: number;

    public height: number;

    public camera: IDepthCamera;

    constructor() {
        this.data = null;
        this.width = 0;
        this.height = 0;
        this.camera = createDepthCamera();
    }

    /**
     * Sets the depth of a frame.
     * @public
     * @param {Uint8Array} data - Packed depth, four bytes a pixel.
     * @param {number} width - Pixels in a row.
     * @param {number} height - Rows.
     * @param {IDepthCamera} camera - Camera the depth was drawn by.
     */
    public set(data: Uint8Array, width: number, height: number, camera: IDepthCamera) {
        this.data = data;
        this.width = width;
        this.height = height;
        this.camera = camera;
    }

    public clear() {
        this.data = null;
    }

    /**
     * Returns how far the terrain drawn in a pixel is from the camera, along its view direction, meters.
     * @public
     * @param {number} px - Pixel in the row.
     * @param {number} py - Row, from the bottom.
     * @returns {number} - Infinity for the sky, and out of the frame.
     */
    public getDistance(px: number, py: number): number {
        const data = this.data;

        if (!data || px < 0 || py < 0 || px >= this.width || py >= this.height) {
            return Infinity;
        }

        const i = (py * this.width + px) * 4;
        const c = this.camera;

        // See Camera.frustumColorIndex of the engine, nothing is drawn where it is zero
        const frustum = Math.round(data[i + 3] / 10) - 1;

        if (frustum < 0 || frustum >= c.frustumCount) {
            return Infinity;
        }

        const depth = (data[i] * 65536 + data[i + 1] * 256 + data[i + 2]) / 16777216;
        const ndc = c.zeroToOne ? depth : depth * 2 - 1;

        // ndc = (m10 * z + m14) / (m11 * z + m15), z of the view space: negative in front of the camera
        const f = frustum * 4,
            m = c.frustums;
        const den = ndc * m[f + 1] - m[f];

        if (den === 0) {
            return Infinity;
        }

        const distance = (ndc * m[f + 3] - m[f + 2]) / den;

        return distance > 0 ? distance : Infinity;
    }

    /**
     * Tells whether the terrain hides a point from the camera of the depth.
     * @public
     * @param {number} x - Point, world coordinates.
     * @param {number} y -
     * @param {number} z -
     * @param {boolean} [hidden=false] - The point was hidden the last time. It stays so while it is seen
     * just about.
     * @returns {number} - OCCLUSION_SEEN, OCCLUSION_HIDDEN, or OCCLUSION_UNKNOWN for a point out of the frame
     * of the depth. Without a depth every point is seen.
     */
    public getOcclusion(x: number, y: number, z: number, hidden: boolean = false): number {
        if (!this.data) {
            return OCCLUSION_SEEN;
        }

        const c = this.camera,
            v = c.view,
            p = c.projection;

        const dx = x - c.eyeX,
            dy = y - c.eyeY,
            dz = z - c.eyeZ;

        const xv = v[0] * dx + v[4] * dy + v[8] * dz,
            yv = v[1] * dx + v[5] * dy + v[9] * dz,
            zv = v[2] * dx + v[6] * dy + v[10] * dz;

        const w = p[3] * xv + p[7] * yv + p[11] * zv + p[15];

        // Behind the camera
        if (w <= 0 || zv >= 0) {
            return OCCLUSION_UNKNOWN;
        }

        const width = this.width,
            height = this.height;

        const px = Math.floor((0.5 + (0.5 * (p[0] * xv + p[4] * yv + p[8] * zv + p[12])) / w) * width),
            py = Math.floor((0.5 + (0.5 * (p[1] * xv + p[5] * yv + p[9] * zv + p[13])) / w) * height);

        if (px < -EDGE_X * width || px >= (1 + EDGE_X) * width || py < -EDGE_BOTTOM * height || py >= height) {
            return OCCLUSION_UNKNOWN;
        }

        const distance = -zv;

        // Out of the frame, by its edge
        if (px < 0 || px >= width || py < 0) {
            const edge = this.getDistance(Math.max(0, Math.min(width - 1, px)), Math.max(0, py));
            return edge >= distance * (1 - NEAR_TOLERANCE) && edge <= distance * (1 + EDGE_TOLERANCE)
                ? OCCLUSION_SEEN
                : OCCLUSION_HIDDEN;
        }

        const limit = distance * (1 - (hidden ? SHOW_TOLERANCE : HIDE_TOLERANCE));
        const terrain = this.getDistance(px, py);

        if (terrain >= limit) {
            return OCCLUSION_SEEN;
        }

        // How steep the camera looks at the ground of the point, the planet taken as a ball: the sine of the angle.
        // A pixel is 2 / (height * p[5]) radians high.
        const sin = -(dx * x + dy * y + dz * z) / Math.sqrt((x * x + y * y + z * z) * (dx * dx + dy * dy + dz * dz));
        const near =
            sin > 0
                ? Math.max(
                      NEAR_TOLERANCE,
                      (NEAR_PIXELS * 2 * Math.sqrt(Math.max(0, 1 - sin * sin))) / (height * p[5] * sin)
                  )
                : 1;

        if (terrain < distance * (1 - near)) {
            return OCCLUSION_HIDDEN;
        }

        for (let i = 0; i < TAPS.length; i += 2) {
            if (this.getDistance(px + TAPS[i], py + TAPS[i + 1]) >= limit) {
                return OCCLUSION_SEEN;
            }
        }

        return OCCLUSION_HIDDEN;
    }
}

/**
 * Reads the depth of the terrain the engine has drawn, for hiding the labels behind the terrain.
 * @class
 */
export class TerrainOcclusion {
    /**
     * The depth read last.
     * @public
     * @type {TerrainDepth}
     */
    public readonly depth: TerrainDepth;

    /**
     * Grows when a new depth has been read.
     * @public
     * @type {number}
     */
    public stamp: number;

    protected _renderer: Renderer | null;

    protected _planet: Planet | null;

    protected _framebuffer: Framebuffer | null;

    /** The depth is to be read after the frame. */
    protected _wanted: boolean;

    protected _reading: boolean;

    /** Camera of the depth that is being read, it becomes the camera of the depth when the read is done. */
    protected _camera: IDepthCamera;

    // The renderer events tell handlers apart by the function, so every layer has its own
    protected _onPostDraw: () => void;

    constructor() {
        this.depth = new TerrainDepth();
        this.stamp = 0;

        this._renderer = null;
        this._planet = null;
        this._framebuffer = null;
        this._wanted = false;
        this._reading = false;
        this._camera = createDepthCamera();

        this._onPostDraw = () => this._read();
    }

    public get isAttached(): boolean {
        return this._renderer !== null;
    }

    /**
     * A depth is being read: the answer comes in a few frames.
     * @public
     * @type {boolean}
     */
    public get isReading(): boolean {
        return this._reading;
    }

    /**
     * Starts reading with the planet renderer. The renderer has to be initialized.
     * @public
     * @param {Planet} planet - Planet of the layer.
     */
    public attach(planet: Planet) {
        const renderer = planet.renderer;

        if (this._renderer || !renderer || !renderer.handler.gl) {
            return;
        }

        this._renderer = renderer;
        this._planet = planet;

        // The depth of a frame is whole when the frame is drawn
        renderer.events.on("postdraw", this._onPostDraw, this);
    }

    /**
     * Stops reading and frees the frame buffer.
     * @public
     */
    public detach() {
        const renderer = this._renderer;

        if (!renderer) {
            return;
        }

        renderer.events.off("postdraw", this._onPostDraw);

        if (this._framebuffer) {
            this._framebuffer.destroy();
            this._framebuffer = null;
        }

        this.depth.clear();

        this._renderer = null;
        this._planet = null;
        this._wanted = false;
        this._reading = false;
    }

    /**
     * Asks for the depth of the current frame. It is read when the frame is drawn, unless a depth
     * is being read.
     * @public
     */
    public request() {
        this._wanted = true;
    }

    protected _read() {
        const r = this._renderer,
            planet = this._planet;

        if (!r || !planet || !this._wanted || this._reading) {
            return;
        }

        const h = r.handler,
            gl = h.gl,
            source = r.depthFramebuffer,
            program = h.programs.depthPack,
            corners = r.screenFramePositionBuffer;

        if (!gl || !source || !program || !corners) {
            return;
        }

        this._wanted = false;

        const cam = planet.camera;

        // The frame buffer of the engine keeps the depth in half floats. The depth of the reverse projection,
        // the default one of the planet camera, is exact enough in them, and so is the one of a camera without
        // perspective. The classic perspective has most of its depth close to one, where it is rounded too much
        // to tell what is in front.
        if (!cam.reverseDepthActive && !cam.isOrthographic) {
            this.depth.clear();
            return;
        }

        let fb = this._framebuffer;

        if (!fb || fb.width !== source.width || fb.height !== source.height) {
            if (fb) {
                fb.destroy();
                this.depth.clear();
            }

            fb = this._framebuffer = new Framebuffer(h, {
                width: source.width,
                height: source.height,
                targets: [{ internalFormat: "RGBA8", readAsync: true }],
                useDepth: false
            });

            fb.init();
        }

        const camera = this._camera;

        captureDepthCamera(cam, camera);

        // The depth and the frustum of every pixel in four bytes, as the engine packs them for its own reading
        fb.activate();

        gl.disable(gl.BLEND);

        program.activate();

        gl.bindBuffer(gl.ARRAY_BUFFER, corners);
        gl.vertexAttribPointer(program.attributes.corners, 2, gl.FLOAT, false, 0, 0);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source.textures[0]);
        gl.uniform1i(program.uniforms.frustumTexture, 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, source.textures[1]);
        gl.uniform1i(program.uniforms.depthTexture, 1);

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.enable(gl.BLEND);

        fb.deactivate();

        this._reading = true;

        const target = fb;

        // The pixels come when the video card is done with them, the frames go on meanwhile
        target.readPixelBuffersAsync(() => {
            // Detached, or the frame buffer was made again meanwhile
            if (this._framebuffer !== target || this._renderer !== r) {
                return;
            }

            this._reading = false;

            const data = target.pixelBuffers[0] && target.pixelBuffers[0].data;

            if (!data) {
                return;
            }

            // The camera of the depth before is free now, the next read takes it
            this._camera = this.depth.camera;
            this.depth.set(data as Uint8Array, target.width, target.height, camera);
            this.stamp++;

            r.requestRedraw();
        });
    }
}
