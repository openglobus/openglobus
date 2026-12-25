# @openglobus/ext-mvt

Mapbox Vector Tiles for [openglobus](https://github.com/openglobus/openglobus): place names, borders, roads
and water over satellite imagery, the way vector map styles for satellite imagery show them.

Names

- wrapped text with a halo, sized by the zoom and by the importance of the place
- dots at cities, the name over its dot
- names that overlap more important ones are hidden, they fade in and out
- a tilted camera has no names near the horizon, where they would crowd
- mountains hide the names of the places behind them
- street names go along the streets letter by letter, and follow them on the screen when the camera moves
- house numbers on the closest zooms
- one draw call for all the names
- in Arial by default, with all the Latin (Western, Central European, Vietnamese), Greek and Cyrillic letters;
  Google Sans with the same letters comes with the extension too

Lines (borders, roads, rivers)

- drawn as lines every frame, not as a picture of them: as sharp at any zoom, their width is in screen pixels
  and follows the zoom smoothly
- they lie on the terrain: a line takes the surface of the terrain tiles under it, hills hide what is behind them
- a tilted camera has them fading out toward the horizon, where they would run into one another
- solid or dashed, any width and color by the zoom

Polygons (water)

- drawn into textures of the terrain tiles, so they cover the terrain as the imagery does
- the seas, the lakes and the wide rivers are evened with a dark blue on far zooms, which goes away
  on close ones, where the water itself is seen

Tiles are decoded and meshed in a worker.

## Usage

```js
import { Globe, Bing } from "@openglobus/og";
import {
    MVTLayer,
    presetLabels,
    presetLines,
    presetFills,
    OPENFREEMAP_TILEJSON,
    OPENFREEMAP_ATTRIBUTION
} from "@openglobus/ext-mvt";

const globe = new Globe({ target: "globe", layers: [new Bing()] });

globe.planet.addLayer(
    new MVTLayer("Place names", {
        tileJson: OPENFREEMAP_TILEJSON,
        attribution: OPENFREEMAP_ATTRIBUTION,
        labels: presetLabels({ language: "en" }),
        lines: presetLines(),
        fills: presetFills(),
        // Where the fonts directory of the package is served from
        fontsSrc: "/assets/ext-mvt/fonts"
    })
);
```

The font atlases are in `dist/fonts` of the package: Arial (`ARIAL_FONT`, the default) and Google Sans
(`GOOGLE_SANS_FONT`, `font: GOOGLE_SANS_FONT` takes it, `presetLabels({ face: GOOGLE_SANS_FONT })` for the names
of the preset only). Serve that directory and give its url as `fontsSrc`. Without it the layer looks for `fonts`
next to the module it is imported from, and when the font can't be loaded it uses `arial` of the engine, which has
few accented Latin letters: the others are drawn as their base letters, "Rīga" as "Riga".

The package is also an extension that can be loaded at runtime, its classes are in the exports:

```js
import * as og from "@openglobus/og";

const { exports } = await globe.extensions.load("https://example.com/ext-mvt/index.js", { og });
const layer = new exports.MVTLayer("Place names", {
    tileJson: exports.OPENFREEMAP_TILEJSON,
    labels: exports.presetLabels(),
    fontsSrc: "https://example.com/ext-mvt/fonts"
});
```

## The presets

`presetLabels(options)`, `presetLines(options)` and `presetFills(options)` return rules for tiles of the
[OpenMapTiles schema](https://openmaptiles.org/schema/), e.g. the free tiles of [OpenFreeMap](https://openfreemap.org).
They make the rules of a style document (see [Styles in JSON](#styles-in-json)): the satellite style, `SATELLITE_STYLE`,
unless the `style` option gives another one. The options set the kinds and the variables of the style; the defaults
below are the ones of the satellite style.

```js
labels: presetLabels({ style: myStyle, villages: false })
```

Names, `presetLabels`:

| Option | Default | |
|---|---|---|
| `language` | `"en"` | `"en"`, `"latin"` (names in Latin letters), `"local"`, a language code (`"de"`), or a function of the feature properties |
| `continents`, `countries`, `regions`, `cities`, `towns`, `villages`, `water` | `true` | Kinds of places |
| `streets` | `true` | Street and road names, along the streets |
| `houseNumbers` | `true` | House numbers, from the zoom 17 |
| `regionRank` | `2` | Least important regions shown, 1 to 6 |
| `dots` | `true` | Dots at cities and towns below zoom 8, under their names |
| `scale` | `1` | Text size multiplier |
| `textColor`, `haloColor`, `waterColor` | white, dark, blue | Colors |
| `face` | layer font | Font face |

The rules have ids (`continent`, `country`, `state`, `city`, `town`, `village`, `water`, and for the streets
`street-major`, `street-primary`, `street-tertiary`, `street-minor`, `street-service`, `street-pedestrian`,
`street-path`, and `housenumber`). Street names come by the road class as in the Mapbox styles: motorways
from the zoom 10, main roads from 12, streets from 13, the rest from 15. House numbers come at 17, a few of them,
each with space around.

Borders, roads and rivers, `presetLines`:

| Option | Default | |
|---|---|---|
| `borders` | `true` | Country borders |
| `regionBorders` | `true` | Borders of states and provinces (administrative level 4), dashed, from the zoom 3 |
| `maritimeBorders` | `false` | Country borders in the sea, dashed: the outer edge of the territorial waters and the borders between the waters of two countries |
| `roads` | `true` | Motorways, trunk and primary roads |
| `minorRoads` | `true` | The other roads and streets, on close zooms |
| `rivers` | `true` | Rivers and canals, from the zoom 5 |
| `streams` | `true` | Streams, from the zoom 12, thinner and fainter. They are drawn when the rivers are |
| `scale` | `1` | Line width multiplier |
| `borderColor`, `regionBorderColor`, `roadColor`, `maritimeColor` | light orange, the country borders see-through; bluish gray, see-through; light blue | Colors. The roads aren't white, so the white names over them stay readable |
| `riverColor` | blue, `"#5cbeff"` | Rivers and streams color |
| `roadOpacity` | `1` | Roads opacity multiplier |

The rules have ids (`stream`, `river`, `road-minor`, `road-middle`, `road-primary`, `road-major`,
`border-maritime`, `border-region`, `border-country`), they are in the drawing order: streams and rivers under roads,
roads under borders, borders in the sea and of regions under the country borders on land. A river is a line along
its whole way: a narrow one is its line only, a wide one has it in the middle of its water, which `presetFills` draws.

Water, `presetFills`:

| Option | Default | |
|---|---|---|
| `waterAreas` | `true` | Seas, lakes and wide rivers |
| `waterAreaColor` | dark blue, `"#2e5060"` | Color |
| `waterAreaOpacity` | `1` | Opacity multiplier |

The rule has the id `water-area`. The imagery of the water has waves, sun glints and seams of its pictures:
the color evens it at the opacity 0.8 up to the zoom 10 and is gone at the zoom 16, as in the Mapbox satellite
style. A layer without `fills` has no textures of its own.

`layer.setLabelRules(presetLabels(newOptions))`, `layer.setLineRules(presetLines(newOptions))` and
`layer.setFillRules(presetFills(newOptions))` apply other options without loading the tiles again.

## Styles in JSON

The styles of the presets are style documents. The satellite one, the default, is
[`src/presets/satellite.json`](src/presets/satellite.json), exported as `SATELLITE_STYLE`: the colors, sizes, widths,
filters and priorities of all its rules are there, and the options of the presets set its `kinds` and `variables`.
`labelRulesFromStyle(style, options)`, `lineRulesFromStyle(style, options)` and `fillRulesFromStyle(style, options)`
make the rules of it, or of your own document of the same form:

```js
const style = await (await fetch("/styles/my-style.json")).json();

new MVTLayer("Overlay", {
    tileJson: OPENFREEMAP_TILEJSON,
    labels: labelRulesFromStyle(style, { language: "de", kinds: { villages: false }, variables: { textColor: "#ffe" } }),
    lines: lineRulesFromStyle(style, { scale: 1.5 }),
    fills: fillRulesFromStyle(style)
});
```

A document has `version: 1`, `variables`, `kinds` (on by default or not), shared label `styles`, and the `labels`,
`lines` and `fills` rules. A rule is a rule of the layer with data where the layer takes functions:

| | |
|---|---|
| `"@name"` | The value of a variable, anywhere |
| `kind` | A kind, or a list of them: the rule is made when they are all on |
| `filter` | Conditions on the properties, all of them hold: `"city"` is the value, `["state", "province"]` the values it may have, `{ "not": "tunnel" }`, `{ "min": 1, "max": 3, "default": 6 }` of a number (`default` for a feature without it), `{ "truthy": false }`. `"name_en\|name"` is the first of the properties a feature has, `"any": [filter, ...]` is one of the filters |
| `text` | `"$name"`, the name in the language of the options, or the property with the text |
| `priority` | A number, or `{ "base": 400, "by": [{ "property": "rank", "default": 10, "factor": -4 }, { "property": "capital", "values": { "2": 6 }, "default": 0 }] }` |
| `label` | A style, or `{ "variants": [{ "when": filter, "style": style }, ...] }`: the first one the feature passes |
| style | The label style of the layer, `"extends": "name"` of `styles`, and `"if": { "variable": { ... } }` adds values while the variable is on |
| `maxCenterDistance` | A number, `null` for none, or `{ "pitch": [[0, null], [40, 1], [60, -0.2]] }`: a distance from a camera pitch on |
| `opacityScale` | Of a line or a fill rule: multiplies its opacity, a variable mostly (`"@roadOpacity"`) |

`scale` of the options multiplies the label sizes or the line widths, `face` is the font of all the label styles.
A wrong document throws an error that tells the rule and what is wrong in it.

## Your own rules

A rule makes labels of the point features of a source layer. Sizes and opacities can depend on the zoom:
a constant, `{ stops, base }` as an `interpolate` of the Mapbox style spec, or a function.

```js
new MVTLayer("Peaks", {
    url: "https://example.com/tiles/{z}/{x}/{y}.pbf",
    labels: [
        {
            id: "peak",
            layer: "mountain_peak",
            minZoom: 9,
            filter: (p) => p.rank <= 2,
            text: (p) => `${p.name}\n${p.ele} m`,
            priority: (p) => -p.rank,
            label: {
                size: { stops: [[9, 10], [14, 15]] },
                color: "#ffe8b0",
                haloColor: "rgba(0,0,0,0.8)",
                haloWidth: 1.25,
                weight: "medium",
                maxWidth: 8,
                anchor: ["top", "bottom"],
                dot: { radius: 2 }
            }
        }
    ]
});
```

The zoom is the one of Mapbox GL and MapLibre styles (a 512 px world at zoom 0), `layer.getStyleZoom()` returns it.
It is by the distance to the ground the camera looks at, the terrain: a city in the mountains has its closest
zooms as one at the sea has. Tiles of the deepest zoom of the source are drawn on every zoom over it, so a rule
may start above it, as the house numbers do.

Label style: `face`, `size`, `opacity`, `color`, `haloColor`, `haloWidth`, `haloBlur`, `weight`
(`"regular"`, `"medium"`, `"bold"`), `italic`, `textTransform`, `letterSpacing`, `lineHeight`, `maxWidth`,
`justify`, `anchor` (one or several to try), `radialOffset`, `offset`, `padding`, `dot`, `allowOverlap`.

A rule with `placement: "line"` puts the text along the line features of its layer, as a street name:

```js
{
    id: "river-name",
    layer: "waterway",
    placement: "line",
    minZoom: 11,
    // Pixels between the names of a line, and how much the line may turn within a letter, degrees
    spacing: 300,
    maxAngle: 30,
    label: { size: 12, italic: true, color: "#a8d8f8", letterSpacing: 0.1 }
}
```

The text is one line. A line has its name in the middle, and more of them between as the camera gets closer,
so a name stays where it is. It isn't shown where the line is too short for it or turns too sharply, and the
same name isn't repeated closer than `spacing` on other pieces of the street. Its letters stand upright on
the screen and follow the line as the camera moves and tilts.

`maxCenterDistance` of a rule is the one of the layer for its labels only, a number or a function of the camera
pitch in degrees. The street names of the preset have it: a tilted camera shows them in the near half of the view.

Lines and polygons have rules of their own, drawn in the order they are given, polygons under lines:

```js
new MVTLayer("Rivers and parks", {
    url: "https://example.com/tiles/{z}/{x}/{y}.pbf",
    lines: [
        {
            id: "river",
            layer: "waterway",
            minZoom: 8,
            filter: (p) => p.class === "river",
            color: "#7fc4ff",
            opacity: 0.8,
            // Pixels on the screen
            width: { stops: [[8, 0.75], [14, 3]] },
            dash: [6, 3]
        }
    ],
    fills: [{ id: "park", layer: "park", color: "rgba(60, 200, 90, 0.3)" }]
});
```

A line rule has `layer`, `minZoom`, `maxZoom`, `filter`, `color`, `opacity`, `width`, `dash`; a fill rule the same
without `width` and `dash`. `opacity` and `width` are zoom values without the function form: a rule draws all its
features the same way, give the features that differ rules of their own. A filter is called once for the features
with the same properties.

Layer options besides the ones of a vector layer: `url` or `tileJson`, `labels`, `lines`, `fills`, `declutter`,
`declutterPadding`, `declutterStrength`, `declutterInterval`, `labelScale`, `fadeDuration`, `maxCenterDistance`,
`terrainOcclusion`, `font`, `fontsSrc`, `lodSize`, `maxCachedTiles`, `tileBuildBudget`, `depthTest`, `pageSize`,
`maxPages`, `pageBudget` (the last three are of the polygon textures).

`maxCenterDistance` is for a tilted camera: names farther from the place it looks at than this are hidden,
so a strip under the horizon stays free of them, and the lines fade out around the same distance. It is in screen
heights, as `distance-from-center` of the Mapbox style spec, and 2 by default, the value Mapbox styles have.
`Infinity` shows all the names and keeps the lines whole. It can be set later: `layer.maxCenterDistance = 3`.

`terrainOcclusion` hides the names behind the terrain, it is on by default: a town behind a mountain has no name
drawn over the mountain. A name is hidden whole, by the place its point is at, and fades as the other hidden names
do; a hidden name takes no place, the names around it may have it. The layer finds such names by the depth
of the terrain the engine draws in every frame: it is read back a few times a second while the view or the terrain
changes, so a name follows a moving camera with a short delay. It needs the reverse depth of the planet camera,
the default one, and the names on the terrain (`clampToGround`, the default too). It can be set later:
`layer.terrainOcclusion = false`.

The layer mouse events (`lclick`, `mouseenter`, ...) come with the label under the cursor:
`e.pickingObject.properties` are the properties of its feature. Names along lines, lines and polygons
aren't picked, and don't hide what is under them from picking.

Entities with a `geometry` added to the layer as to a vector layer aren't drawn: the layer draws
its own polygons in their place.

## Development

```sh
# In the repository root: the engine the extension is built and tested against
npm install && npm run build

cd extensions/mvt
npm install
npm run build        # dist/index.js, the types and dist/fonts
npm run fonts        # makes the font atlases again, needs fonts/msdf-atlas-gen of the repository
                     # fonts/build.sh other.ttf Other-Face makes an atlas of another font
                     # fonts/build.sh sandbox makes the fonts of the demo font selector, in sandbox/fonts

cd ../.. && npm run serve
# http://localhost:3000/extensions/mvt/mvt.html
```

The tests are run with the tests of the engine, `npm test` in the repository root.

The style editor is a page of its own, `styleEditor.html` next to the demo
(http://localhost:3000/extensions/mvt/styleEditor.html, or the "Style editor" link of the demo, which opens it
at the view of the demo). The color, the width and the opacity by the zoom, the dash and the zooms of every line rule
of the presets, the color, the opacity and the zooms of the water, and the colors, the halo, the weight, the letters
and the sizes by the zoom of every label rule are changed there and seen at once. The list has all the rules of the
presets, also the ones turned off on the page, as the sea borders at first: they are dimmed, marked "off", and are
changed as the others, the change is seen when they are turned on. What is changed is kept in the browser, and shown
as JSON by the rule id, to take it to another browser. "export" saves `satellite.json`, the style document
of the presets with the changes in it: put it in place of `src/presets/satellite.json` and build, and the presets
are the ones of the editor.
A changed rule has its values in it instead of the variables, a hidden rule isn't in it, the other rules and the
shared styles stay as they are. The demo draws the presets as they are. The scripts of the pages are in `sandbox/`,
the package has neither the pages nor them.

## Fonts

`npm run fonts` makes both atlases, `bash fonts/build.sh arial` or `bash fonts/build.sh googlesans` one of them.

The labels are drawn with Arial by default. Its atlas is made of `fonts/arial.ttf` of the repository, the file the
`arial` atlas of the engine is made of, with more letters: the ones of `fonts/charset.txt`, as Google Sans has.
Arial is a trademark of The Monotype Corporation.

The other font is [Google Sans](https://fonts.google.com/specimen/Google+Sans), which is under the SIL Open Font
License 1.1. The atlas is made of it, the license is next to it (`OFL-GoogleSans.txt`).
Google and Google Sans are trademarks of Google LLC, the extension isn't affiliated with Google.

The Google Sans atlas is the regular weight at the grade -50, the lightest one: white letters on dark ground look
heavier than they are, and the grade makes their strokes thinner without changing their width.
`GRAD=0 bash fonts/build.sh googlesans` makes the atlas with another grade (-50 to 200), `WGHT` sets the weight
(400 to 700). The variable font it is made of is `fonts/GoogleSans[GRAD,opsz,wght].ttf`,
from https://github.com/google/fonts/tree/main/ofl/googlesans.

## Not yet

Road shields and icons, picking of street names, lines and polygons, Mapbox style documents,
scripts other than Latin, Greek and Cyrillic.
