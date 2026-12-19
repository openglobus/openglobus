import { DEFAULT_SIZE, getLabelLayout, getLabelTextBox } from "./label";
import type { ILabelLayout, ILabelState, IMVTLabel } from "./label";
import { getLabelCollisionBox, LabelDeclutter } from "./LabelDeclutter";
import { evaluateZoomValue } from "./styleValue";
import { EARTH_CIRCUMFERENCE } from "./styleZoom";
import type { MVTAnchor } from "./types";

/**
 * What the placement needs to know about the view.
 */
export interface IPlacementView {
    /** Style zoom. */
    zoom: number;
    /** Screen size, css pixels. */
    width: number;
    height: number;
    /** Hide labels overlapping higher priority ones. */
    declutter: boolean;
    /** Extra space around every label, pixels. */
    padding: number;
    /** Collision box scale around its center. */
    strength: number;
    /** Size multiplier of the labels. */
    scale: number;
    /**
     * Projects the label point to the screen: out is [x, y] in css pixels, y is down.
     * Returns false for a label that isn't shown in the view: behind the horizon or the camera,
     * or too near the horizon of a tilted camera.
     */
    project(label: IMVTLabel, out: number[]): boolean;
    /** Lays out the label text, returns false while the font isn't loaded. */
    shape(label: IMVTLabel): boolean;
}

/** Tile coordinate units of a vector tile. */
const TILE_EXTENT = 4096;

// The same feature is at slightly different points in tiles of different zooms,
// by about a coordinate unit of the coarser tile
const IDENTITY_TOLERANCE = 4;

// Labels this far out of the screen aren't laid out, pixels
const SCREEN_MARGIN = 256;

const CENTER: MVTAnchor[] = ["center"];

const _point = [0, 0];
const _box = [0, 0, 0, 0];
const _textBox = [0, 0, 0, 0];
const _layout: ILabelLayout = { originX: 0, originY: 0, offsetX: 0, offsetY: 0 };

/**
 * Updates the label font size and opacity for the style zoom.
 * @param {IMVTLabel} label - Label.
 * @param {number} zoom - Style zoom.
 * @param {number} scale - Size multiplier.
 * @returns {boolean} - True if a value has changed.
 */
export function updateLabelZoom(label: IMVTLabel, zoom: number, scale: number): boolean {
    const style = label.style;
    const size = evaluateZoomValue(style.size, label.properties, zoom, DEFAULT_SIZE) * scale,
        opacity = Math.max(0, Math.min(1, evaluateZoomValue(style.opacity, label.properties, zoom, 1)));
    if (size !== label.size || opacity !== label.opacity) {
        label.size = size;
        label.opacity = opacity;
        return true;
    }
    return false;
}

/**
 * Picks the labels to draw and fades them in and out.
 *
 * The labels come sorted by priority, a label is placed when its text box (and its dot) doesn't
 * overlap the boxes placed before it. A placed label fades in, a label that lost its place fades out.
 *
 * A feature has a label in every tile it is in, on a zoom change the drawn tile, so the label, changes.
 * The fade belongs to the feature (rule, text and place), not to the label, so nothing blinks then.
 * @class
 * @param {number} [fadeDuration=300] - Fade time, milliseconds.
 */
export class LabelPlacement {
    public fadeDuration: number;

    /**
     * Drawn labels: placed ones and the ones fading out.
     * @public
     */
    public readonly states: ILabelState[];

    /**
     * The drawn labels, their anchors or dots have changed, the label renderer has to repack them.
     * The owner resets it.
     * @public
     */
    public changed: boolean;

    /**
     * A fade is running.
     * @public
     */
    public isAnimating: boolean;

    protected _byKey: Map<string, ILabelState[]>;

    protected _declutter: LabelDeclutter;

    protected _pass: number;

    constructor(fadeDuration: number = 300) {
        this.fadeDuration = fadeDuration;
        this.states = [];
        this.changed = false;
        this.isAnimating = false;
        this._byKey = new Map();
        this._declutter = new LabelDeclutter();
        this._pass = 0;
    }

    /**
     * Removes all the labels at once.
     * @public
     */
    public clear() {
        if (this.states.length) {
            this.states.length = 0;
            this.changed = true;
        }
        this._byKey.clear();
        this.isAnimating = false;
    }

    protected _find(key: string, label: IMVTLabel): ILabelState | null {
        const list = this._byKey.get(key);

        if (list) {
            for (let i = 0; i < list.length; i++) {
                const l = list[i].label;
                const tolerance =
                    (IDENTITY_TOLERANCE * EARTH_CIRCUMFERENCE) /
                    (TILE_EXTENT * Math.pow(2, Math.min(l.zoom, label.zoom)));
                if (Math.abs(l.mx - label.mx) <= tolerance && Math.abs(l.my - label.my) <= tolerance) {
                    return list[i];
                }
            }
        }

        return null;
    }

    protected _add(state: ILabelState) {
        let list = this._byKey.get(state.key);
        if (!list) {
            list = [];
            this._byKey.set(state.key, list);
        }
        list.push(state);
        this.states.push(state);
    }

    protected _removeFromKey(state: ILabelState) {
        const list = this._byKey.get(state.key);
        if (list) {
            const i = list.indexOf(state);
            if (i !== -1) {
                list.splice(i, 1);
            }
            if (!list.length) {
                this._byKey.delete(state.key);
            }
        }
    }

    protected _setTarget(state: ILabelState, target: number, now: number) {
        if (state.target !== target) {
            state.from = state.fade;
            state.t0 = now;
            state.target = target;
            this.isAnimating = true;
        }
    }

    /**
     * Places the labels.
     * @public
     * @param {IMVTLabel[]} candidates - Labels in priority order.
     * @param {IPlacementView} view - View.
     * @param {number} now - Time, milliseconds.
     */
    public run(candidates: IMVTLabel[], view: IPlacementView, now: number) {
        const pass = ++this._pass;
        const zoom = view.zoom,
            width = view.width,
            height = view.height;

        const grid = this._declutter;
        grid.reset(width, height);

        for (let k = 0; k < candidates.length; k++) {
            const label = candidates[k],
                style = label.style;

            if (zoom < label.minZoom || zoom >= label.maxZoom) {
                continue;
            }

            updateLabelZoom(label, zoom, view.scale);

            if (!(label.size > 0) || !(label.opacity > 0)) {
                continue;
            }

            if (!view.project(label, _point)) {
                continue;
            }

            const sx = _point[0],
                sy = _point[1];

            if (
                sx < -SCREEN_MARGIN ||
                sy < -SCREEN_MARGIN ||
                sx > width + SCREEN_MARGIN ||
                sy > height + SCREEN_MARGIN
            ) {
                continue;
            }

            if (!view.shape(label) || !label.shaped) {
                continue;
            }

            const key = label.ruleId + "\n" + label.sourceText;

            let state = this._find(key, label);

            // The feature is already placed, by its label of another tile
            if (state && state.pass === pass) {
                continue;
            }

            const dot = !!style.dot && zoom < style.dot.maxZoom;

            // Without its dot the text sits on the point
            const anchors = style.dot && !dot ? CENTER : style.anchors;

            const padding = style.padding >= 0 ? style.padding : view.padding;
            const check = view.declutter && !style.allowOverlap;

            let dotMinX = 0,
                dotMinY = 0,
                dotMaxX = 0,
                dotMaxY = 0;

            if (dot) {
                const r = style.dot!.radius + style.dot!.ringWidth + padding;
                dotMinX = sx - r;
                dotMinY = sy - r;
                dotMaxX = sx + r;
                dotMaxY = sy + r;

                // No anchor helps when the dot itself has no place
                if (check && grid.collides(dotMinX, dotMinY, dotMaxX, dotMaxY)) {
                    continue;
                }
            }

            // The anchor the label has now is tried first, so the text doesn't jump around its dot
            const current = state && anchors.indexOf(state.anchor) !== -1 ? state.anchor : null;

            let placed: MVTAnchor | null = null;

            for (let i = current ? -1 : 0; i < anchors.length; i++) {
                const anchor = i < 0 ? current! : anchors[i];

                if (i >= 0 && anchor === current) {
                    continue;
                }

                getLabelLayout(label, anchor, dot, _layout);
                getLabelTextBox(label, _layout, _textBox);

                // To the screen, y down
                getLabelCollisionBox(
                    sx + _textBox[0],
                    sy - _textBox[3],
                    sx + _textBox[2],
                    sy - _textBox[1],
                    view.strength,
                    padding,
                    _box
                );

                if (check) {
                    if (grid.collides(_box[0], _box[1], _box[2], _box[3])) {
                        continue;
                    }
                    grid.insert(_box[0], _box[1], _box[2], _box[3]);
                    if (dot) {
                        grid.insert(dotMinX, dotMinY, dotMaxX, dotMaxY);
                    }
                }

                placed = anchor;
                break;
            }

            if (!placed) {
                continue;
            }

            if (!state) {
                state = {
                    key,
                    label,
                    t0: now,
                    from: 0,
                    target: 1,
                    fade: 0,
                    anchor: placed,
                    dot,
                    pass
                };
                this._add(state);
                this.changed = true;
                this.isAnimating = true;
            } else {
                if (state.label !== label || state.anchor !== placed || state.dot !== dot) {
                    state.label = label;
                    state.anchor = placed;
                    state.dot = dot;
                    this.changed = true;
                }
                this._setTarget(state, 1, now);
                state.pass = pass;
            }
        }

        // Labels without a place fade out
        const states = this.states;
        for (let i = 0; i < states.length; i++) {
            if (states[i].pass !== pass) {
                this._setTarget(states[i], 0, now);
            }
        }

        this.advance(now);
    }

    /**
     * Moves the fades to the time and removes the faded out labels.
     * @public
     * @param {number} now - Time, milliseconds.
     * @returns {boolean} - True if an opacity has changed.
     */
    public advance(now: number): boolean {
        if (!this.isAnimating) {
            return false;
        }

        const states = this.states,
            duration = this.fadeDuration;

        let animating = false,
            updated = false,
            count = 0;

        for (let i = 0; i < states.length; i++) {
            const s = states[i];

            if (s.fade !== s.target) {
                const t = duration > 0 ? Math.max(0, now - s.t0) / duration : 1;
                const fade = s.target === 1 ? Math.min(1, s.from + t) : Math.max(0, s.from - t);
                if (fade !== s.fade) {
                    s.fade = fade;
                    updated = true;
                }
                if (fade !== s.target) {
                    animating = true;
                }
            }

            if (s.target === 0 && s.fade === 0) {
                this._removeFromKey(s);
                this.changed = true;
            } else {
                states[count++] = s;
            }
        }

        states.length = count;

        this.isAnimating = animating;

        return updated;
    }

    /**
     * Updates sizes and opacities of the drawn labels for the style zoom.
     * @public
     * @param {number} zoom - Style zoom.
     * @param {number} scale - Size multiplier.
     * @returns {boolean} - True if a value has changed.
     */
    public updateZoom(zoom: number, scale: number): boolean {
        const states = this.states;
        let updated = false;
        for (let i = 0; i < states.length; i++) {
            if (updateLabelZoom(states[i].label, zoom, scale)) {
                updated = true;
            }
        }
        return updated;
    }
}
