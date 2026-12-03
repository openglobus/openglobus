import { defineExtension, Entity, Planet, Vector, version } from "@openglobus/og";
import type { ExtensionHost } from "@openglobus/og";

declare const __VERSION__: string;
declare const __OG_RANGE__: string;

export interface IHelloExports {
    layer: Vector;
}

export default defineExtension<IHelloExports>({
    id: "demo.hello-runtime",
    version: __VERSION__,
    og: __OG_RANGE__,
    extensionApi: "^1",

    activate(host: ExtensionHost): IHelloExports {
        const layer = new Vector("Hello", {
            entities: [
                new Entity({
                    lonlat: [0, 0, 0],
                    label: { text: "Hello, world!", size: 40, color: "white", outline: 2 }
                })
            ]
        });

        const planet = Object.values(host.renderer.scenes).find((s) => s instanceof Planet) as Planet | undefined;
        planet?.addLayer(layer);

        console.log("Hello, world! og", version);

        return { layer };
    },

    deactivate(host: ExtensionHost) {
        host.get<IHelloExports>("demo.hello-runtime")?.exports?.layer.remove();
        console.log("Goodbye, world!");
    }
});
