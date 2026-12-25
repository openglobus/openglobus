// Writes charset.txt, the letters of the label font atlas.
//
// The engine font atlas keeps a glyph by the NFKC form of its letter, as label texts are normalized
// the same way. A compatibility letter (ª, º, ĳ, ſ, ¹ ...) normalizes to a plain one and would take
// its place in the atlas, so such letters are left out: they are never looked up anyway.
//
// Usage: node fonts/charset.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RANGES = [
    [0x20, 0x7e], // Basic Latin
    [0xa1, 0xff], // Latin-1 Supplement
    [0x100, 0x17f], // Latin Extended-A
    // Latin Extended-B: Azerbaijani, Vietnamese, Romanian
    0x18f,
    0x192,
    0x1a0,
    0x1a1,
    0x1af,
    0x1b0,
    [0x218, 0x21b],
    0x259,
    // Modifier letters
    0x2bc,
    0x2c6,
    0x2c7,
    [0x386, 0x3ce], // Greek
    [0x400, 0x45f],
    0x490,
    0x491, // Cyrillic
    [0x1ea0, 0x1ef9], // Vietnamese
    // Punctuation and symbols
    0x2013,
    0x2014,
    0x2018,
    0x2019,
    0x201a,
    0x201c,
    0x201d,
    0x201e,
    0x2022,
    0x2030,
    0x2039,
    0x203a,
    0x20ac,
    0x2116,
    0x2212
];

const codes = [];

for (const r of RANGES) {
    const [from, to] = Array.isArray(r) ? r : [r, r];
    for (let c = from; c <= to; c++) {
        const ch = String.fromCodePoint(c);
        // Assigned, and its own normal form
        if (/\P{Cn}/u.test(ch) && ch.normalize("NFKC") === ch) {
            codes.push(c);
        }
    }
}

const lines = [];
for (let i = 0; i < codes.length; i += 16) {
    lines.push(
        codes
            .slice(i, i + 16)
            .map((c) => "0x" + c.toString(16).toUpperCase())
            .join(", ")
    );
}

writeFileSync(fileURLToPath(new URL("./charset.txt", import.meta.url)), lines.join(",\n") + "\n");

console.log(`${codes.length} letters`);
