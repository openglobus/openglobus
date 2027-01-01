import { defineExtension } from "@openglobus/og";
import type { ExtensionHost } from "@openglobus/og";
import { MVTLayer } from "./MVTLayer";
import { resolutionFromZoom, zoomFromResolution } from "./labels/styleZoom";
import { OPENFREEMAP_ATTRIBUTION, OPENFREEMAP_TILEJSON } from "./presets/openFreeMap";
import { presetFills } from "./presets/presetFills";
import { presetLabels } from "./presets/presetLabels";
import { presetLines } from "./presets/presetLines";
import { SATELLITE_STYLE } from "./presets/styles";
import { fillRulesFromStyle, labelRulesFromStyle, lineRulesFromStyle } from "./presets/styleJson";
import type { IMVTStyle } from "./presets/styleJson";

declare const __VERSION__: string;
declare const __OG_RANGE__: string;

/**
 * What the extension gives to the app: globe.extensions.get("openglobus.mvt").exports
 */
export interface IMVTExports {
    MVTLayer: typeof MVTLayer;
    presetLabels: typeof presetLabels;
    presetLines: typeof presetLines;
    presetFills: typeof presetFills;
    /** The satellite style document, the default one of the presets. */
    SATELLITE_STYLE: IMVTStyle;
    labelRulesFromStyle: typeof labelRulesFromStyle;
    lineRulesFromStyle: typeof lineRulesFromStyle;
    fillRulesFromStyle: typeof fillRulesFromStyle;
    OPENFREEMAP_TILEJSON: string;
    OPENFREEMAP_ATTRIBUTION: string;
    zoomFromResolution: typeof zoomFromResolution;
    resolutionFromZoom: typeof resolutionFromZoom;
}

export const EXTENSION_ID = "openglobus.mvt";

/**
 * Mapbox Vector Tiles extension. It adds nothing to the globe by itself: an app that imports the package
 * creates MVTLayer directly, an app that loads the extension by url takes the classes from its exports.
 * @example
 * const { exports } = await globe.extensions.load("https://example.com/ext-mvt/index.js");
 * globe.planet.addLayer(new exports.MVTLayer("Places", {
 *     tileJson: exports.OPENFREEMAP_TILEJSON,
 *     labels: exports.presetLabels()
 * }));
 */
export default defineExtension<IMVTExports>({
    id: EXTENSION_ID,
    // The defines are set by the build, the tests import the sources
    version: typeof __VERSION__ !== "undefined" ? __VERSION__ : "0.0.0",
    og: typeof __OG_RANGE__ !== "undefined" ? __OG_RANGE__ : undefined,
    extensionApi: "^1",

    activate(): IMVTExports {
        return {
            MVTLayer,
            presetLabels,
            presetLines,
            presetFills,
            SATELLITE_STYLE,
            labelRulesFromStyle,
            lineRulesFromStyle,
            fillRulesFromStyle,
            OPENFREEMAP_TILEJSON,
            OPENFREEMAP_ATTRIBUTION,
            zoomFromResolution,
            resolutionFromZoom
        };
    },

    deactivate(host: ExtensionHost) {
        const planet = host.globe?.planet;
        if (planet) {
            planet.layers.filter((l) => l instanceof MVTLayer).forEach((l) => l.remove());
        }
    }
});
