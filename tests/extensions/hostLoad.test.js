import { ExtensionHost } from "../../src/extensions/ExtensionHost";
import { defineExtension } from "../../src/extensions/registry";

const log = [];
const extensions = {
    "ruler.js": defineExtension({
        id: "ruler",
        version: "1.0.0",
        extensionApi: "^1",
        activate: () => log.push("ruler")
    }),
    "profile.js": defineExtension({
        id: "profile",
        extensionApi: "^1",
        requires: { ruler: "^1" },
        activate: () => log.push("profile")
    })
};

vi.mock("../../src/extensions/load", () => ({
    loadExtension: vi.fn(async (url) => extensions[url])
}));

const { loadExtension } = await import("../../src/extensions/load");

test("load several modules, they activate in the order of their requires", async () => {
    const host = new ExtensionHost({ scenes: {} });
    host.init();
    const og = {};
    const infos = await host.load(["profile.js", { url: "ruler.js", integrity: "sha384-x" }], { og });
    expect(infos.map((i) => i.id)).toEqual(["profile", "ruler"]);
    expect(log).toEqual(["ruler", "profile"]);
    expect(loadExtension).toHaveBeenCalledWith("profile.js", { og });
    expect(loadExtension).toHaveBeenCalledWith("ruler.js", { og, integrity: "sha384-x" });
});
