import type { IMVTLineRule } from "../drape/types";
import type { MVTColor, MVTZoomValue } from "../labels/types";
import type { MVTProperties } from "../tile/VectorTile";

/**
 * Options of the borders and roads for satellite imagery.
 * @property {boolean} [borders=true] - Country borders.
 * @property {boolean} [regionBorders=true] - Borders of states and provinces, dashed.
 * @property {boolean} [roads=true] - Motorways, trunk and primary roads.
 * @property {boolean} [minorRoads=true] - The other roads and streets, on close zooms.
 * @property {number} [scale=1] - Line width multiplier.
 * @property {MVTColor} [borderColor="#f08298"] - Borders color.
 * @property {MVTColor} [roadColor="#b8c3d2"] - Roads color.
 * @property {number} [roadOpacity=1] - Roads opacity multiplier.
 */
export interface ISatelliteLinesOptions {
    borders?: boolean;
    regionBorders?: boolean;
    roads?: boolean;
    minorRoads?: boolean;
    scale?: number;
    borderColor?: MVTColor;
    roadColor?: MVTColor;
    roadOpacity?: number;
}

const MAJOR = new Set(["motorway", "trunk"]);
const MIDDLE = new Set(["secondary", "tertiary"]);
const MINOR = new Set(["minor", "service", "track"]);

// A road in a tunnel isn't seen from above
const onSurface = (p: MVTProperties) => p.brunnel !== "tunnel";

/**
 * Line rules of borders and roads for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): thin reddish borders, dashed for regions, and bluish gray
 * roads that get wider with the zoom, the roads under the borders.
 *
 * Rule ids are "road-minor", "road-middle", "road-primary", "road-major", "border-region" and "border-country".
 * @example
 * new MVTLayer("Overlay", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     lines: satelliteLines({ minorRoads: false }),
 *     labels: satelliteLabels()
 * });
 * @param {ISatelliteLinesOptions} [options] - What is drawn, colors and the widths scale.
 * @returns {IMVTLineRule[]} - Rules in the drawing order.
 */
export function satelliteLines(options: ISatelliteLinesOptions = {}): IMVTLineRule[] {
    const k = options.scale ?? 1;
    // Bluish gray, not white: the names over the roads are white
    const roadColor = options.roadColor ?? "#b8c3d2";
    const borderColor = options.borderColor ?? "#f08298";
    const roadOpacity = options.roadOpacity ?? 1;

    const width = (stops: [number, number][]): MVTZoomValue => ({
        stops: stops.map(([z, w]) => [z, w * k] as [number, number]),
        // Roads grow faster on the close zooms
        base: 1.4
    });

    const rules: IMVTLineRule[] = [];

    if ((options.roads ?? true) && (options.minorRoads ?? true)) {
        rules.push({
            id: "road-minor",
            layer: "transportation",
            minZoom: 12,
            filter: (p) => MINOR.has(p.class as string) && onSurface(p),
            color: roadColor,
            opacity: 0.55 * roadOpacity,
            width: width([
                [12, 0.5],
                [14, 1.5],
                [16, 4],
                [18, 10]
            ])
        });

        rules.push({
            id: "road-middle",
            layer: "transportation",
            minZoom: 9,
            filter: (p) => MIDDLE.has(p.class as string) && onSurface(p),
            color: roadColor,
            opacity: 0.65 * roadOpacity,
            width: width([
                [9, 0.5],
                [12, 1.25],
                [14, 2.5],
                [16, 6],
                [18, 14]
            ])
        });
    }

    if (options.roads ?? true) {
        rules.push({
            id: "road-primary",
            layer: "transportation",
            minZoom: 6.5,
            filter: (p) => p.class === "primary" && onSurface(p),
            color: roadColor,
            opacity: 0.8 * roadOpacity,
            width: width([
                [7, 0.8],
                [10, 1.4],
                [12, 2],
                [14, 3.5],
                [16, 8],
                [18, 18]
            ])
        });

        rules.push({
            id: "road-major",
            layer: "transportation",
            minZoom: 4,
            filter: (p) => MAJOR.has(p.class as string) && onSurface(p),
            color: roadColor,
            opacity: {
                stops: [
                    [4, 0.65 * roadOpacity],
                    [7, 0.85 * roadOpacity],
                    [12, 0.9 * roadOpacity]
                ]
            },
            width: width([
                [4, 0.75],
                [7, 1.5],
                [10, 2.2],
                [12, 3],
                [14, 5],
                [16, 10],
                [18, 22]
            ])
        });
    }

    if (options.regionBorders ?? true) {
        rules.push({
            id: "border-region",
            layer: "boundary",
            minZoom: 3,
            filter: (p) => p.admin_level === 4 && !p.maritime,
            color: borderColor,
            opacity: {
                stops: [
                    [3, 0.35],
                    [6, 0.6]
                ]
            },
            width: {
                stops: [
                    [3, 0.5 * k],
                    [7, 0.9 * k],
                    [12, 1.4 * k]
                ]
            },
            dash: [3, 2.5]
        });
    }

    if (options.borders ?? true) {
        rules.push({
            id: "border-country",
            layer: "boundary",
            filter: (p) => p.admin_level === 2 && !p.maritime,
            color: borderColor,
            opacity: 0.9,
            width: {
                stops: [
                    [0, 0.6 * k],
                    [4, 1 * k],
                    [8, 1.5 * k],
                    [12, 2.25 * k]
                ]
            }
        });
    }

    return rules;
}
