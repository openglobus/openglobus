import type { IMVTLabelRule, MVTColor } from "../labels/types";
import { SATELLITE_STYLE } from "./styles";
import { labelRulesFromStyle } from "./styleJson";
import type { IMVTStyle, MVTNameLanguage } from "./styleJson";

/**
 * Options of the label preset: what is named, in which language, and the colors.
 * The defaults written here are the ones of the satellite style, another style has its own.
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
 * @property {MVTColor} [waterColor="#5cbeff"] - Water names color.
 * @property {string} [face] - Font face, default is the layer font.
 * @property {IMVTStyle} [style=SATELLITE_STYLE] - Style document the rules are made of: a style with the kinds
 * and the variables the options set.
 */
export interface IPresetLabelsOptions {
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
 * Label rules of place names, street names and house numbers for vector tiles of the OpenMapTiles schema
 * (https://openmaptiles.org/schema/), made of the "labels" of a style document: the options set its kinds
 * and variables.
 *
 * The style is the satellite style (SATELLITE_STYLE, satellite.json) unless the options give another one:
 * white names with a dark halo, bigger for more important places, as vector map styles for satellite imagery
 * draw them. Street names go along the streets, in capitals.
 *
 * Rule ids of the satellite style are "continent", "country", "state", "city", "town", "village" and "water",
 * and for the street names "street-major", "street-primary", "street-tertiary", "street-minor", "street-service",
 * "street-pedestrian" and "street-path", and "housenumber" for the house numbers.
 * @example
 * new MVTLayer("Places", {
 *     tileJson: OPENFREEMAP_TILEJSON,
 *     labels: presetLabels({ language: "en", villages: false })
 * });
 * @param {IPresetLabelsOptions} [options] - Names language, the kinds of places, colors, the style.
 * @returns {IMVTLabelRule[]} -
 */
export function presetLabels(options: IPresetLabelsOptions = {}): IMVTLabelRule[] {
    return labelRulesFromStyle(options.style || SATELLITE_STYLE, {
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
