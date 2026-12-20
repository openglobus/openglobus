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
 * @property {boolean} [streets=true] - Street and road names, along the streets.
 * @property {boolean} [houseNumbers=true] - House numbers, on the closest zooms.
 * @property {boolean} [dots=true] - Dots at cities and towns on low zooms, the name is over its dot.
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
    streets?: boolean;
    houseNumbers?: boolean;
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
    village: 100,
    street: 50,
    houseNumber: 10
};

// Streets by the zoom their names come at, as the road labels of the Mapbox styles do. A group has the
// road classes of the OpenMapTiles schema, the text size at the zooms 10 and 18, and the space between letters.
const STREETS: { id: string; classes: string[]; minZoom: number; size: [number, number]; spacing: number }[] = [
    { id: "street-major", classes: ["motorway", "trunk"], minZoom: 10, size: [9, 16], spacing: 0.15 },
    { id: "street-primary", classes: ["primary", "secondary"], minZoom: 12, size: [9, 16], spacing: 0.15 },
    { id: "street-tertiary", classes: ["tertiary"], minZoom: 13, size: [9, 16], spacing: 0.15 },
    { id: "street-minor", classes: ["minor"], minZoom: 13, size: [8, 14], spacing: 0.15 },
    {
        id: "street-service",
        classes: ["service", "track", "raceway", "busway"],
        minZoom: 15,
        size: [6.5, 13],
        spacing: 0.15
    },
    // Streets for walking are paths of the pedestrian subclass in the schema
    { id: "street-pedestrian", classes: ["pedestrian"], minZoom: 12, size: [9, 14], spacing: 0.01 },
    { id: "street-path", classes: ["path"], minZoom: 15, size: [6.5, 13], spacing: 0.01 }
];

// The class of a road for the groups above
const streetClass = (p: MVTProperties): string =>
    p.class === "path" && p.subclass === "pedestrian" ? "pedestrian" : String(p.class);

// And the house numbers of a smaller part of it
const houseNumberDistance = (pitch: number): number =>
    pitch <= 40 ? Infinity : pitch < 50 ? 0.4 : pitch < 55 ? 0.2 : pitch < 60 ? 0 : -0.4;

// A tilted camera has the street names of the near half of the view only, as the Mapbox styles do
const streetDistance = (pitch: number): number => (pitch <= 40 ? Infinity : pitch < 55 ? 1 : pitch < 60 ? 0 : -0.2);

// OpenStreetMap has places of the continent class for these too, they cover the continents themselves.
// Australia the continent is under Australia the country.
const NOT_CONTINENTS = new Set(["Afro-Eurasia", "Eurasia", "Americas", "Australia"]);

const rank = (p: MVTProperties, def: number): number => (typeof p.rank === "number" ? p.rank : def);

/**
 * Label rules of place names for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): white names with a dark halo, bigger for more important places,
 * as vector map styles for satellite imagery draw them.
 *
 * Street names go along the streets, in capitals.
 *
 * Rule ids are "continent", "country", "state", "city", "town", "village" and "water", and for the street
 * names "street-major", "street-primary", "street-tertiary", "street-minor", "street-service",
 * "street-pedestrian" and "street-path", and "housenumber" for the house numbers.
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
                    // The size tells a country from a city, not a heavier weight
                    size: size(
                        r === 1
                            ? [
                                  [1, 12],
                                  [3, 15],
                                  [5, 18],
                                  [7, 21.5],
                                  [9, 26]
                              ]
                            : r === 2
                              ? [
                                    [1, 11.5],
                                    [3, 13.5],
                                    [5, 16],
                                    [7, 19],
                                    [9, 23.5]
                                ]
                              : [
                                    [1, 11],
                                    [3, 12.5],
                                    [5, 15],
                                    [7, 17],
                                    [9, 20.5]
                                ]
                    ),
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

    // All in the regular weight: a more important place has a bigger name
    const settlement = (key: string, stops: [number, number][], dotRadius: number, dotMaxZoom: number) =>
        cached(key, () => ({
            ...base,
            size: size(stops),
            maxWidth: 7,
            ...(dots
                ? {
                      // The name is over its dot
                      anchor: "bottom" as IMVTLabelStyle["anchor"],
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
                            [2, 10.5],
                            [4, 12],
                            [6, 13.5],
                            [8, 17.5],
                            [10, 21.5],
                            [14, 27]
                        ],
                        capital ? 3.25 : 2.75,
                        8
                    );
                }

                if (r <= 5) {
                    return settlement(
                        "city2",
                        [
                            [3, 10],
                            [5, 11],
                            [7, 13.5],
                            [9, 16.5],
                            [12, 21.5]
                        ],
                        2.5,
                        8
                    );
                }

                if (r <= 7) {
                    return settlement(
                        "city3",
                        [
                            [4, 10],
                            [6, 10.5],
                            [7, 12],
                            [9, 15],
                            [12, 19]
                        ],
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

    if (options.streets ?? true) {
        for (let i = 0; i < STREETS.length; i++) {
            const group = STREETS[i];
            const classes = new Set(group.classes);

            rules.push({
                id: group.id,
                layer: "transportation_name",
                placement: "line",
                minZoom: group.minZoom,
                maxAngle: 30,
                maxCenterDistance: streetDistance,
                filter: (p) => classes.has(streetClass(p)),
                text: name,
                priority: PRIORITY.street - i,
                label: {
                    face: options.face,
                    color: options.textColor ?? "#ffffff",
                    haloColor: options.haloColor ?? "rgba(20,20,20,0.9)",
                    haloWidth: 1.5,
                    haloBlur: 0.5,
                    weight: "medium",
                    textTransform: "uppercase",
                    letterSpacing: group.spacing,
                    padding: 1,
                    size: size([
                        [10, group.size[0]],
                        [18, group.size[1]]
                    ])
                }
            });
        }
    }

    if (options.houseNumbers ?? true) {
        rules.push({
            id: "housenumber",
            layer: "housenumber",
            // As the Mapbox styles: on the closest zooms, a few of them, each with space around
            minZoom: 17,
            maxCenterDistance: houseNumberDistance,
            text: "housenumber",
            priority: PRIORITY.houseNumber,
            label: {
                face: options.face,
                color: options.textColor ?? "#ffffff",
                haloColor: options.haloColor ?? "rgba(20,20,20,0.9)",
                haloWidth: 1.5,
                haloBlur: 0.5,
                // Small digits on bright roofs
                weight: "bold",
                maxWidth: 10,
                padding: 20,
                size: size([
                    [18, 11],
                    [20, 13]
                ])
            }
        });
    }

    return rules;
}
