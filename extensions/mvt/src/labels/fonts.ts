import type { FontAtlas, Renderer } from "@openglobus/og";

export type FontTextureAtlas = FontAtlas["atlasesArr"][number];

/**
 * Font the extension ships, in its fonts directory: Arial with Latin (Western and Central European,
 * Vietnamese), Greek and Cyrillic letters (see fonts/build.sh). It is the default font of the labels.
 */
export const ARIAL_FONT = "Arial-Regular-LGC";

/**
 * Font the extension ships, in its fonts directory: Google Sans with the same letters, at the regular weight
 * and the grade -50 (see fonts/build.sh).
 */
export const GOOGLE_SANS_FONT = "GoogleSans-Regular-LGC";

/** Fonts in the fonts directory of the extension. */
export const EXTENSION_FONTS: readonly string[] = [ARIAL_FONT, GOOGLE_SANS_FONT];

/**
 * Default face of the labels.
 */
export const DEFAULT_FONT = ARIAL_FONT;

/**
 * Engine font used when the label font can't be loaded, the engine always has it. It is Arial too,
 * with the Cyrillic and Greek letters but few accented Latin ones: a letter it has no glyph of
 * is drawn as its base letter, "ā" as "a".
 */
export const FALLBACK_FONT = "arial";

/**
 * Tells whether the face is the engine font, that the engine always has.
 * @param {string} face - Font face.
 * @returns {boolean} -
 */
export function isEngineFont(face: string): boolean {
    return face.trim().toLowerCase() === FALLBACK_FONT;
}

export interface IFontInfo {
    /** Face that is used, the fallback one if the requested face failed to load. */
    face: string;
    /** Font index in the renderer font atlas. */
    index: number;
    atlas: FontTextureAtlas;
    fallback: boolean;
}

export interface IEnsureFontOptions {
    /** Font face, the atlas files are face.json and face.png. */
    face: string;
    /**
     * Directory url of the atlas files. With null the face is loaded by the engine,
     * from the fontsSrc of the globe.
     */
    fontsSrc?: string | null;
    /** For tests. */
    fetch?: typeof fetch;
}

const _fonts = new WeakMap<object, Map<string, Promise<IFontInfo>>>();

/**
 * Returns the fonts directory next to the built extension module, null when the module url
 * can't have files beside it: the extension loaded with globe.extensions.load is imported from a blob.
 * @param {string} moduleUrl - import.meta.url of the module.
 * @returns {string | null} -
 */
export function getDefaultFontsSrc(moduleUrl: string | undefined): string | null {
    if (!moduleUrl || !/^(https?|file):/.test(moduleUrl)) {
        return null;
    }
    try {
        // Not a literal, a bundler would look for the directory as for an asset file
        const dir = "fonts";
        return new URL(dir, moduleUrl).href;
    } catch (e) {
        return null;
    }
}

function getAtlasIndex(fontAtlas: FontAtlas, face: string): number | undefined {
    // Protected in the engine, there is no other way to tell a registered face from a missing one
    return ((fontAtlas as any).atlasIndexes as Record<string, number>)[fontAtlas.getFullIndex(face)];
}

function isUsable(fontAtlas: FontAtlas, atlas: FontTextureAtlas | undefined): atlas is FontTextureAtlas {
    if (!atlas || !atlas.nodes.size) {
        return false;
    }
    // All fonts of the renderer share one texture array, a font of another size isn't in it
    const w = (fontAtlas as any)._textureArrayWidth,
        h = (fontAtlas as any)._textureArrayHeight;
    return !w || (atlas.width === w && atlas.height === h);
}

// The directory without the slashes at its end. Not a regular expression: /\/+$/ takes a time growing
// with the square of the length on a string of many slashes that doesn't end with one.
function trimTrailingSlashes(src: string): string {
    let end = src.length;
    while (end > 0 && src.charCodeAt(end - 1) === 47) {
        end--;
    }
    return src.slice(0, end);
}

async function loadAtlas(fontAtlas: FontAtlas, face: string, src: string, fetchFn: typeof fetch) {
    const base = trimTrailingSlashes(src);

    const [jsonResponse, imageResponse] = await Promise.all([
        fetchFn(`${base}/${face}.json`),
        fetchFn(`${base}/${face}.png`)
    ]);

    if (!jsonResponse.ok || !imageResponse.ok) {
        throw new Error(`Unable to load font "${face}" from ${base}`);
    }

    const json = await jsonResponse.json();
    const blob = await imageResponse.blob();

    // Another layer may have registered the face meanwhile
    if (getAtlasIndex(fontAtlas, face) === undefined) {
        // The engine loader takes a font slot even when the files are missing,
        // so the atlas is registered only when both files are here
        fontAtlas.initFont(face, json, URL.createObjectURL(blob));
    }
}

async function getEngineFont(fontAtlas: FontAtlas, face: string, fallback: boolean): Promise<IFontInfo> {
    const index = await fontAtlas.getFontIndex(face);
    return { face, index, atlas: fontAtlas.atlasesArr[index], fallback };
}

/**
 * Makes the font face available in the renderer font atlas.
 * A face that can't be loaded, or doesn't fit the atlas, is replaced with the engine fallback font.
 * @param {Renderer} renderer - Renderer.
 * @param {IEnsureFontOptions} options - Face and its files directory.
 * @returns {Promise<IFontInfo>} -
 */
export function ensureFont(renderer: Renderer, options: IEnsureFontOptions): Promise<IFontInfo> {
    const fontAtlas = renderer.fontAtlas;

    let fonts = _fonts.get(fontAtlas);
    if (!fonts) {
        fonts = new Map();
        _fonts.set(fontAtlas, fonts);
    }

    const { face, fontsSrc } = options;
    const key = fontAtlas.getFullIndex(face);

    let promise = fonts.get(key);

    if (!promise) {
        const fetchFn = options.fetch || ((url: RequestInfo | URL, init?: RequestInit) => fetch(url, init));

        promise = (async (): Promise<IFontInfo> => {
            try {
                if (fontsSrc && getAtlasIndex(fontAtlas, face) === undefined) {
                    await loadAtlas(fontAtlas, face, fontsSrc, fetchFn);
                }

                const info = await getEngineFont(fontAtlas, face, false);

                if (isUsable(fontAtlas, info.atlas)) {
                    return info;
                }

                throw new Error(`Font "${face}" is empty or its atlas size differs from the other fonts`);
            } catch (err) {
                if (key === fontAtlas.getFullIndex(FALLBACK_FONT)) {
                    throw err;
                }
                console.warn(`MVT labels: ${err instanceof Error ? err.message : err}, using "${FALLBACK_FONT}"`);
                return getEngineFont(fontAtlas, FALLBACK_FONT, true);
            }
        })();

        fonts.set(key, promise);
    }

    return promise;
}
