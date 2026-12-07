import { ExtensionHost } from "../../src/extensions/ExtensionHost";
import { clearUsedExtensions, defineExtension, useExtension } from "../../src/extensions/registry";
import { version } from "../../src/version";

/** Host of a renderer that is already initialized, jsdom has no webgl2 for a real one. */
function createHost(params) {
    const host = new ExtensionHost({ scenes: {} }, params);
    host.init();
    return host;
}

const ext = (id, params = {}) =>
    defineExtension({ id, version: "1.0.0", extensionApi: "^1", activate() {}, ...params });

const tick = () => new Promise((r) => setTimeout(r, 0));

let warn, error;

beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    error = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    clearUsedExtensions();
    vi.restoreAllMocks();
});

describe("lifecycle", () => {
    test("activates and deactivates", async () => {
        const log = [];
        const renderer = { scenes: { earth: {} } };
        const host = new ExtensionHost(renderer);
        host.init();
        const hello = ext("demo.hello", {
            activate(h) {
                log.push(`hello ${version} ${Object.keys(h.renderer.scenes)}`);
                return { answer: 42 };
            },
            deactivate(h) {
                log.push(`goodbye ${h === host}`);
            }
        });

        const info = await host.add(hello);
        expect(info.state).toBe("active");
        expect(host.has("demo.hello")).toBe(true);
        expect(host.get("demo.hello").exports).toEqual({ answer: 42 });
        expect(host.list().map((i) => i.id)).toEqual(["demo.hello"]);

        await host.remove("demo.hello");
        expect(log).toEqual([`hello ${version} earth`, "goodbye true"]);
        expect(info.state).toBe("disposed");
        expect(host.has("demo.hello")).toBe(false);
        expect(host.list()).toEqual([]);
    });

    test("deactivate gets its exports, add after remove activates again", async () => {
        const removed = [];
        const host = createHost();
        const a = ext("a", {
            activate: () => ({ layer: "layer" }),
            deactivate: async (h) => {
                await tick();
                removed.push(h.get("a").exports.layer);
            }
        });
        await host.add(a);
        const removing = host.remove("a");
        expect(host.has("a")).toBe(false);
        expect(host.list()).toEqual([]);
        await removing;
        expect(removed).toEqual(["layer"]);
        expect(host.get("a")).toBe(undefined);
        await host.add(a);
        expect(host.has("a")).toBe(true);
    });

    test("activates on the renderer initialization, not before", async () => {
        const host = new ExtensionHost({ scenes: {} }, { extensions: [ext("a")] });
        const p = host.add(ext("b", { requires: { a: "^1" } }));
        expect(host.get("a").state).toBe("registered");
        expect(host.get("b").state).toBe("registered");
        host.init();
        expect(host.has("a")).toBe(true);
        expect(host.has("b")).toBe(true);
        await p;
    });

    test("globe is null without Globe, activate gets the globe that Globe sets", async () => {
        expect(createHost().globe).toBe(null);

        // As Globe does: sets itself after the renderer is made, before the initialization
        const globe = { planet: {} };
        let seen;
        const host = new ExtensionHost(
            { scenes: {} },
            { extensions: [ext("a", { activate: (h) => (seen = h.globe) })] }
        );
        host.globe = globe;
        host.init();
        await tick();
        expect(seen).toBe(globe);
    });

    test("removed before the initialization, never activates", async () => {
        const activate = vi.fn();
        const host = new ExtensionHost({ scenes: {} }, { extensions: [ext("a", { activate })] });
        await host.remove("a");
        host.init();
        expect(activate).not.toHaveBeenCalled();
    });

    test("async activate, the promise resolves when active", async () => {
        let resolve;
        const host = createHost();
        const p = host.add(ext("a", { activate: () => new Promise((r) => (resolve = r)) }));
        expect(host.get("a").state).toBe("activating");
        resolve("exports");
        expect((await p).exports).toBe("exports");
    });

    test("adding again does nothing", async () => {
        const activate = vi.fn();
        const host = createHost();
        const a = ext("a", { activate });
        await host.add(a);
        await host.add(a);
        expect(activate).toHaveBeenCalledTimes(1);
    });

    test("events", async () => {
        const host = createHost();
        const log = [];
        host.events.on("extension:ready", (i) => log.push(`ready ${i.id}`));
        host.events.on("extension:error", (i) => log.push(`error ${i.id}`));
        host.events.on("extension:removed", (i) => log.push(`removed ${i.id}`));
        await host.add(ext("a"));
        await host
            .add(
                ext("b", {
                    activate: () => {
                        throw new Error("oops");
                    }
                })
            )
            .catch(() => {});
        await host.remove("a");
        expect(log).toEqual(["ready a", "error b", "removed a"]);
    });

    test("two renderers have independent states", async () => {
        const counter = ext("counter", { activate: () => ({ count: 0 }) });
        const h1 = createHost({ extensions: [counter] });
        const h2 = createHost({ extensions: [counter] });
        h1.get("counter").exports.count++;
        expect(h2.get("counter").exports.count).toBe(0);
        await h1.remove("counter");
        expect(h1.has("counter")).toBe(false);
        expect(h2.has("counter")).toBe(true);
    });

    test("destroy removes extensions in reverse order", () => {
        const log = [];
        const a = ext("a", { deactivate: () => log.push("a") });
        const b = ext("b", { requires: { a: "^1" }, deactivate: () => log.push("b") });
        const host = createHost({ extensions: [b, a] });
        host.destroy();
        expect(log).toEqual(["b", "a"]);
        expect(host.list()).toEqual([]);
    });

    test("destroy waits for an async deactivate before the next one", async () => {
        const log = [];
        const a = ext("a", { deactivate: () => log.push("a") });
        const b = ext("b", {
            requires: { a: "^1" },
            async deactivate() {
                await tick();
                log.push("b");
            }
        });
        const host = createHost({ extensions: [b, a] });
        const done = host.destroy();
        expect(log).toEqual([]);
        await done;
        expect(log).toEqual(["b", "a"]);
    });

    test("destroy doesn't let a waiting extension activate", async () => {
        const activate = vi.fn();
        let resolve;
        const a = ext("a", { activate: () => new Promise((r) => (resolve = r)) });
        const b = ext("b", { optional: { a: "^1" }, activate });
        const host = createHost({ extensions: [a, b] });
        await host.destroy();
        resolve();
        await tick();
        expect(activate).not.toHaveBeenCalled();
        expect(host.list()).toEqual([]);
    });
});

describe("errors", () => {
    test("failed extension doesn't throw outside, the add promise rejects", async () => {
        const host = createHost();
        const bad = ext("bad", { activate: () => Promise.reject(new Error("oops")) });
        await expect(host.add(bad)).rejects.toThrow("oops");
        expect(host.get("bad").state).toBe("failed");
        expect(host.get("bad").error.message).toBe("oops");
        expect(error).toHaveBeenCalled();
    });

    test("failed extension can be added again", async () => {
        let fail = true;
        const host = createHost();
        const flaky = ext("flaky", {
            activate() {
                if (fail) throw new Error("oops");
            }
        });
        await host.add(flaky).catch(() => {});
        fail = false;
        await host.add(flaky);
        expect(host.has("flaky")).toBe(true);
    });
});

describe("dependencies", () => {
    test("dependencies activate first, independent ones in parallel", async () => {
        const log = [];
        const asyncExt = (id, params) =>
            ext(id, {
                async activate() {
                    log.push(`start ${id}`);
                    await tick();
                    log.push(`end ${id}`);
                },
                ...params
            });
        const host = createHost();
        await host.add([
            asyncExt("c", { requires: { a: "^1", b: "^1" } }),
            asyncExt("a"),
            asyncExt("b"),
            asyncExt("d", { optional: { c: "^1" } })
        ]);
        expect(log).toEqual(["start a", "start b", "end a", "end b", "start c", "end c", "start d", "end d"]);
    });

    test("dependency from another add call", async () => {
        const host = createHost();
        await host.add(ext("a"));
        await host.add(ext("b", { requires: { a: "^1" } }));
        expect(host.has("b")).toBe(true);
    });

    test("required extension objects are added too", async () => {
        const host = createHost();
        const a = ext("a");
        const b = ext("b", { requires: [a] });
        const c = ext("c", { requires: [b] });
        const info = await host.add(c);
        expect(info.id).toBe("c");
        expect(host.list().map((r) => r.id)).toEqual(["c", "b", "a"]);
        expect(host.has("a") && host.has("b")).toBe(true);
        await expect(host.remove("a")).rejects.toThrow("required by b");
    });

    test("already added required extension is used, no warning", async () => {
        const activate = vi.fn();
        const host = createHost();
        await host.add(ext("a"));
        await host.add(ext("b", { requires: [ext("a", { activate })] }));
        expect(activate).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
    });

    test("adding by hand an extension that is already required is fine, in any order", async () => {
        const host = createHost();
        const a = ext("a");
        await host.add(ext("b", { requires: [a] }));
        expect(await host.add(a)).toBe(host.get("a"));

        await host.add(ext("c"));
        await host.add(ext("d", { requires: [ext("c")] }));
        expect(host.list().every((r) => r.state === "active")).toBe(true);

        // Another copy of the same version
        await host.add(ext("a"));
        expect(warn).not.toHaveBeenCalled();

        await host.add(ext("a", { version: "2.0.0" }));
        expect(warn).toHaveBeenCalledWith('Extension "a" 1.0.0 is already added, 2.0.0 is not used');
    });

    test("required extension added only for the removed one is removed too", async () => {
        const host = createHost();
        const a = ext("a");
        await host.add(ext("b", { requires: [a] }));
        await host.add(ext("c", { requires: [a] }));
        await host.remove("b");
        expect(host.has("a")).toBe(true);
        await host.remove("c");
        expect(host.has("a")).toBe(false);
    });

    test("required extension added by hand stays", async () => {
        const host = createHost();
        const a = ext("a");
        await host.add(ext("b", { requires: [a] }));
        await host.add(a);
        await host.remove("b");
        expect(host.has("a")).toBe(true);
    });

    test("undefined in requires", () => {
        expect(() => ext("b", { requires: [undefined] })).toThrow(
            'Extension "b" requires an undefined extension, check the imports'
        );
    });

    test("mutual optional dependencies activate", async () => {
        const host = createHost();
        await host.add([ext("a", { optional: { b: "^1" } }), ext("b", { optional: { a: "^1" } })]);
        expect(host.has("a") && host.has("b")).toBe(true);
    });

    test("optional dependency in a required cycle doesn't hide it", async () => {
        const host = createHost();
        const a = ext("a", { requires: { b: "^1" } });
        const b = ext("b", { requires: { c: "^1" } });
        const c = ext("c", { optional: { a: "^1" } });
        await host.add([a, b, c]);
        expect(host.list().map((r) => r.state)).toEqual(["active", "active", "active"]);
    });

    test("cycle of required extension objects", async () => {
        const host = createHost();
        const a = ext("a");
        const b = ext("b", { requires: [a] });
        a.requires = [b];
        await expect(host.add(a)).rejects.toThrow("a → b → a");
    });

    test("cycle", async () => {
        const host = createHost();
        const a = ext("a", { requires: { b: "^1" } });
        const b = ext("b", { requires: { a: "^1" } });
        await expect(host.add([a, b])).rejects.toThrow("a → b → a");
        expect(host.get("b").state).toBe("failed");
    });

    test("missing dependency", async () => {
        const host = createHost();
        await expect(host.add(ext("b", { requires: { a: "^1" } }))).rejects.toThrow(
            'Extension "b" requires "a" ^1, which is not added'
        );
    });

    test("dependency version", async () => {
        const host = createHost({ extensions: [ext("a")] });
        await expect(host.add(ext("b", { requires: { a: "^2" } }))).rejects.toThrow("found 1.0.0");
    });

    test("failed dependency, dependents don't activate", async () => {
        const activate = vi.fn();
        const host = createHost();
        const a = ext("a", { activate: () => Promise.reject(new Error("oops")) });
        const b = ext("b", { requires: { a: "^1" }, activate });
        await expect(host.add([a, b])).rejects.toThrow();
        expect(host.get("b").error.message).toBe('Extension "b" requires "a", which is failed');
        expect(activate).not.toHaveBeenCalled();
    });

    test("missing optional dependency is fine", async () => {
        const host = createHost();
        await host.add(ext("b", { optional: { a: "^1" }, activate: (h) => h.has("a") }));
        expect(host.get("b").exports).toBe(false);
    });

    test("can't remove an extension other active ones require", async () => {
        const host = createHost({
            extensions: [ext("a"), ext("b", { requires: { a: "^1" } }), ext("c", { requires: { a: "^1" } })]
        });
        await expect(host.remove("a")).rejects.toThrow('Extension "a" is required by b, c');
        await host.remove("b");
        await host.remove("c");
        await host.remove("a");
        expect(host.list()).toEqual([]);
    });
});

describe("compatibility", () => {
    test("another extension API never activates", async () => {
        const host = createHost();
        await expect(host.add(ext("a", { extensionApi: "^2" }))).rejects.toThrow("extension API ^2");
        await expect(host.add(ext("b", { extensionApi: undefined }))).rejects.toThrow("extension API");
    });

    test("another og version warns, strict refuses", async () => {
        const host = createHost();
        await host.add(ext("a", { og: "^99.0.0" }));
        expect(host.has("a")).toBe(true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("built for openglobus ^99.0.0"));

        await host.remove("a");
        await expect(host.add(ext("a", { og: "^99.0.0" }), { strict: true })).rejects.toThrow("built for openglobus");
    });

    test("strict refuses an extension that was added before without it", async () => {
        const host = createHost();
        await host.add(ext("a", { og: "^99.0.0" }));
        await expect(host.add(ext("a", { og: "^99.0.0" }), { strict: true })).rejects.toThrow(
            "built for openglobus ^99.0.0"
        );
        expect(host.has("a")).toBe(true);
    });

    test("current og version is accepted", async () => {
        const host = createHost();
        await host.add(ext("a", { og: `>=${version}` }), { strict: true });
        expect(host.has("a")).toBe(true);
    });
});

describe("abort", () => {
    test("removing during activation aborts, deactivate isn't called", async () => {
        let signal;
        let resolve;
        const deactivate = vi.fn();
        const host = createHost();
        const slow = ext("slow", {
            async activate(h, options) {
                signal = options.signal;
                await new Promise((r) => (resolve = r));
            },
            deactivate
        });

        const p = host.add(slow);
        await host.remove("slow");
        expect(signal.aborted).toBe(true);

        resolve();
        await expect(p).rejects.toThrow('Extension "slow" is disposed');
        expect(deactivate).not.toHaveBeenCalled();
        expect(host.has("slow")).toBe(false);
    });

    test("destroying the renderer aborts", () => {
        let signal;
        const host = createHost();
        host.add(ext("slow", { activate: (h, o) => ((signal = o.signal), new Promise(() => {})) })).catch(() => {});
        host.destroy();
        expect(signal.aborted).toBe(true);
    });
});

describe("useExtension", () => {
    test("used extensions go to every host, excluded ones don't", () => {
        useExtension(ext("a"));
        const h1 = createHost();
        const h2 = createHost({ exclude: ["a"] });
        const h3 = createHost({ exclude: true });
        expect(h1.has("a")).toBe(true);
        expect(h2.has("a")).toBe(false);
        expect(h3.has("a")).toBe(false);

        useExtension(ext("b"));
        expect(h1.has("b")).toBe(true);
        expect(h2.has("b")).toBe(true);
        expect(h3.has("b")).toBe(false);

        h1.destroy();
        useExtension(ext("c"));
        expect(h1.list()).toEqual([]);
    });

    test("another version with the same id throws", () => {
        useExtension(ext("a"));
        useExtension(ext("a"));
        expect(warn).toHaveBeenCalled();
        expect(() => useExtension(ext("a", { version: "2.0.0" }))).toThrow("already used");
    });

    test("defineExtension checks the definition", () => {
        expect(() => defineExtension({ activate() {} })).toThrow("id is required");
        expect(() => defineExtension({ id: "a" })).toThrow("no activate");
    });
});
