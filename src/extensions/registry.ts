import type { IExtension } from "./types";

/**
 * Extension API version, it grows on breaking changes of the API extensions use.
 * @const
 * @type {number}
 */
export const EXTENSION_API = 1;

const _used = new Map<string, IExtension>();
const _listeners = new Set<(ext: IExtension) => void>();

const REGISTRY_KEY = Symbol.for("openglobus.registry");
if ((globalThis as any)[REGISTRY_KEY]) {
    // E.g. an extension built with its own openglobus inside
    console.warn("Another openglobus copy is loaded on the page, its classes and extensions are separate");
}
(globalThis as any)[REGISTRY_KEY] = _used;

/**
 * Declares an extension.
 * @example
 * export default defineExtension({
 *     id: "demo.hello",
 *     extensionApi: "^1",
 *     activate() {
 *         console.log("Hello, world!");
 *     },
 *     deactivate() {
 *         console.log("Goodbye, world!");
 *     }
 * });
 * @param {IExtension} extension - Extension definition.
 * @returns {IExtension} -
 */
export function defineExtension<T = any>(extension: IExtension<T>): IExtension<T> {
    if (!extension || typeof extension.id !== "string" || !extension.id) {
        throw new Error("Extension id is required");
    }
    if (typeof extension.activate !== "function") {
        throw new Error(`Extension "${extension.id}" has no activate function`);
    }
    if (Array.isArray(extension.requires) && extension.requires.some((d) => !d || typeof d.id !== "string")) {
        // E.g. imports of two extensions from each other
        throw new Error(`Extension "${extension.id}" requires an undefined extension, check the imports`);
    }
    return extension;
}

/**
 * Adds the extension to every globe on the page, the existing ones too.
 * @example
 * useExtension(hello);
 * const globe = new Globe({ target: "map" }); // hello is active here
 * @param {IExtension} extension - Extension.
 */
export function useExtension(extension: IExtension) {
    defineExtension(extension);
    const used = _used.get(extension.id);
    if (used) {
        if (used !== extension) {
            if (used.version !== extension.version) {
                throw new Error(
                    `Extension "${extension.id}" ${used.version} is already used, can't use ${extension.version}`
                );
            }
            console.warn(`Extension "${extension.id}" is already used`);
        }
        return;
    }
    _used.set(extension.id, extension);
    _listeners.forEach((cb) => cb(extension));
}

/**
 * Extensions added with useExtension.
 * @returns {Array.<IExtension>} -
 */
export function getUsedExtensions(): IExtension[] {
    return [..._used.values()];
}

/** @internal */
export function onUseExtension(cb: (ext: IExtension) => void): () => void {
    _listeners.add(cb);
    return () => _listeners.delete(cb);
}

/** @internal Clears useExtension list, for tests. */
export function clearUsedExtensions() {
    _used.clear();
}
