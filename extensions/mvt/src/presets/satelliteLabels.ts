import type { IMVTLabelRule, MVTColor } from "../labels/types";
import { SATELLITE_SOFT_STYLE } from "./satelliteStyle";
import { labelRulesFromStyle } from "./styleJson";
import type { IMVTStyle, MVTNameLanguage } from "./styleJson";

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
 * @property {MVTColor} [waterColor="#5cbeff"] - Water names color, "#a8d8f8" in the satellite style.
 * @property {string} [face] - Font face, default is the layer font.
 * @property {IMVTStyle} [style=SATELLITE_SOFT_STYLE] - Style document the rules are made of: SATELLITE_STYLE,
 * or a document of the same rules, kinds and variables.
 */
export interface ISatelliteLabelsOptions {
    language?: MVTNameLanguage;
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
    style?: IMVTStyle;
}

/**
 * Label rules of place names for satellite imagery, for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/): white names with a dark halo, bigger for more important places,
 * as vector map styles for satellite imagery draw them.
 *
 * Street names go along the streets, in capitals.
 *
 * The rules are made of the "labels" of the style document satelliteSoft.json (SATELLITE_SOFT_STYLE), or of the style
 * of the options, the options set its kinds and variables.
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
    return labelRulesFromStyle(options.style || SATELLITE_SOFT_STYLE, {
        kinds: {
            continents: options.continents,
            countries: options.countries,
            regions: options.regions,
            cities: options.cities,
            towns: options.towns,
            villages: options.villages,
            water: options.water,
            streets: options.streets,
            houseNumbers: options.houseNumbers
        },
        variables: {
            textColor: options.textColor,
            // The halo of the street names and the house numbers too
            haloColor: options.haloColor,
            streetHaloColor: options.haloColor,
            waterColor: options.waterColor,
            regionRank: options.regionRank,
            dots: options.dots
        },
        scale: options.scale,
        language: options.language,
        face: options.face
    });
}
