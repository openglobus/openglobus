import { resolveStyle } from "../src/labels/label";
import { getLineGlyphs, isPathReversed, LINE_FITS, placeGlyphsOnPath } from "../src/labels/lineLayout";
import { shapeText } from "../src/labels/shaping";

/**
 * Label record as the layer makes it for a tile feature. sx, sy is where the test view projects it.
 */
export function createLabel(text, options = {}) {
    return {
        rule: 0,
        ruleId: options.ruleId ?? "rule",
        properties: options.properties || {},
        sourceText: text,
        text,
        priority: options.priority ?? 0,
        zoom: options.zoom ?? 5,
        order: options.order ?? 0,
        minZoom: options.minZoom ?? -Infinity,
        maxZoom: options.maxZoom ?? Infinity,
        u: 0.5,
        v: 0.5,
        mx: options.mx ?? 0,
        my: options.my ?? 0,
        x: options.x ?? 0,
        y: options.y ?? 0,
        z: options.z ?? 0,
        style: resolveStyle(options.style || {}, "test"),
        size: 14,
        opacity: 1,
        shaped: null,
        fontIndex: -1,
        weightBias: 0,
        clampNodeId: -1,
        clampTerrainReady: false,
        picking: null,
        line: options.line ?? null,
        lineIndex: 0,
        ax: options.x ?? 0,
        ay: options.y ?? 0,
        az: options.z ?? 0,
        owner: null,
        clampStamp: -1,
        occluded: false,
        fadeDelay: 0,
        sx: options.sx ?? 400,
        sy: options.sy ?? 300,
        hidden: false
    };
}

export function shapeLabel(label, atlas) {
    if (!label.shaped) {
        const style = label.style;
        const line = label.line;
        if (line) {
            // One line of text, shared by the labels of the line
            if (!line.shaped) {
                line.shaped = shapeText(label.text, atlas, { maxWidth: 0, letterSpacing: style.letterSpacing });
                line.glyphs = getLineGlyphs(line.shaped, style.textTransform === "uppercase");
            }
            label.shaped = line.shaped;
        } else {
            label.shaped = shapeText(label.text, atlas, {
                maxWidth: style.maxWidth,
                lineHeight: style.lineHeight,
                letterSpacing: style.letterSpacing
            });
        }
        label.fontIndex = 0;
    }
    return true;
}

/**
 * Line for the labels along it, as the layer makes it of a line feature. The tests give the screen path
 * of a label themselves, so it has no points.
 */
export function createLine(options = {}) {
    return {
        points: new Float64Array(0),
        uv: new Float32Array(0),
        dist: new Float64Array(0),
        count: 0,
        length: 0,
        spacing: options.spacing ?? 250,
        maxAngle: options.maxAngle ?? Math.PI / 6,
        height: 0,
        text: "",
        shaped: null,
        glyphs: null,
        owner: null
    };
}

/**
 * View that puts every label at its sx, sy.
 */
export function createView(atlas, options = {}) {
    return {
        zoom: 5,
        width: 800,
        height: 600,
        declutter: true,
        padding: 0,
        strength: 1,
        scale: 1,
        project: (label, out) => {
            if (label.hidden) {
                return false;
            }
            out[0] = label.sx;
            out[1] = label.sy;
            return true;
        },
        shape: (label) => shapeLabel(label, atlas),
        // A label along a line lies on the path the test gave it: screen points x, y, y is up,
        // with the label point at the index pathAnchor
        layoutLine(label, flipped) {
            const path = label.path;
            const glyphs = label.line.glyphs;
            const count = path.length / 2;
            const out = new Float32Array(glyphs.count * 3);
            this.lineFlip = isPathReversed(path, count, label.pathAnchor, glyphs.width * 0.5 * label.size, flipped);
            const res = placeGlyphsOnPath(
                path,
                count,
                label.pathAnchor,
                glyphs,
                label.size,
                this.lineFlip,
                label.line.maxAngle,
                out
            );
            return res === LINE_FITS ? out : null;
        },
        lineFlip: false,
        ...options
    };
}
