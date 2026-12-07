import { defineConfig } from "vite";
import pkg from "./package.json" with { type: "json" };

// "@openglobus/og" is external: the app bundler or the page import map resolves it.
export default defineConfig({
    define: {
        __VERSION__: JSON.stringify(pkg.version),
        __OG_RANGE__: JSON.stringify(pkg.peerDependencies["@openglobus/og"])
    },
    build: {
        lib: {
            entry: "src/index.ts",
            fileName: "index",
            formats: ["es"]
        },
        rollupOptions: {
            external: ["@openglobus/og"],
            // globe.extensions.load imports it from a blob url, it can't import its own chunks
            output: { codeSplitting: false }
        }
    }
});
