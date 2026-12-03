import { createHash } from "node:crypto";
import { checkIntegrity, getOgShim, loadExtension, replaceOgImport } from "../../src/extensions/load";
import { ExtensionHost } from "../../src/extensions/ExtensionHost";

const code = "export default { id: 'demo.hello', extensionApi: '^1', activate() {} };";
const data = new TextEncoder().encode(code).buffer;
const sri = (alg) => `${alg}-${createHash(alg).update(code).digest("base64")}`;

const extension = { id: "demo.hello", extensionApi: "^1", activate() {} };
const importer = vi.fn(async () => ({ default: extension }));

beforeEach(() => {
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => data }))
    );
    URL.revokeObjectURL = vi.fn();
    importer.mockClear();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("integrity", () => {
    test("matches sha256, sha384 and sha512", async () => {
        expect(await checkIntegrity(data, sri("sha256"))).toBe(true);
        expect(await checkIntegrity(data, sri("sha384"))).toBe(true);
        expect(await checkIntegrity(data, sri("sha512"))).toBe(true);
    });

    test("one of several hashes is enough", async () => {
        expect(await checkIntegrity(data, `sha384-AAAA ${sri("sha384")}`)).toBe(true);
    });

    test("mismatch", async () => {
        expect(await checkIntegrity(new TextEncoder().encode("changed").buffer, sri("sha384"))).toBe(false);
    });

    test("unsupported algorithm", async () => {
        await expect(checkIntegrity(data, "md5-AAAA")).rejects.toThrow("Unsupported integrity");
    });
});

describe("loadExtension", () => {
    test("fetches, checks and imports", async () => {
        expect(await loadExtension("https://example.com/index.js", { integrity: sri("sha384") }, importer)).toBe(
            extension
        );
        expect(fetch).toHaveBeenCalledWith("https://example.com/index.js");
        expect(importer).toHaveBeenCalledTimes(1);
        expect(URL.revokeObjectURL).toHaveBeenCalled();
    });

    test("doesn't import when the integrity doesn't match", async () => {
        const wrong = `sha384-${createHash("sha384").update("other").digest("base64")}`;
        await expect(loadExtension("index.js", { integrity: wrong }, importer)).rejects.toThrow(
            "doesn't match the integrity"
        );
        expect(importer).not.toHaveBeenCalled();
    });

    test("http error", async () => {
        fetch.mockResolvedValueOnce({ ok: false, status: 404 });
        await expect(loadExtension("index.js", {}, importer)).rejects.toThrow("404");
    });

    test("module without an extension", async () => {
        await expect(loadExtension("index.js", {}, async () => ({}))).rejects.toThrow("no default export");
    });

    test("host.load rejects on a wrong integrity, nothing is added", async () => {
        const host = new ExtensionHost({ scenes: {} });
        host.init();
        await expect(host.load("index.js", { integrity: "sha384-AAAA" })).rejects.toThrow("integrity");
        expect(host.list()).toEqual([]);
    });
});

const blobText = (url) =>
    new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsText(blobs.get(url));
    });
let blobs;

describe("og of the app", () => {
    const ogCode =
        'import{Vector as a}from"@openglobus/og";export default {id:"demo.v",extensionApi:"^1",activate(){return a}};';

    beforeEach(() => {
        blobs = new Map();
        let n = 0;
        URL.createObjectURL = vi.fn((blob) => {
            const url = `blob:test/${n++}`;
            blobs.set(url, blob);
            return url;
        });
        fetch.mockResolvedValue({
            ok: true,
            status: 200,
            arrayBuffer: async () => new TextEncoder().encode(ogCode).buffer
        });
    });

    test("replaces the og imports only", () => {
        const code = [
            'import { A } from "@openglobus/og";',
            "import{B}from'@openglobus/og';",
            'export * from "@openglobus/og";',
            'import "@openglobus/og";',
            'const og = await import("@openglobus/og");',
            'import { C } from "@openglobus/og-other";',
            'const s = "@openglobus/og";'
        ].join("\n");
        expect(replaceOgImport(code, "https://cdn/og.es.js").split("\n")).toEqual([
            'import { A } from "https://cdn/og.es.js";',
            'import{B}from"https://cdn/og.es.js";',
            'export * from "https://cdn/og.es.js";',
            'import "https://cdn/og.es.js";',
            'const og = await import("https://cdn/og.es.js");',
            'import { C } from "@openglobus/og-other";',
            'const s = "@openglobus/og";'
        ]);
    });

    test("the module gets the og passed by the app", async () => {
        const og = { Vector: class {}, version: "1.0.0", default: 1, "not-name": 2 };
        await loadExtension("index.js", { og }, importer);
        const shim = getOgShim(og);
        expect(getOgShim(og)).toBe(shim);
        expect(await blobText(shim)).toContain("export const { Vector, version } = og;");
        expect(await blobText(importer.mock.calls[0][0])).toContain(`from"${shim}"`);
    });

    test("without og the app has to pass it, og isn't a file here", async () => {
        await expect(loadExtension("index.js", {}, importer)).rejects.toThrow("load(url, { og })");
        expect(importer).not.toHaveBeenCalled();
    });
});
