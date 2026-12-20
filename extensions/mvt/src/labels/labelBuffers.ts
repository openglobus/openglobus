import { getLabelLayout, getLabelTextBox } from "./label";
import type { ILabelLayout, ILabelState } from "./label";
import { getJustify, getLineShift } from "./shaping";

/**
 * Instance layout of the labels program, one instance is a glyph or a dot.
 *
 * Static buffer, 24 floats:
 *   0  a_posHigh  3 floats  label point, high part
 *   3  a_posLow   3 floats  label point, low part
 *   6  a_plane    4 floats  glyph quad from the label point, em: left, top, width, height
 *   10 a_uv       4 floats  atlas u0, v top, u1, v bottom
 *   14 a_offset   4 floats  pixel offset x, y; font index, -1 for a dot; baseline y, em, or dot radius
 *   18 a_style    4 floats  halo width, halo blur (dot: ring width); stroke growth; italic shear
 *   22 a_color    4 bytes   fill color
 *   23 a_halo     4 bytes   halo or ring color
 *
 * Dynamic buffer, 5 floats: font size in pixels, opacity; then the place of the glyph of a label along
 * a line: x, y of its center from the label point, pixels, and its angle. It is all that changes while
 * the labels fade, the zoom changes or the camera moves.
 *
 * A glyph of a label along a line has its quad (a_plane) from its own center on the line,
 * and is turned around it.
 */
export const STATIC_FLOATS = 24;
export const STATIC_STRIDE = STATIC_FLOATS * 4;
export const DYNAMIC_FLOATS = 5;
export const DYNAMIC_STRIDE = DYNAMIC_FLOATS * 4;
/** Bytes to the glyph place in a dynamic instance. */
export const OFFSET_TURN = 8;

export const OFFSET_POS_HIGH = 0;
export const OFFSET_POS_LOW = 12;
export const OFFSET_PLANE = 24;
export const OFFSET_UV = 40;
export const OFFSET_OFFSET = 56;
export const OFFSET_STYLE = 72;
export const OFFSET_COLOR = 88;
export const OFFSET_HALO = 92;

/**
 * Picking instance, one per label: point high and low, box in pixels, picking color. 13 floats.
 */
export const PICKING_FLOATS = 13;
export const PICKING_STRIDE = PICKING_FLOATS * 4;

const _layout: ILabelLayout = { originX: 0, originY: 0, offsetX: 0, offsetY: 0 };
const _box = [0, 0, 0, 0];

// The value rounded towards zero to a multiple of 65536 is exact in a 32-bit float,
// the engine splits the camera position the same way
function getHigh(value: number): number {
    return Math.trunc(value / 65536.0) * 65536.0;
}

function getInstanceCount(state: ILabelState): number {
    const label = state.label,
        shaped = label.shaped;
    // A label along a line has no dot
    return (shaped ? shaped.count : 0) + (!label.line && state.dot && label.style.dot ? 1 : 0);
}

/**
 * Typed arrays of the drawn labels for the label renderer.
 * @class
 */
export class LabelBuffers {
    /** Instances count. */
    public count: number;

    public staticData: ArrayBuffer;

    public dynamicData: Float32Array;

    /** Labels of the picking buffer. */
    public pickingCount: number;

    public pickingData: Float32Array;

    protected _f32: Float32Array;

    protected _u8: Uint8Array;

    /** States in the buffers, in the packed order. */
    protected _states: ILabelState[];

    constructor() {
        this.count = 0;
        this.staticData = new ArrayBuffer(0);
        this.dynamicData = new Float32Array(0);
        this.pickingCount = 0;
        this.pickingData = new Float32Array(0);
        this._f32 = new Float32Array(this.staticData);
        this._u8 = new Uint8Array(this.staticData);
        this._states = [];
    }

    public get states(): ILabelState[] {
        return this._states;
    }

    protected _reserve(count: number) {
        if (count * STATIC_STRIDE > this.staticData.byteLength) {
            // Grows in steps, the labels count changes all the time
            const capacity = Math.max(256, Math.ceil(count * 1.5));
            this.staticData = new ArrayBuffer(capacity * STATIC_STRIDE);
            this._f32 = new Float32Array(this.staticData);
            this._u8 = new Uint8Array(this.staticData);
            this.dynamicData = new Float32Array(capacity * DYNAMIC_FLOATS);
        }
    }

    /**
     * Packs the labels. The labels have to be shaped, a label without the shaped text is skipped.
     * @public
     * @param {ILabelState[]} states - Drawn labels.
     */
    public pack(states: ILabelState[]) {
        this._states = states.filter((s) => s.label.shaped && (!s.label.line || s.label.line.glyphs));

        let count = 0;
        for (let i = 0; i < this._states.length; i++) {
            count += getInstanceCount(this._states[i]);
        }

        this._reserve(count);
        this.count = count;

        const f = this._f32,
            u8 = this._u8;

        let k = 0;

        for (let i = 0; i < this._states.length; i++) {
            const state = this._states[i],
                label = state.label,
                style = label.style,
                shaped = label.shaped!;

            const xh = getHigh(label.x),
                yh = getHigh(label.y),
                zh = getHigh(label.z);

            const xl = label.x - xh,
                yl = label.y - yh,
                zl = label.z - zh;

            const g = shaped.glyphs;

            // Along a line: every glyph is on its own
            if (label.line) {
                const lg = label.line.glyphs!,
                    planes = lg.planes;

                for (let j = 0; j < shaped.count; j++) {
                    const o = k * STATIC_FLOATS,
                        q = j * 8;

                    f[o] = xh;
                    f[o + 1] = yh;
                    f[o + 2] = zh;
                    f[o + 3] = xl;
                    f[o + 4] = yl;
                    f[o + 5] = zl;

                    f[o + 6] = planes[j * 4];
                    f[o + 7] = planes[j * 4 + 1];
                    f[o + 8] = planes[j * 4 + 2];
                    f[o + 9] = planes[j * 4 + 3];

                    f[o + 10] = g[q + 4];
                    f[o + 11] = g[q + 5];
                    f[o + 12] = g[q + 6];
                    f[o + 13] = g[q + 7];

                    f[o + 14] = 0;
                    f[o + 15] = 0;
                    f[o + 16] = label.fontIndex;
                    f[o + 17] = -lg.centerY;

                    f[o + 18] = style.haloWidth;
                    f[o + 19] = style.haloBlur;
                    f[o + 20] = label.weightBias;
                    f[o + 21] = style.skew;

                    u8.set(style.color, o * 4 + OFFSET_COLOR);
                    u8.set(style.haloColor, o * 4 + OFFSET_HALO);

                    k++;
                }

                continue;
            }

            const hasDot = state.dot && !!style.dot;

            getLabelLayout(label, state.anchor, hasDot, _layout);

            const justify = getJustify(style.justify, state.anchor);

            // The dot first, so the text of the label is drawn over it
            if (hasDot) {
                const dot = style.dot!;
                const o = k * STATIC_FLOATS;
                f[o] = xh;
                f[o + 1] = yh;
                f[o + 2] = zh;
                f[o + 3] = xl;
                f[o + 4] = yl;
                f[o + 5] = zl;
                f.fill(0, o + 6, o + 14);
                f[o + 14] = 0;
                f[o + 15] = 0;
                f[o + 16] = -1;
                f[o + 17] = dot.radius;
                f[o + 18] = dot.ringWidth;
                f[o + 19] = 0;
                f[o + 20] = 0;
                f[o + 21] = 0;
                u8.set(dot.color, o * 4 + OFFSET_COLOR);
                u8.set(dot.ringColor, o * 4 + OFFSET_HALO);
                k++;
            }

            for (let j = 0; j < shaped.count; j++) {
                const o = k * STATIC_FLOATS,
                    q = j * 8,
                    line = shaped.line[j];

                f[o] = xh;
                f[o + 1] = yh;
                f[o + 2] = zh;
                f[o + 3] = xl;
                f[o + 4] = yl;
                f[o + 5] = zl;

                f[o + 6] = _layout.originX + getLineShift(shaped, line, justify) + g[q];
                f[o + 7] = _layout.originY + g[q + 1];
                f[o + 8] = g[q + 2];
                f[o + 9] = g[q + 3];

                f[o + 10] = g[q + 4];
                f[o + 11] = g[q + 5];
                f[o + 12] = g[q + 6];
                f[o + 13] = g[q + 7];

                f[o + 14] = _layout.offsetX;
                f[o + 15] = _layout.offsetY;
                f[o + 16] = label.fontIndex;
                f[o + 17] = _layout.originY - line * shaped.lineHeight;

                f[o + 18] = style.haloWidth;
                f[o + 19] = style.haloBlur;
                f[o + 20] = label.weightBias;
                f[o + 21] = style.skew;

                u8.set(style.color, o * 4 + OFFSET_COLOR);
                u8.set(style.haloColor, o * 4 + OFFSET_HALO);

                k++;
            }
        }

        this.packDynamic();
    }

    /**
     * Writes sizes and opacities of the packed labels, and the glyph places of the labels along lines.
     * @public
     */
    public packDynamic() {
        const d = this.dynamicData;
        let k = 0;

        for (let i = 0; i < this._states.length; i++) {
            const state = this._states[i],
                label = state.label;

            const opacity = state.fade * label.opacity;
            const n = label.shaped!.count;

            if (label.line) {
                const g = state.glyphs;

                // Not drawn in a frame its line has no place for it
                const visible = state.fits && g && g.length >= n * 3 ? opacity : 0;

                for (let j = 0; j < n; j++) {
                    d[k++] = label.size;
                    d[k++] = visible;
                    if (visible) {
                        d[k++] = g![j * 3];
                        d[k++] = g![j * 3 + 1];
                        d[k++] = g![j * 3 + 2];
                    } else {
                        d[k++] = 0;
                        d[k++] = 0;
                        d[k++] = 0;
                    }
                }

                continue;
            }

            if (state.dot && label.style.dot) {
                d[k++] = 1;
                d[k++] = opacity;
                d[k++] = 0;
                d[k++] = 0;
                d[k++] = 0;
            }

            for (let j = 0; j < n; j++) {
                d[k++] = label.size;
                d[k++] = opacity;
                d[k++] = 0;
                d[k++] = 0;
                d[k++] = 0;
            }
        }
    }

    /**
     * Packs the picking boxes of the labels that have a picking color.
     * @public
     * @param {number} [scale=1] - Box scale around its center, so small labels are easier to hit.
     */
    public packPicking(scale: number = 1) {
        const states = this._states;

        if (states.length * PICKING_FLOATS > this.pickingData.length) {
            this.pickingData = new Float32Array(Math.max(64, Math.ceil(states.length * 1.5)) * PICKING_FLOATS);
        }

        const f = this.pickingData;
        let k = 0;

        for (let i = 0; i < states.length; i++) {
            const state = states[i],
                label = state.label,
                picking = label.picking;

            const color = picking && picking._pickingColorU;

            // Fading out labels aren't picked, nor the ones along lines: they have no box
            if (!color || state.target === 0 || label.line) {
                continue;
            }

            const hasDot = state.dot && !!label.style.dot;

            getLabelLayout(label, state.anchor, hasDot, _layout);
            getLabelTextBox(label, _layout, _box);

            if (hasDot) {
                const r = label.style.dot!.radius + label.style.dot!.ringWidth;
                _box[0] = Math.min(_box[0], -r);
                _box[1] = Math.min(_box[1], -r);
                _box[2] = Math.max(_box[2], r);
                _box[3] = Math.max(_box[3], r);
            }

            const cx = (_box[0] + _box[2]) * 0.5,
                cy = (_box[1] + _box[3]) * 0.5,
                hw = (_box[2] - _box[0]) * 0.5 * scale,
                hh = (_box[3] - _box[1]) * 0.5 * scale;

            const o = k * PICKING_FLOATS;

            const xh = getHigh(label.x),
                yh = getHigh(label.y),
                zh = getHigh(label.z);

            f[o] = xh;
            f[o + 1] = yh;
            f[o + 2] = zh;
            f[o + 3] = label.x - xh;
            f[o + 4] = label.y - yh;
            f[o + 5] = label.z - zh;
            f[o + 6] = cx - hw;
            f[o + 7] = cy - hh;
            f[o + 8] = cx + hw;
            f[o + 9] = cy + hh;
            f[o + 10] = color[0];
            f[o + 11] = color[1];
            f[o + 12] = color[2];

            k++;
        }

        this.pickingCount = k;
    }
}
