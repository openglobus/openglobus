import { readFileSync } from "node:fs";
import path from "node:path";

const CSS_DIR = path.resolve(__dirname, "../../css");

/** Custom properties a file declares, e.g. "--og-surface: #fff" */
function declaredNames(file) {
    const css = readFileSync(path.join(CSS_DIR, file), "utf8");
    return new Set([...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]));
}

/** Custom properties a file reads, e.g. "var(--og-surface)" */
function usedNames(file) {
    const css = readFileSync(path.join(CSS_DIR, file), "utf8");
    return new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
}

describe("theme stylesheets", () => {
    test("both themes define the same roles, or one of them keeps the other's colours", () => {
        const dark = declaredNames("theme-dark.css");
        const light = declaredNames("theme-light.css");

        expect([...dark].filter((name) => !light.has(name))).toEqual([]);
        expect([...light].filter((name) => !dark.has(name))).toEqual([]);
    });

    test("a theme independent role is not themed, and the other way round", () => {
        const shared = declaredNames("tokens.css");
        const dark = declaredNames("theme-dark.css");

        expect([...shared].filter((name) => dark.has(name))).toEqual([]);
    });

    test("components read roles only, never the palette", () => {
        const palette = declaredNames("tokens.css");
        const used = usedNames("components.css");

        const raw = [...used].filter((name) => /^--og-(white|black|neutral-|blue-|red-|yellow-)/.test(name));
        expect(raw).toEqual([]);

        const unknown = [...used].filter(
            (name) => !palette.has(name) && !declaredNames("theme-dark.css").has(name)
        );
        expect(unknown).toEqual([]);
    });
});
