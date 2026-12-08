# @openglobus/ext-mvt

Mapbox Vector Tiles for [openglobus](https://github.com/openglobus/openglobus): place names, borders and roads
over satellite imagery, the way vector map styles for satellite imagery show them.

Names

- wrapped text with a halo, sized by the zoom and by the importance of the place
- dots at cities, the name beside its dot on the side that is free
- names that overlap more important ones are hidden, they fade in and out
- a tilted camera has no names near the horizon, where they would crowd
- one draw call for all the names
- its own font with Latin (Western, Central European, Vietnamese), Greek and Cyrillic letters

Lines (borders, roads)

- drawn as lines every frame, not as a picture of them: as sharp at any zoom, their width is in screen pixels
  and follows the zoom smoothly
- they lie on the terrain: a line takes the surface of the terrain tiles under it, hills hide what is behind them
- a tilted camera has them fading out toward the horizon, where they would run into one another
- solid or dashed, any width and color by the zoom

Polygons are drawn into textures of the terrain tiles. Tiles are decoded and meshed in a worker.

## Usage

```js
import { Globe, Bing } from "@openglobus/og";
import {
    MVTLayer,
    satelliteLabels,
    satelliteLines,
    OPENFREEMAP_TILEJSON,
    OPENFREEMAP_ATTRIBUTION
} from "@openglobus/ext-mvt";

const globe = new Globe({ target: "globe", layers: [new Bing()] });

globe.planet.addLayer(
    new MVTLayer("Place names", {
        tileJson: OPENFREEMAP_TILEJSON,
        attribution: OPENFREEMAP_ATTRIBUTION,
        labels: satelliteLabels({ language: "en" }),
        lines: satelliteLines(),
        // Where the fonts directory of the package is served from
        fontsSrc: "/assets/ext-mvt/fonts"
    })
);
```

The font atlas is in `dist/fonts` of the package. Serve that directory and give its url as `fontsSrc`.
Without it the layer looks for `fonts` next to the module it is imported from, and when the font can't be
loaded it uses the `arial` of the engine, which lacks most accented letters.

The package is also an extension that can be loaded at runtime, its classes are in the exports:

```js
import * as og from "@openglobus/og";

const { exports } = await globe.extensions.load("https://example.com/ext-mvt/index.js", { og });
const layer = new exports.MVTLayer("Place names", {
    tileJson: exports.OPENFREEMAP_TILEJSON,
    labels: exports.satelliteLabels(),
    fontsSrc: "https://example.com/ext-mvt/fonts"
});
```

## The presets

`satelliteLabels(options)` and `satelliteLines(options)` return rules for tiles of the
[OpenMapTiles schema](https://openmaptiles.org/schema/), e.g. the free tiles of [OpenFreeMap](https://openfreemap.org).

Names, `satelliteLabels`:

| Option | Default | |
|---|---|---|
| `language` | `"en"` | `"en"`, `"latin"` (names in Latin letters), `"local"`, a language code (`"de"`), or a function of the feature properties |
| `continents`, `countries`, `regions`, `cities`, `towns`, `villages`, `water` | `true` | Kinds of places |
| `regionRank` | `2` | Least important regions shown, 1 to 6 |
| `dots` | `true` | Dots at cities and towns below zoom 8 |
| `scale` | `1` | Text size multiplier |
| `textColor`, `haloColor`, `waterColor` | white, dark, light blue | Colors |
| `face` | layer font | Font face |

The rules have ids (`continent`, `country`, `state`, `city`, `town`, `village`, `water`).

Borders and roads, `satelliteLines`:

| Option | Default | |
|---|---|---|
| `borders` | `true` | Country borders |
| `regionBorders` | `true` | Borders of states and provinces, dashed |
| `roads` | `true` | Motorways, trunk and primary roads |
| `minorRoads` | `true` | The other roads and streets, on close zooms |
| `scale` | `1` | Line width multiplier |
| `borderColor`, `roadColor` | reddish, white | Colors |
| `roadOpacity` | `1` | Roads opacity multiplier |

The rules have ids (`road-minor`, `road-middle`, `road-primary`, `road-major`, `border-region`, `border-country`),
they are in the drawing order: roads under borders.

`layer.setLabelRules(satelliteLabels(newOptions))` and `layer.setLineRules(satelliteLines(newOptions))`
apply other options without loading the tiles again.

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

Label style: `face`, `size`, `opacity`, `color`, `haloColor`, `haloWidth`, `haloBlur`, `weight`
(`"regular"`, `"medium"`, `"bold"`), `italic`, `textTransform`, `letterSpacing`, `lineHeight`, `maxWidth`,
`justify`, `anchor` (one or several to try), `radialOffset`, `offset`, `padding`, `dot`, `allowOverlap`.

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
`font`, `fontsSrc`, `lodSize`, `maxCachedTiles`, `tileBuildBudget`, `depthTest`, `pageSize`, `maxPages`, `pageBudget`
(the last three are of the polygon textures).

`maxCenterDistance` is for a tilted camera: names farther from the place it looks at than this are hidden,
so a strip under the horizon stays free of them, and the lines fade out around the same distance. It is in screen
heights, as `distance-from-center` of the Mapbox style spec, and 2 by default, the value Mapbox styles have.
`Infinity` shows all the names and keeps the lines whole. It can be set later: `layer.maxCenterDistance = 3`.

The layer mouse events (`lclick`, `mouseenter`, ...) come with the label under the cursor:
`e.pickingObject.properties` are the properties of its feature. Lines and polygons aren't picked,
and don't hide what is under them from picking.

Entities with a `geometry` added to the layer as to a vector layer aren't drawn: the layer draws
its own polygons in their place.

## Development

```sh
# In the repository root: the engine the extension is built and tested against
npm install && npm run build

cd extensions/mvt
npm install
npm run build        # dist/index.js, the types and dist/fonts
npm run fonts        # makes the font atlas again, needs fonts/msdf-atlas-gen of the repository

cd ../.. && npm run serve
# http://localhost:3000/extensions/mvt/mvt.html
```

The tests are run with the tests of the engine, `npm test` in the repository root.

## Not yet

Labels along lines, road shields and icons, picking of lines and polygons, Mapbox style documents,
scripts other than Latin, Greek and Cyrillic.
