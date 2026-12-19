import { resolveStyle } from "../src/labels/label";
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
        sx: options.sx ?? 400,
        sy: options.sy ?? 300,
        hidden: false
    };
}

export function shapeLabel(label, atlas) {
    if (!label.shaped) {
        const style = label.style;
        label.shaped = shapeText(label.text, atlas, {
            maxWidth: style.maxWidth,
            lineHeight: style.lineHeight,
            letterSpacing: style.letterSpacing
        });
        label.fontIndex = 0;
    }
    return true;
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
        ...options
    };
}
