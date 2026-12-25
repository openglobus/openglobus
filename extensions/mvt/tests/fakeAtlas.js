/**
 * Font atlas with every Basic Latin letter half an em wide, plus the listed extra chars.
 * A glyph quad is 0.4 x 0.7 em, 0.05 em right of the pen, its top 0.7 em above the baseline.
 */
export function createFakeAtlas(extra = "") {
    const nodes = new Map();

    const add = (code, advance = 0.5) => {
        const i = nodes.size;
        const u0 = (i % 32) / 32,
            v0 = Math.floor(i / 32) / 32,
            u1 = u0 + 1 / 64,
            v1 = v0 + 1 / 64;
        nodes.set(code, {
            // As the engine FontAtlas: left top, left bottom, right bottom, right bottom, right top, left top
            texCoords: [u0, v0, u0, v1, u1, v1, u1, v1, u1, v0, u0, v0],
            metrics: {
                nWidth: code === 32 ? 0 : 0.4,
                nHeight: code === 32 ? 0 : 0.7,
                nAdvance: advance,
                nXOffset: 0.05,
                nYOffset: 0.7
            }
        });
    };

    for (let c = 32; c < 127; c++) {
        // No apostrophe, as in the engine fonts
        if (c !== 39) {
            add(c, c === 32 ? 0.25 : 0.5);
        }
    }

    for (const ch of extra) {
        add(ch.codePointAt(0));
    }

    return {
        nodes,
        width: 1024,
        height: 1024,
        gliphSize: 24,
        distanceRange: 8,
        isMtsdf: true,
        get: (code) => nodes.get(code)
    };
}
