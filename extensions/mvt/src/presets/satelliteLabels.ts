import type { IMVTLabelRule, IMVTLabelStyle, MVTColor } from "../labels/types";
import type { MVTProperties } from "../tile/VectorTile";

/**
 * TileJSON of OpenFreeMap, free vector tiles of the OpenMapTiles schema.
 * https://openfreemap.org
 */
export const OPENFREEMAP_TILEJSON = "https://tiles.openfreemap.org/planet";

export const OPENFREEMAP_ATTRIBUTION =
    '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> ' +
    '<a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> ' +
    'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

/**
 * Options of the place names for satellite imagery.
 * @property {string | Function} [language="en"] - Names language: "en" takes the English name, "latin" the name
 * in Latin letters, "local" the name as it is written in the place, any other value is a language code
 * of the name:xx properties, e.g. "de". A function returns the name for the feature properties.
 * @property {boolean} [continents=true] - Continent names.
 * @property {boolean} [countries=true] - Country names.
 * @property {boolean} [regions=true] - State and province names.
 * @property {number} [regionRank=2] - Least important states and provinces that are shown: 1 is the biggest ones
 * (states of the USA, Brazil, Australia ...), 6 is all of them.
 * @property {boolean} [cities=true] - City names.
 * @property {boolean} [towns=true] - Town names.
 * @property {boolean} [villages=true] - Village and smaller places names.
 * @property {boolean} [water=true] - Ocean, sea and lake names.
 * @property {boolean} [dots=true] - Dots at cities and towns on low zooms, the name is beside its dot.
 * @property {number} [scale=1] - Text size multiplier.
 * @property {MVTColor} [textColor="#ffffff"] - Text color.
 * @property {MVTColor} [haloColor="rgba(0,0,0,0.8)"] - Text halo color.
 * @property {MVTColor} [waterColor="#a8d8f8"] - Water names color.
 * @property {string} [face] - Font face, default is the layer font.
 */
export interface ISatelliteLabelsOptions {
    language?: "latin" | "en" | "local" | string | ((properties: MVTProperties) => string | null | undefined);
    continents?: boolean;
    countries?: boolean;
    regions?: boolean;
    regionRank?: number;
    cities?: boolean;
    towns?: boolean;
    villages?: boolean;
    water?: boolean;
    dots?: boolean;
    scale?: number;
    textColor?: MVTColor;
    haloColor?: MVTColor;
    waterColor?: MVTColor;
    face?: string;
}

type NameGetter = (properties: MVTProperties) => string | null | undefined;

function getNameGetter(language: ISatelliteLabelsOptions["language"]): NameGetter {
    if (typeof language === "function") {
        return language;
    }

    if (language === "local") {
        return (p) => p.name as string;
    }

    if (language === "latin") {
        return (p) => (p["name:latin"] || p.name_en || p.name) as string;
    }

    if (language && language !== "en") {
        const key = `name:${language}`,
            key2 = `name_${language}`;
        return (p) => (p[key] || p[key2] || p["name:latin"] || p.name) as string;
    }

    return (p) => (p.name_en || p["name:en"] || p["name:latin"] || p.name) as string;
}

// Priority bands, a label of a higher band always wins. Inside a band the feature rank decides.
const PRIORITY = {
    continent: 700,
    country: 600,
    city: 400,
    state: 300,
    water: 250,
    town: 200,
    village: 100
};

// OpenStreetMap has places of the continent class for these too, they cover the continents themselves.
// Australia the continent is under Australia the country.
const NOT_CONTINENTS = new Set(["Afro-Eurasia", "Eurasia", "Americas", "Australia"]);

const rank = (p: MVTProperties, def: number): number => (typeof p.rank === "number" ? p.rank : def);

/**
 * Label rules of place names for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): white names with a dark halo, bigger for more important places,
 * as vector map styles for satellite imagery draw them.
 *
 * Rule ids are "continent", "country", "state", "city", "town", "village" and "water".
 * @example
 * new MVTLayer("Places", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     labels: satelliteLabels({ language: "en", villages: false })
 * });
 * @param {ISatelliteLabelsOptions} [options] - Names language, the kinds of places, colors.
 * @returns {IMVTLabelRule[]} -
 */
export function satelliteLabels(options: ISatelliteLabelsOptions = {}): IMVTLabelRule[] {
    const name = getNameGetter(options.language);
    const k = options.scale ?? 1;
    const dots = options.dots ?? true;

    const base: IMVTLabelStyle = {
        face: options.face,
        color: options.textColor ?? "#ffffff",
        // Wide and soft: the names lie on roads and borders, and on bright ground
        haloColor: options.haloColor ?? "rgba(0,0,0,0.8)",
        haloWidth: 1.75,
        haloBlur: 1,
        lineHeight: 1.1
    };

    // A style object per feature kind, the layer keeps the parsed style by the object
    const styles = new Map<string, IMVTLabelStyle>();

    const cached = (key: string, make: () => IMVTLabelStyle): IMVTLabelStyle => {
        let s = styles.get(key);
        if (!s) {
            s = make();
            styles.set(key, s);
        }
        return s;
    };

    const size = (stops: [number, number][]) => ({ stops: stops.map(([z, v]) => [z, v * k] as [number, number]) });

    const rules: IMVTLabelRule[] = [];

    if (options.continents ?? true) {
        rules.push({
            id: "continent",
            layer: "place",
            maxZoom: 3,
            filter: (p) => p.class === "continent" && !NOT_CONTINENTS.has(String(p.name_en || p["name:en"] || p.name)),
            text: name,
            priority: PRIORITY.continent,
            label: {
                ...base,
                size: size([
                    [0, 10],
                    [2.5, 13]
                ]),
                // Continents give way to the countries as the zoom grows
                opacity: {
                    stops: [
                        [0, 0.8],
                        [1.5, 0.6],
                        [3, 0]
                    ]
                },
                weight: "medium",
                textTransform: "uppercase",
                letterSpacing: 0.1,
                maxWidth: 6,
                haloWidth: 1.5
            }
        });
    }

    if (options.countries ?? true) {
        rules.push({
            id: "country",
            layer: "place",
            minZoom: 1,
            maxZoom: 10,
            filter: (p) => p.class === "country",
            text: name,
            priority: (p) => PRIORITY.country - rank(p, 6),
            label: (p) => {
                // Rank 1 are the biggest countries
                const r = Math.min(3, Math.max(1, rank(p, 3)));
                return cached(`country${r}`, () => ({
                    ...base,
                    size: size(
                        r === 1
                            ? [
                                  [1, 10],
                                  [3, 12.5],
                                  [5, 15],
                                  [7, 18],
                                  [9, 22]
                              ]
                            : r === 2
                              ? [
                                    [1, 9.5],
                                    [3, 11.5],
                                    [5, 13.5],
                                    [7, 16],
                                    [9, 19.5]
                                ]
                              : [
                                    [1, 9],
                                    [3, 10.5],
                                    [5, 12.5],
                                    [7, 14],
                                    [9, 17]
                                ]
                    ),
                    weight: "bold",
                    maxWidth: 6
                }));
            }
        });
    }

    if (options.regions ?? true) {
        const regionRank = options.regionRank ?? 2;

        // More important regions come first, style zoom by rank
        const regionZoom = [3.5, 3.5, 5, 6, 6.5, 7, 7.5];

        rules.push({
            id: "state",
            layer: "place",
            minZoom: 3.5,
            maxZoom: 9,
            filter: (p) => (p.class === "state" || p.class === "province") && rank(p, 6) <= regionRank,
            text: name,
            priority: (p) => PRIORITY.state - rank(p, 6),
            label: (p) => {
                const r = Math.min(6, Math.max(1, rank(p, 6)));
                const z = regionZoom[r];
                return cached(`state${r}`, () => ({
                    ...base,
                    size: size([
                        [3, 8.5],
                        [6, 10],
                        [9, 13]
                    ]),
                    opacity: {
                        stops: [
                            [z, 0],
                            [z + 0.5, 0.7]
                        ]
                    },
                    textTransform: "uppercase",
                    letterSpacing: 0.15,
                    maxWidth: 6,
                    haloWidth: 1.5
                }));
            }
        });
    }

    const settlement = (
        key: string,
        stops: [number, number][],
        weight: IMVTLabelStyle["weight"],
        dotRadius: number,
        dotMaxZoom: number
    ) =>
        cached(key, () => ({
            ...base,
            size: size(stops),
            weight,
            maxWidth: 7,
            ...(dots
                ? {
                      anchor: ["left", "right", "bottom", "top"] as IMVTLabelStyle["anchor"],
                      radialOffset: 0.3,
                      dot: {
                          radius: dotRadius,
                          ringWidth: dotRadius >= 3 ? 1.5 : 1.25,
                          maxZoom: dotMaxZoom
                      }
                  }
                : {})
        }));

    if (options.cities ?? true) {
        rules.push({
            id: "city",
            layer: "place",
            minZoom: 2,
            maxZoom: 15,
            filter: (p) => p.class === "city",
            text: name,
            // A capital is shown before the other cities of its rank
            priority: (p) => PRIORITY.city - rank(p, 10) * 4 + (p.capital === 2 ? 6 : 0),
            label: (p) => {
                const r = rank(p, 10);
                const capital = p.capital === 2;

                if (r <= 2 || capital) {
                    return settlement(
                        capital ? "capital" : "city1",
                        [
                            [2, 9.5],
                            [4, 10.5],
                            [6, 12],
                            [8, 15.5],
                            [10, 19],
                            [14, 24]
                        ],
                        "bold",
                        capital ? 3.25 : 2.75,
                        8
                    );
                }

                if (r <= 5) {
                    return settlement(
                        "city2",
                        [
                            [3, 9.5],
                            [5, 10.5],
                            [7, 12.5],
                            [9, 15.5],
                            [12, 20]
                        ],
                        "medium",
                        2.5,
                        8
                    );
                }

                if (r <= 7) {
                    return settlement(
                        "city3",
                        [
                            [4, 9.5],
                            [6, 10],
                            [7, 11.5],
                            [9, 14],
                            [12, 18]
                        ],
                        "medium",
                        2.25,
                        8
                    );
                }

                return settlement(
                    "city4",
                    [
                        [6, 9.5],
                        [7, 10.5],
                        [9, 13],
                        [12, 17]
                    ],
                    "regular",
                    2.25,
                    8
                );
            }
        });
    }

    if (options.towns ?? true) {
        rules.push({
            id: "town",
            layer: "place",
            minZoom: 6,
            maxZoom: 16,
            filter: (p) => p.class === "town",
            text: name,
            priority: (p) => PRIORITY.town - rank(p, 20),
            label: () =>
                settlement(
                    "town",
                    [
                        [6, 9],
                        [7, 10],
                        [9, 11.5],
                        [12, 15],
                        [15, 18]
                    ],
                    "regular",
                    2,
                    9
                )
        });
    }

    if (options.villages ?? true) {
        rules.push({
            id: "village",
            layer: "place",
            minZoom: 9,
            filter: (p) =>
                p.class === "village" ||
                p.class === "suburb" ||
                p.class === "hamlet" ||
                p.class === "quarter" ||
                p.class === "neighbourhood" ||
                p.class === "island",
            text: name,
            priority: (p) => PRIORITY.village - rank(p, 30) - (p.class === "village" ? 0 : 20),
            label: (p) =>
                cached(p.class === "village" ? "village" : "minor", () => ({
                    ...base,
                    size: size([
                        [9, 9.5],
                        [12, p.class === "village" ? 12 : 11],
                        [15, 15]
                    ]),
                    opacity: p.class === "village" ? 1 : 0.85,
                    maxWidth: 7
                }))
        });
    }

    if (options.water ?? true) {
        const waterColor = options.waterColor ?? "#a8d8f8";
        rules.push({
            id: "water",
            layer: "water_name",
            text: name,
            priority: (p) => PRIORITY.water - (p.class === "ocean" ? 0 : p.class === "sea" ? 10 : 20),
            label: (p) => {
                const ocean = p.class === "ocean";
                return cached(ocean ? "ocean" : "water", () => ({
                    ...base,
                    color: waterColor,
                    haloColor: "rgba(0,20,45,0.6)",
                    haloWidth: 1,
                    size: size(
                        ocean
                            ? [
                                  [0, 10.5],
                                  [3, 13],
                                  [6, 16]
                              ]
                            : [
                                  [2, 9.5],
                                  [5, 11.5],
                                  [9, 14]
                              ]
                    ),
                    italic: true,
                    letterSpacing: ocean ? 0.2 : 0.1,
                    lineHeight: 1.3,
                    maxWidth: ocean ? 5 : 6
                }));
            }
        });
    }

    return rules;
}
