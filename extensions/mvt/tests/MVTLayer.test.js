import { EPSG3857, EPSG4326, LonLat, Vec3, wgs84 } from "@openglobus/og";
import { MVTLayer } from "../src/MVTLayer";
import { decodeMVTFeatures } from "../src/tile/decodeMVTFeatures";
import { MVT_POINT } from "../src/tile/VectorTile";
import { encodeDrapeTile, FILL_RULES, LINE_RULES } from "./drapeFixtures";
import { createFakeAtlas } from "./fakeAtlas";
import { command, encodeTile, zigzag } from "./pbfWriter";

// No worker by default, tiles are decoded right away
const mocks = vi.hoisted(() => ({ worker: null }));
vi.mock("../src/tile/MVTWorker", () => ({ getMVTWorker: () => mocks.worker }));

afterEach(() => {
    mocks.worker = null;
    vi.restoreAllMocks();
});

let nodeId = 0;

// A rendered node with its ancestors up to zoom 0. distance is from the camera to the node,
// the screen center is 1000 away.
function node(z, x, y, { projection = EPSG3857, distance = 1000 } = {}) {
    let parent = null;
    for (let i = 0; i <= z; i++) {
        const d = z - i;
        const n = {
            __id: ++nodeId,
            nodeId: nodeId,
            parentNode: parent,
            nodes: [],
            segment: {
                tileZoom: i,
                tileX: x >> d,
                tileY: y >> d,
                _projection: projection,
                terrainReady: false,
                initialized: true,
                // Materials of the layers by the layer id, as the terrain keeps them
                materials: [],
                planet: { renderer: null },
                lodCenter: { d: distance },
                // The point stays on the ellipsoid
                getTerrainPoint: (xyz, merc, res) => res.copy(xyz)
            }
        };
        n.segment.node = n;
        if (parent) {
            parent.nodes.push(n);
        }
        parent = n;
    }
    return parent;
}

// Events as the engine ones: a function is added once
function createEvents() {
    const handlers = new Map();
    return {
        handlers,
        on: (name, callback) => {
            const list = handlers.get(name) || [];
            if (list.indexOf(callback) === -1) {
                list.push(callback);
            }
            handlers.set(name, list);
        },
        off: (name, callback) => {
            const list = handlers.get(name) || [];
            const i = list.indexOf(callback);
            if (i !== -1) {
                list.splice(i, 1);
            }
        },
        dispatch: (name) => (handlers.get(name) || []).forEach((cb) => cb())
    };
}

// Stands in for the planet: rendered nodes, a tile loader that keeps requests until answered,
// a renderer without WebGL and a font atlas with a loaded font
function createPlanet() {
    const requests = [];
    const atlas = createFakeAtlas();

    const renderer = {
        isInitialized: () => true,
        handler: { canvas: { clientWidth: 800, clientHeight: 600, width: 800, height: 600 }, gl: null, programs: {} },
        fontAtlas: {
            atlasIndexes: {},
            atlasesArr: [atlas],
            getFullIndex: (face) => face.trim().toLowerCase(),
            getFontIndex: () => Promise.resolve(0)
        },
        events: createEvents(),
        requestRedraw: vi.fn(),
        assignPickingColor: vi.fn((obj) => {
            obj._pickingColorU = new Float32Array([0.1, 0.2, 0.3]);
        }),
        clearPickingColor: vi.fn()
    };

    const planet = {
        quadTreeStrategy: { _renderedNodes: [], quadTreeList: [], minCurrZoom: 0, maxCurrZoom: 12 },
        layerLock: { isFree: () => true },
        updateVisibleLayers: vi.fn(),
        _tileLoader: {
            // Like Loader, the filter is checked when the request starts, which may be right away
            load: (params, callback) =>
                params.filter && !params.filter(params)
                    ? callback({ status: "abort" })
                    : requests.push({ params, callback }),
            abort: vi.fn(),
            getRequestCounter: () => requests.length
        },
        ellipsoid: wgs84,
        _clearLayerMaterial: vi.fn(),
        camera: {
            width: 800,
            height: 600,
            eye: { x: 0, y: 0, z: 0, distance: (center) => center.d },
            events: createEvents(),
            frustums: [{ projectionViewMatrix: { _m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }]
        },
        renderer
    };

    return { planet, requests, renderer, atlas };
}

function createLayer(options = {}, env = createPlanet()) {
    const { planet, requests, renderer } = env;

    const layer = new MVTLayer("mvt", {
        url: "https://{s}.tiles/{z}/{x}/{y}.pbf",
        // The font comes from the font atlas of the renderer
        fontsSrc: null,
        // No fades, a placed label is shown at once
        fadeDuration: 0,
        // A pass in every frame
        declutterInterval: 0,
        ...options
    });

    layer._planet = planet;

    const view = { zoom: 10 };

    // The camera of the tests has no view, the style zoom is given
    layer._getCameraStyleZoom = () => {
        layer._viewDistance = 1000;
        return view.zoom;
    };

    // No horizon either, see the horizon tests
    layer._updateHorizon = () => {};

    // Labels in a row, 150 px apart, by the feature order
    layer._projectLabel = (label, out) => {
        out[0] = 100 + label.order * 150;
        out[1] = 100;
        return true;
    };

    const frame = (nodes) => {
        planet.quadTreeStrategy._renderedNodes = nodes;
        layer.collectVisibleCollections([]);
    };

    const respond = (url, status = "ready", data = new ArrayBuffer(0)) => {
        const i = requests.findIndex((r) => r.params.src.endsWith(url));
        expect(i).toBeGreaterThan(-1);
        const [r] = requests.splice(i, 1);
        r.callback(status === "ready" ? { status, data } : { status });
    };

    const shown = () => layer._shownTiles.map((t) => t.key).sort();

    const requested = () => requests.map((r) => r.params.src.split("/").slice(-3).join("/"));

    const drawn = () => layer._placement.states.map((s) => s.label.text).sort();

    return { layer, planet, renderer, requests, view, frame, respond, shown, requested, drawn };
}

// The font of the test renderer is ready in a microtask
const fontLoaded = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

describe("MVTLayer tiles", () => {
    test("takes the tiles a zoom deeper than the style zoom by default", () => {
        const { requested, frame, view } = createLayer();
        view.zoom = 10.3;
        frame([node(12, 2326, 1250), node(12, 2327, 1250)]);
        expect(requested()).toEqual(["11/1163/625.pbf"]);
    });

    test("lodSize 1024 takes the tiles of the style zoom, as maps of 512 px tiles do", () => {
        const { requested, frame, view } = createLayer({ lodSize: 1024 });
        view.zoom = 10.3;
        frame([node(12, 2326, 1250)]);
        expect(requested()).toEqual(["10/581/312.pbf"]);

        view.zoom = 11;
        frame([node(12, 2326, 1250)]);
        expect(requested()).toEqual(["10/581/312.pbf", "11/1163/625.pbf"]);
    });

    test("lodSize 256 takes the tiles two zooms deeper", () => {
        const { requested, frame, view } = createLayer({ lodSize: 256 });
        view.zoom = 10.3;
        frame([node(13, 4652, 2500)]);
        expect(requested()).toEqual(["12/2326/1250.pbf"]);
    });

    test("uses the rendered node when it is coarser than the wanted zoom", () => {
        const { requested, frame, view } = createLayer();
        view.zoom = 10.3;
        frame([node(8, 145, 78)]);
        expect(requested()).toEqual(["8/145/78.pbf"]);
    });

    test("takes coarser tiles far from the camera", () => {
        const { requested, frame, view } = createLayer();
        view.zoom = 10.3;
        frame([
            // A bit farther than the screen center keeps the zoom
            node(12, 2326, 1250, { distance: 1300 }),
            // Four times farther is two zooms, half a zoom is forgiven
            node(12, 2400, 1250, { distance: 4000 })
        ]);
        expect(requested()).toEqual(["11/1163/625.pbf", "9/300/156.pbf"]);
    });

    test("stays inside the native zooms", () => {
        let { requested, frame, view } = createLayer({ maxNativeZoom: 14 });
        view.zoom = 16.5;
        frame([node(17, 74432, 40000), node(17, 74433, 40000)]);
        expect(requested()).toEqual(["14/9304/5000.pbf"]);

        ({ requested, frame, view } = createLayer({ minNativeZoom: 5 }));
        view.zoom = 2;
        frame([node(6, 36, 19), node(4, 9, 4)]);
        // The z4 node has no tile at the native zooms
        expect(requested()).toEqual(["5/18/9.pbf"]);
    });

    test("requests a tile once for the nodes it covers", () => {
        const { requests, frame, view } = createLayer();
        view.zoom = 9.5;
        frame([node(12, 2326, 1250), node(12, 2327, 1250), node(12, 2326, 1251), node(12, 2327, 1251)]);
        frame([node(12, 2326, 1250), node(12, 2327, 1250)]);
        expect(requests.length).toBe(1);
        expect(requests[0].params.type).toBe("arrayBuffer");
    });

    test("skips nodes that aren't Web Mercator", () => {
        const { requests, frame } = createLayer();
        frame([node(5, 3, 2, { projection: EPSG4326 })]);
        expect(requests.length).toBe(0);
    });

    test("draws the nearest loaded ancestor while a tile loads", () => {
        const { frame, respond, shown, view } = createLayer({ lodSize: 1024 });

        view.zoom = 9;
        frame([node(9, 290, 156)]);
        respond("/9/290/156.pbf");
        frame([node(9, 290, 156)]);
        expect(shown()).toEqual(["9/290/156"]);

        view.zoom = 11;
        frame([node(11, 1163, 625)]);
        expect(shown()).toEqual(["9/290/156"]);

        respond("/11/1163/625.pbf");
        frame([node(11, 1163, 625)]);
        expect(shown()).toEqual(["11/1163/625"]);
    });

    test("missing tiles are drawn empty, aborted ones are requested again", () => {
        const { layer, requests, frame, respond, shown } = createLayer({ lodSize: 1024 });

        frame([node(10, 582, 312), node(10, 583, 312)]);
        respond("/10/582/312.pbf", "error");
        respond("/10/583/312.pbf", "abort");
        frame([node(10, 582, 312), node(10, 583, 312)]);

        expect(shown()).toEqual(["10/582/312"]);
        expect(layer._tiles.get("10/582/312").labels).toEqual([]);
        expect(requests.map((r) => r.params.src.split("/").slice(-3).join("/"))).toEqual(["10/583/312.pbf"]);
    });

    test("builds loaded tiles within the frame time budget", () => {
        const { layer, frame, respond } = createLayer({ lodSize: 1024, tileBuildBudget: 0 });

        frame([node(10, 582, 312), node(10, 583, 312), node(10, 584, 312)]);
        respond("/10/582/312.pbf");
        respond("/10/583/312.pbf");
        respond("/10/584/312.pbf");

        // At least a tile a frame
        frame([node(10, 582, 312), node(10, 583, 312), node(10, 584, 312)]);
        expect(layer._pendingTiles.length).toBe(2);
        frame([node(10, 582, 312), node(10, 583, 312), node(10, 584, 312)]);
        frame([node(10, 582, 312), node(10, 583, 312), node(10, 584, 312)]);
        expect(layer._pendingTiles.length).toBe(0);
        expect(layer._shownTiles.length).toBe(3);
    });

    test("drops tiles that aren't needed anymore when the cache is full", () => {
        const { layer, frame, respond } = createLayer({ lodSize: 1024, maxCachedTiles: 2 });

        const nodes = [];
        for (let i = 0; i < 40; i++) {
            nodes.push(node(10, 500 + i, 312));
        }
        frame(nodes);
        nodes.forEach((n) => respond(`/10/${n.segment.tileX}/312.pbf`));
        frame(nodes);
        expect(layer._tiles.size).toBe(40);

        // Shown tiles stay, whatever the limit is
        frame(nodes.slice(0, 3));
        expect(layer._tiles.size).toBe(3);
        expect([...layer._tiles.keys()].sort()).toEqual(["10/500/312", "10/501/312", "10/502/312"]);
    });

    test("takes urls of the TileJSON in turn", () => {
        const { layer, requests, frame } = createLayer({ url: "", lodSize: 1024 });

        frame([node(10, 582, 312)]);
        expect(requests.length).toBe(0);

        layer._tileJsonUrls = ["https://a.example/{z}/{x}/{y}.pbf", "https://b.example/{z}/{x}/{y}.pbf"];
        frame([node(10, 582, 312), node(10, 583, 312)]);
        expect(requests.map((r) => r.params.src).sort()).toEqual([
            "https://a.example/10/582/312.pbf",
            "https://b.example/10/583/312.pbf"
        ]);
    });

    test("loads the TileJSON once, the planet adds its layers twice", async () => {
        const fetchMock = vi.fn(() =>
            Promise.resolve({
                ok: true,
                json: () =>
                    Promise.resolve({
                        tiles: ["https://t.example/{z}/{x}/{y}.pbf"],
                        minzoom: 2,
                        maxzoom: 12,
                        attribution: "Tiles"
                    })
            })
        );
        vi.stubGlobal("fetch", fetchMock);

        const layer = new MVTLayer("mvt", { tileJson: "https://t.example/tiles.json", fontsSrc: null });

        layer._loadTileJson("https://t.example/tiles.json");
        layer._loadTileJson("https://t.example/tiles.json");

        await fontLoaded();
        await fontLoaded();

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(layer._tileJsonUrls).toEqual(["https://t.example/{z}/{x}/{y}.pbf"]);
        expect(layer.minNativeZoom).toBe(2);
        expect(layer.maxNativeZoom).toBe(12);
        expect(layer.getAttribution()).toBe("Tiles");

        vi.unstubAllGlobals();
    });

    test("doesn't load tiles outside the layer zoom range", () => {
        const { planet, requests, frame } = createLayer({ minZoom: 13 });
        planet.quadTreeStrategy.maxCurrZoom = 12;
        frame([node(12, 2326, 1250)]);
        expect(requests.length).toBe(0);
    });

    test("a hidden layer loads nothing", () => {
        const { layer, requests, frame } = createLayer();
        layer._visibility = false;
        frame([node(12, 2326, 1250)]);
        expect(requests.length).toBe(0);
    });

    test("every layer has its own camera handler", () => {
        const env = createPlanet();
        const a = createLayer({}, env).layer,
            b = createLayer({}, env).layer;

        const events = env.planet.camera.events;
        events.on("viewchange", a._onViewChange);
        events.on("viewchange", b._onViewChange);

        expect(events.handlers.get("viewchange").length).toBe(2);

        events.dispatch("viewchange");
        expect(a._viewChanged).toBe(true);
        expect(b._viewChanged).toBe(true);

        events.off("viewchange", a._onViewChange);
        expect(events.handlers.get("viewchange")).toEqual([b._onViewChange]);
    });
});

describe("MVTLayer labels", () => {
    const tileData = () =>
        encodeTile([
            {
                name: "place",
                extent: 4096,
                features: [
                    {
                        type: MVT_POINT,
                        properties: { name: "Riga", class: "city", rank: { uint: 1 } },
                        geometry: [9, zigzag(1024), zigzag(2048)]
                    },
                    {
                        type: MVT_POINT,
                        properties: { name: "Saulkrasti", class: "town", rank: { uint: 11 } },
                        geometry: [9, 20, 20]
                    },
                    { type: MVT_POINT, properties: { class: "village" }, geometry: [9, 30, 30] },
                    { type: MVT_POINT, properties: { name: "Buffer", class: "town" }, geometry: [9, zigzag(-5), 4] }
                ]
            },
            {
                name: "mountain_peak",
                features: [
                    {
                        type: MVT_POINT,
                        properties: { name: "Gaiziņkalns", ele: { uint: 312 } },
                        geometry: [command(1, 1), 40, 40]
                    }
                ]
            }
        ]).buffer;

    const rules = [
        {
            id: "place",
            layer: "place",
            filter: (p) => p.class !== "village",
            priority: (p) => -p.rank,
            label: { size: 14, textTransform: "uppercase" }
        },
        { layer: "mountain_peak", minZoom: 12, text: (p) => `${p.name} ${p.ele} m` }
    ];

    // Tiles of the style zoom
    const options = { labels: rules, lodSize: 1024 };

    const load = (ctx, z = 10, x = 582, y = 312) => {
        ctx.view.zoom = z;
        ctx.frame([node(z, x, y)]);
        ctx.respond(`/${z}/${x}/${y}.pbf`, "ready", tileData());
        ctx.frame([node(z, x, y)]);
    };

    test("makes labels from the decoded features with the rules", () => {
        const ctx = createLayer(options);
        load(ctx);

        const tile = ctx.layer._tiles.get("10/582/312");

        expect(tile.labels.map((l) => [l.sourceText, l.priority, l.order, l.ruleId])).toEqual([
            ["RIGA", -1, 0, "place"],
            ["SAULKRASTI", -11, 1, "place"]
        ]);

        const riga = tile.labels[0];
        expect(riga.u).toBe(0.25);
        expect(riga.v).toBe(0.5);
        expect(riga.zoom).toBe(10);
        expect(riga.properties).toEqual({ name: "Riga", class: "city", rank: 1 });
        expect(riga.style.face).toBe("GoogleSans-Regular-LGC");

        // On the ellipsoid, at the place of the tile point
        const ll = wgs84.cartesianToLonLat(new Vec3(riga.x, riga.y, riga.z));
        expect(ll.lon).toBeCloseTo((582.25 / 1024) * 360 - 180, 6);
        expect(ll.lat).toBeCloseTo((Math.atan(Math.sinh(Math.PI * (1 - (2 * 312.5) / 1024))) * 180) / Math.PI, 6);
        expect(riga.mx).toBeCloseTo((582.25 / 1024 - 0.5) * 2 * 20037508.34, 3);
    });

    test("a rule is applied to the tiles around its zoom range", () => {
        const ctx = createLayer(options);
        load(ctx, 10);
        // The peaks rule starts at the style zoom 12, a zoom 11 tile may be drawn then
        load(ctx, 11, 1164, 624);

        expect(ctx.layer._tiles.get("10/582/312").labels.length).toBe(2);
        const peaks = ctx.layer._tiles.get("11/1164/624").labels.filter((l) => l.ruleId === "1");
        expect(peaks.map((l) => [l.sourceText, l.minZoom])).toEqual([["Gaiziņkalns 312 m", 12]]);
    });

    test("decodes in the worker when there is one, asking only for the layers the rules need", async () => {
        const decodes = [];
        mocks.worker = {
            decode: (data, request) => {
                decodes.push(request);
                return Promise.resolve(decodeMVTFeatures(data, request));
            }
        };
        const { layer, frame, respond, view } = createLayer(options);

        view.zoom = 10;
        frame([node(10, 582, 312)]);
        respond("/10/582/312.pbf", "ready", tileData());
        view.zoom = 11;
        frame([node(11, 1164, 624)]);
        respond("/11/1164/624.pbf", "ready", tileData());

        expect(decodes.map((r) => [r.z, r.pointLayers])).toEqual([
            [10, ["place"]],
            [11, ["place", "mountain_peak"]]
        ]);
        expect(layer._decodingCount).toBe(2);
        expect(layer.isIdle).toBe(false);

        await Promise.resolve();
        expect(layer._decodingCount).toBe(0);

        frame([node(11, 1164, 624)]);
        expect(layer._tiles.get("11/1164/624").labels.map((l) => l.sourceText)).toEqual([
            "RIGA",
            "SAULKRASTI",
            "Gaiziņkalns 312 m"
        ]);
    });

    test("draws the labels when the font is loaded", async () => {
        const ctx = createLayer(options);
        load(ctx);

        expect(ctx.drawn()).toEqual([]);

        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        expect(ctx.drawn()).toEqual(["RIGA", "SAULKRASTI"]);

        const riga = ctx.layer._tiles.get("10/582/312").labels[0];
        expect(riga.shaped.count).toBe(4);
        expect(riga.fontIndex).toBe(0);
        expect(ctx.layer._labelRenderer.buffers.count).toBe(14);
    });

    test("hides labels that overlap more important ones, unless declutter is off", async () => {
        const ctx = createLayer(options);
        // All in one place
        ctx.layer._projectLabel = (label, out) => {
            out[0] = 100;
            out[1] = 100;
            return true;
        };
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        expect(ctx.drawn()).toEqual(["RIGA"]);

        ctx.layer.declutter = false;
        ctx.frame([node(10, 582, 312)]);
        expect(ctx.drawn()).toEqual(["RIGA", "SAULKRASTI"]);
    });

    test("labels of an ancestor tile inside drawn descendants give way to theirs", async () => {
        const ctx = createLayer(options);
        load(ctx, 9, 291, 156);
        await fontLoaded();

        // A quarter of the tile is drawn deeper, the rest is still loading
        ctx.view.zoom = 10;
        const nodes = [node(10, 582, 313), node(10, 583, 313)];
        ctx.frame(nodes);
        ctx.respond("/10/582/313.pbf", "ready", tileData());
        ctx.frame(nodes);

        expect(ctx.shown()).toEqual(["10/582/313", "9/291/156"]);

        const parent = ctx.layer._tiles.get("9/291/156"),
            child = ctx.layer._tiles.get("10/582/313");

        // Riga is at u 0.25, v 0.5 of the parent, inside its south-west child that is drawn
        expect(parent.hasShownDescendants).toBe(true);
        expect(ctx.layer._candidates.indexOf(parent.labels[0])).toBe(-1);
        expect(ctx.layer._candidates.indexOf(child.labels[0])).not.toBe(-1);
    });

    test("scales the labels with labelScale", async () => {
        const ctx = createLayer({ ...options, labelScale: 1.5 });
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        const riga = ctx.layer._tiles.get("10/582/312").labels[0];
        expect(riga.size).toBe(21);

        ctx.layer.labelScale = 2;
        ctx.frame([node(10, 582, 312)]);
        expect(riga.size).toBe(28);
    });

    test("sizes follow the style zoom between the declutter passes", async () => {
        const ctx = createLayer({
            lodSize: 1024,
            labels: [
                {
                    layer: "place",
                    label: {
                        size: {
                            stops: [
                                [10, 10],
                                [11, 20]
                            ]
                        }
                    }
                }
            ],
            declutterInterval: 1e9
        });
        // The pass of the first frame, then none
        ctx.layer._lastVisibilityTime = -1e12;
        load(ctx);
        await fontLoaded();
        ctx.layer._lastVisibilityTime = -1e12;
        ctx.frame([node(10, 582, 312)]);

        const riga = ctx.layer._tiles.get("10/582/312").labels[0];
        expect(riga.size).toBe(10);

        ctx.view.zoom = 10.5;
        ctx.frame([node(10, 582, 312)]);
        expect(riga.size).toBe(15);
    });

    test("new rules make the labels again without loading the tiles", async () => {
        const ctx = createLayer(options);
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        ctx.layer.setLabelRules([{ id: "towns", layer: "place", filter: (p) => p.class === "town" }]);

        expect(ctx.requests.length).toBe(0);
        expect(ctx.layer._tiles.get("10/582/312").labels.map((l) => l.sourceText)).toEqual(["Saulkrasti"]);

        ctx.frame([node(10, 582, 312)]);
        expect(ctx.drawn()).toEqual(["Saulkrasti"]);
        expect(ctx.layer.getLabelRules().length).toBe(1);
    });

    test("new rules load a tile again when they read another source layer", () => {
        const ctx = createLayer(options);
        load(ctx);

        ctx.layer.setLabelRules([{ layer: "water_name" }]);

        expect(ctx.layer._tiles.size).toBe(0);
        ctx.frame([node(10, 582, 312)]);
        expect(ctx.requested()).toEqual(["10/582/312.pbf"]);
    });

    test("drawn labels get picking objects with the feature properties, freed with their tile", async () => {
        const ctx = createLayer(options);
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        const tile = ctx.layer._tiles.get("10/582/312");
        const picking = tile.labels[0].picking;

        expect(picking.properties).toEqual({ name: "Riga", class: "city", rank: 1 });
        expect(picking.text).toBe("RIGA");
        expect(picking.ruleId).toBe("place");
        expect(picking.lon).toBeCloseTo(24.697, 2);
        // The renderer sends the mouse events of the object to the layer
        expect(picking.rendererEvents).toBe(ctx.layer.events);
        expect(ctx.renderer.assignPickingColor).toHaveBeenCalledTimes(2);

        ctx.layer.clear();
        expect(ctx.renderer.clearPickingColor).toHaveBeenCalledTimes(2);
        expect(tile.labels).toEqual([]);
        expect(ctx.layer._placement.states.length).toBe(0);
    });

    test("no picking objects when picking is off", async () => {
        const ctx = createLayer({ ...options, pickingEnabled: false });
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);
        expect(ctx.drawn().length).toBe(2);
        expect(ctx.renderer.assignPickingColor).not.toHaveBeenCalled();
    });

    test("projects labels to css pixels and drops the ones behind the horizon", () => {
        const { layer, planet } = createLayer(options);
        const project = MVTLayer.prototype._projectLabel.bind(layer);

        layer._placementView.width = 800;
        layer._placementView.height = 600;

        planet.camera.eye = { x: 0, y: 0, z: 10 };
        // x and y to the clip space as they are
        planet.camera.frustums[0].projectionViewMatrix._m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

        const out = [];
        expect(project({ x: 0.5, y: 0.5, z: 1 }, out)).toBe(true);
        expect(out).toEqual([600, 150]);

        // The far side: the point looks away from the camera
        expect(project({ x: 0.5, y: 0.5, z: -1 }, out)).toBe(false);
    });

    describe("near the horizon", () => {
        const RAD = Math.PI / 180;
        const HEIGHT = 5000;

        // The camera is 5 km over the equator and looks north, pitch is from straight down
        function createView(pitch, layerOptions = {}) {
            const { layer, planet } = createLayer({ ...options, ...layerOptions });

            const eye = wgs84.lonLatToCartesian(new LonLat(0, 0, HEIGHT));
            const up = wgs84.getSurfaceNormal3v(eye);
            const north = wgs84
                .lonLatToCartesian(new LonLat(0, 0.01, HEIGHT))
                .sub(eye)
                .normalize();
            const forward = up.scaleTo(-Math.cos(pitch * RAD)).add(north.scaleTo(Math.sin(pitch * RAD)));

            planet.camera.eye = eye;
            planet.camera.getForward = () => forward;
            planet.camera.getViewAngle = () => 47;
            planet.camera.getAltitude = () => HEIGHT;
            planet.camera._lonLat = { height: HEIGHT };

            layer._placementView.width = 800;
            layer._placementView.height = 600;

            MVTLayer.prototype._updateHorizon.call(layer, planet.camera);

            const project = MVTLayer.prototype._projectLabel.bind(layer);

            // A label the given kilometers north of the camera, on the ground or lifted
            const shown = (km, height = 0) => project(wgs84.lonLatToCartesian(new LonLat(0, km / 111.32, height)), []);

            return { layer, shown };
        }

        test("hides the labels far from the place a tilted camera looks at", () => {
            // The camera looks at the ground 18.7 km away, labels are shown about 40 km far
            const { shown } = createView(75);

            expect(shown(10)).toBe(true);
            expect(shown(30)).toBe(true);
            expect(shown(60)).toBe(false);
            expect(shown(150)).toBe(false);
        });

        test("hides them when the camera looks over the horizon too", () => {
            const { shown } = createView(95);

            expect(shown(10)).toBe(true);
            expect(shown(150)).toBe(false);
        });

        test("keeps all the labels of a camera looking down", () => {
            const { shown } = createView(0);

            expect(shown(60)).toBe(true);
            expect(shown(150)).toBe(true);
        });

        test("keeps all the labels with an infinite distance", () => {
            const { layer, shown } = createView(75, { maxCenterDistance: Infinity });

            expect(layer.maxCenterDistance).toBe(Infinity);
            expect(shown(60)).toBe(true);
            expect(shown(150)).toBe(true);
        });

        test("gives the lines the angles they fade out between, around the one the labels end at", () => {
            const { layer } = createView(75);
            const h = layer._horizon;

            // Labels are hidden under 6.9 degrees, the lines are gone at 3.4 and whole from 9.7
            expect(h.sin).toBeCloseTo(Math.sin(6.91 * RAD), 3);
            expect(h.fadeFrom).toBeCloseTo(Math.sin(3.43 * RAD), 3);
            expect(h.fadeTo).toBeCloseTo(Math.sin(9.7 * RAD), 3);
            expect(h.minDrop).toBe(HEIGHT / 2);

            // Nothing fades without a tilt, or when the labels aren't hidden
            expect(createView(0).layer._horizon).toMatchObject({ sin: -1, fadeFrom: -3, fadeTo: -2 });
            expect(createView(75, { maxCenterDistance: Infinity }).layer._horizon).toMatchObject({
                sin: -1,
                fadeFrom: -3,
                fadeTo: -2
            });
        });

        test("keeps a label almost at the camera height while it is near", () => {
            const { shown } = createView(75);

            // On a slope beside the camera it is seen close to the horizon line, as a far label is
            expect(shown(3, HEIGHT - 200)).toBe(true);
            expect(shown(30, HEIGHT - 200)).toBe(false);
            // The same place on the ground is far enough from the horizon
            expect(shown(30)).toBe(true);
        });

        test("the style zoom doesn't fall or jump while the camera is tilted to the horizon and over it", () => {
            const zoomAt = (pitch) => {
                const { layer, planet } = createLayer(options);
                const eye = wgs84.lonLatToCartesian(new LonLat(0, 0, HEIGHT));
                const up = wgs84.getSurfaceNormal3v(eye);
                const north = wgs84
                    .lonLatToCartesian(new LonLat(0, 0.01, HEIGHT))
                    .sub(eye)
                    .normalize();
                const forward = up.scaleTo(-Math.cos(pitch * RAD)).add(north.scaleTo(Math.sin(pitch * RAD)));

                planet.camera.eye = eye;
                planet.camera.getForward = () => forward;
                planet.camera.getViewAngle = () => 47;
                planet.camera._lonLat = { lon: 0, lat: 0, height: HEIGHT };

                return MVTLayer.prototype._getCameraStyleZoom.call(layer, planet.camera);
            };

            // Looking down: 5 km to the ground, 600 px of it are the screen
            expect(zoomAt(0)).toBeCloseTo(
                Math.log2(40075016.68 / (512 * ((2 * HEIGHT * Math.tan(23.5 * RAD)) / 600))),
                2
            );

            // The ground the camera looks at gets farther
            expect(zoomAt(60)).toBeCloseTo(zoomAt(0) - 1, 1);
            expect(zoomAt(80)).toBeLessThan(zoomAt(60));

            // From 85 degrees on the zoom stays
            const tilted = zoomAt(85);
            expect(tilted).toBeCloseTo(zoomAt(0) - Math.log2(1 / Math.cos(85 * RAD)), 1);
            expect(zoomAt(84.9)).toBeCloseTo(tilted, 1);
            expect(zoomAt(87)).toBeCloseTo(tilted, 2);
            // At the horizon and over it, no ground under the view center
            expect(zoomAt(89)).toBeCloseTo(tilted, 2);
            expect(zoomAt(100)).toBeCloseTo(tilted, 2);
        });

        test("places the labels again when the distance is set", async () => {
            const ctx = createLayer(options);
            load(ctx);
            await fontLoaded();
            ctx.frame([node(10, 582, 312)]);

            const shownLabels = ctx.drawn().length;
            expect(shownLabels).toBeGreaterThan(0);

            // Nothing is shown from now on
            ctx.layer._projectLabel = () => false;
            ctx.layer.maxCenterDistance = 1;
            ctx.frame([node(10, 582, 312)]);

            expect(ctx.drawn().length).toBe(0);
        });
    });

    test("reports its counters", async () => {
        const ctx = createLayer(options);
        load(ctx);
        await fontLoaded();
        ctx.frame([node(10, 582, 312)]);

        expect(ctx.layer.getStats()).toEqual({
            tiles: 1,
            shownTiles: 1,
            zooms: [10],
            requests: 0,
            labels: 2,
            drawnLabels: 2,
            quads: 14,
            lineDraws: 0,
            pages: 0,
            pendingPages: 0,
            styleZoom: 10
        });
        expect(ctx.layer.getStyleZoom()).toBe(10);
    });
});

describe("MVTLayer lines", () => {
    const options = { lines: LINE_RULES, lodSize: 1024 };

    const load = (ctx, nodes, z = 8, x = 0, y = 0) => {
        ctx.view.zoom = z;
        ctx.frame(nodes);
        ctx.respond(`/${z}/${x}/${y}.pbf`, "ready", encodeDrapeTile());
        ctx.frame(nodes);
    };

    const lineDraws = (layer) =>
        layer._lineDraws
            .slice(0, layer._lineRenderer._drawCount)
            .map((d) => [d.tileZ, d.tileX, d.tileY, d.segment.tileZoom, d.segment.tileX, d.segment.tileY]);

    test("the lines are drawn with the horizon of the frame", () => {
        const ctx = createLayer(options);
        const updateHorizon = (ctx.layer._updateHorizon = vi.fn());

        load(ctx, [node(8, 0, 0)]);

        // Every frame, not only when the labels are placed
        expect(updateHorizon).toHaveBeenCalledTimes(2);
        expect(updateHorizon).toHaveBeenCalledWith(ctx.planet.camera);
        expect(ctx.layer._lineRenderer._horizon).toBe(ctx.layer._horizon);
    });

    test("a tile is decoded once for its labels, lines and polygons", () => {
        const decodes = [];
        mocks.worker = {
            decode: (data, request) => {
                decodes.push(request);
                return Promise.resolve(decodeMVTFeatures(data, request));
            }
        };

        const ctx = createLayer({
            lodSize: 1024,
            labels: [{ layer: "place" }],
            lines: [...LINE_RULES, { layer: "waterway", minZoom: 12 }],
            fills: [{ layer: "water" }]
        });

        ctx.view.zoom = 8;
        ctx.frame([node(8, 0, 0)]);
        ctx.respond("/8/0/0.pbf", "ready", encodeDrapeTile());

        expect(decodes.length).toBe(1);
        expect(decodes[0]).toMatchObject({
            z: 8,
            pointLayers: ["place"],
            // The waterways come in four zooms deeper
            lineLayers: ["transportation", "boundary"],
            fillLayers: ["water"]
        });
        expect(ctx.layer._tiles.get("8/0/0").decodedLayers).toEqual([
            "point:place",
            "line:transportation",
            "line:boundary",
            "fill:water"
        ]);
    });

    test("the deepest tiles are decoded for the rules of the zooms above theirs", () => {
        const ctx = createLayer({ lodSize: 1024, maxNativeZoom: 8, lines: [{ layer: "waterway", minZoom: 12 }] });
        ctx.view.zoom = 8;
        ctx.frame([node(8, 0, 0)]);
        ctx.respond("/8/0/0.pbf", "ready", encodeDrapeTile());
        expect(ctx.layer._tiles.get("8/0/0").decodedLayers).toEqual(["line:waterway"]);
    });

    test("draws the lines of a shown tile on the terrain tiles it is shown for", () => {
        const ctx = createLayer(options);
        // The terrain is a zoom deeper than the vector tile
        const nodes = [node(9, 0, 0), node(9, 1, 0), node(9, 1, 1)];

        load(ctx, nodes);

        expect(lineDraws(ctx.layer)).toEqual([
            [8, 0, 0, 9, 0, 0],
            [8, 0, 0, 9, 1, 0],
            [8, 0, 0, 9, 1, 1]
        ]);

        // The draws of the rules are made once for the tile
        const drape = ctx.layer._tiles.get("8/0/0").drape;
        expect(drape.lines.map((d) => LINE_RULES[d.rule].id)).toEqual(["road", "border"]);
        expect(ctx.layer._lineDraws[0].drape).toBe(drape);
        expect(ctx.layer._lineDraws[2].drape).toBe(drape);

        // Fewer terrain tiles in the next frame
        ctx.frame([node(9, 0, 0)]);
        expect(lineDraws(ctx.layer).length).toBe(1);
    });

    test("nothing is drawn without line rules, or of a tile without lines", () => {
        let ctx = createLayer({ lodSize: 1024, labels: [{ layer: "place" }] });
        load(ctx, [node(8, 0, 0)]);
        expect(lineDraws(ctx.layer)).toEqual([]);
        expect(ctx.layer._tiles.get("8/0/0").drape).toBe(null);

        ctx = createLayer({ lodSize: 1024, lines: [{ layer: "waterway" }] });
        load(ctx, [node(8, 0, 0)]);
        expect(lineDraws(ctx.layer)).toEqual([]);
    });

    test("lines aren't terrain textures: the layer has none with line rules only", () => {
        const ctx = createLayer(options);
        expect(ctx.layer.hasImageryTiles()).toBe(false);
        load(ctx, [node(8, 0, 0)]);
        expect(ctx.layer._pageQueue.length).toBe(0);
        expect(ctx.layer.getStats()).toMatchObject({ pages: 0, pendingPages: 0 });
    });

    test("new line rules are applied to the loaded tiles", () => {
        const ctx = createLayer(options);
        load(ctx, [node(8, 0, 0)]);

        ctx.layer.setLineRules([{ id: "minor", layer: "transportation", filter: (p) => p.class === "minor" }]);

        // Not loaded again, the draws are made anew
        expect(ctx.requests.length).toBe(0);
        expect(ctx.layer._tiles.get("8/0/0").drape).toBe(null);

        ctx.frame([node(8, 0, 0)]);
        const drape = ctx.layer._tiles.get("8/0/0").drape;
        expect(drape.lines.length).toBe(1);
        expect(drape.lines[0].indexes.length).toBeLessThan(drape.lines[0].layer.indexes.length);
        expect(ctx.layer.getLineRules().map((r) => r.id)).toEqual(["minor"]);

        // Another source layer needs the tile again
        ctx.layer.setLineRules([{ layer: "waterway" }]);
        expect(ctx.layer._tiles.size).toBe(0);
        ctx.frame([node(8, 0, 0)]);
        expect(ctx.requested()).toEqual(["8/0/0.pbf"]);
    });

    test("labels are picked, the terrain pass of the engine is told not to pick the layer", () => {
        const { layer } = createLayer({ ...options, fills: FILL_RULES });

        // The engine reads the field for the texture of the layer on the terrain
        expect(layer._pickingEnabled).toBe(false);
        expect(layer.pickingEnabled).toBe(true);

        layer.pickingEnabled = false;
        expect(layer.pickingEnabled).toBe(false);
        expect(layer._pickingEnabled).toBe(false);

        layer.pickingEnabled = true;
        expect(layer.pickingEnabled).toBe(true);
        expect(layer._pickingEnabled).toBe(false);

        expect(createLayer({ pickingEnabled: false }).layer.pickingEnabled).toBe(false);
    });
});

describe("MVTLayer terrain textures", () => {
    const options = { fills: FILL_RULES, lodSize: 1024 };

    // The page renderer needs WebGL: what it is asked to do is recorded
    function createFillLayer(layerOptions = options) {
        const ctx = createLayer(layerOptions);
        const deleted = [];
        let textureId = 0;

        ctx.renderer.handler.gl = { deleteTexture: (t) => deleted.push(t) };
        ctx.planet.quadTreeStrategy._terrainCompletedActivated = true;
        // The label and line renderers stay off
        ctx.layer._labelRenderer.attach = () => {};
        ctx.layer._lineRenderer.attach = () => {};

        const pages = {
            isAttached: true,
            rendered: [],
            empty: false,
            attach: () => {},
            detach: () => {},
            setRules: vi.fn(),
            hasGeometry: () => !pages.empty,
            createTexture: (size) => ({ id: ++textureId, size }),
            begin: vi.fn(),
            end: vi.fn(),
            renderToTexture: (texture, drape, tz, tx, ty, pz, px, py, size, zoom) =>
                pages.rendered.push({ texture, tile: [tz, tx, ty], page: [pz, px, py], size, zoom })
        };

        ctx.layer._pageRenderer = pages;
        ctx.view.zoom = 8;

        // The terrain draws a tile: it asks the layer for the material of the tile
        const apply = (n) => {
            const seg = n.segment;
            seg.planet = ctx.planet;
            const m = seg.materials[ctx.layer.__id] || (seg.materials[ctx.layer.__id] = ctx.layer.createMaterial(seg));
            const offset = ctx.layer.applyMaterial(m);
            return { m, offset: Array.from(offset) };
        };

        // A frame: the terrain draws its tiles, then the layer draws the pages they wait for
        const draw = (nodes) => {
            const materials = nodes.map((n) => apply(n).m);
            ctx.frame([]);
            return materials;
        };

        // Terrain tiles with their pages drawn of the vector tile 8/0/0
        const drawn = (nodes) => {
            draw(nodes);
            ctx.respond("/8/0/0.pbf", "ready", encodeDrapeTile());
            return draw(nodes);
        };

        return { ...ctx, pages, deleted, apply, draw, drawn };
    }

    test("the layer has terrain textures while it has fill rules", () => {
        const { layer, planet } = createFillLayer();
        expect(layer.hasImageryTiles()).toBe(true);

        layer.setFillRules([]);
        expect(layer.hasImageryTiles()).toBe(false);
        expect(planet.updateVisibleLayers).toHaveBeenCalled();
        expect(planet._clearLayerMaterial).toHaveBeenCalledWith(layer);

        layer.setFillRules(FILL_RULES);
        expect(layer.hasImageryTiles()).toBe(true);
        expect(layer.getFillRules()).toBe(FILL_RULES);
    });

    test("a terrain tile waits for its vector tile, then gets its page", () => {
        const ctx = createFillLayer();
        const n = node(9, 0, 0);

        const { m } = ctx.apply(n);

        expect(m.isLoading).toBe(true);
        expect(m.isReady).toBe(false);
        expect(m.texture).toBe(null);
        expect(ctx.layer.getStats().pendingPages).toBe(1);
        expect(ctx.layer.isIdle).toBe(false);

        // The page is drawn of the vector tile a zoom above the terrain tile. Asked for every frame,
        // the tile isn't dropped as one nobody needs.
        ctx.draw([n]);
        ctx.draw([n]);
        ctx.draw([n]);
        ctx.draw([n]);
        expect(ctx.requested()).toEqual(["8/0/0.pbf"]);
        expect(ctx.pages.rendered).toEqual([]);

        ctx.respond("/8/0/0.pbf", "ready", encodeDrapeTile());
        ctx.draw([n]);

        expect(ctx.pages.rendered.length).toBe(1);
        expect(ctx.pages.rendered[0]).toMatchObject({ tile: [8, 0, 0], page: [9, 0, 0], size: 256 });
        // The fill rules of a page are evaluated at the zoom a map shows such a terrain tile at
        expect(ctx.pages.rendered[0].zoom).toBe(7.5);
        expect(ctx.pages.begin).toHaveBeenCalledTimes(1);
        expect(ctx.pages.end).toHaveBeenCalledTimes(1);

        expect(m.isReady).toBe(true);
        expect(m.textureExists).toBe(true);
        expect(m.texture).toBe(ctx.pages.rendered[0].texture);
        expect(ctx.apply(n).offset).toEqual([0, 0, 1, 1]);
        expect(ctx.layer.getStats()).toMatchObject({ pages: 1, pendingPages: 0 });
        expect(ctx.layer.isIdle).toBe(true);
    });

    test("a terrain tile that isn't drawn anymore leaves the queue", () => {
        const ctx = createFillLayer();
        const n = node(9, 0, 0);

        const { m } = ctx.apply(n);

        ctx.frame([]);
        ctx.frame([]);
        ctx.frame([]);

        expect(ctx.layer._pageQueue.length).toBe(0);
        expect(m.isLoading).toBe(false);

        // Drawn again, it asks again
        ctx.apply(n);
        expect(ctx.layer._pageQueue.length).toBe(1);
    });

    test("a terrain tile without polygons gets no texture", () => {
        const ctx = createFillLayer();
        ctx.pages.empty = true;

        const [m] = ctx.drawn([node(9, 1, 0)]);

        expect(ctx.pages.rendered).toEqual([]);
        expect(m.isReady).toBe(true);
        expect(m.textureExists).toBe(false);
        expect(m.texture).toBe(null);
        expect(ctx.layer.getStats().pages).toBe(0);
    });

    test("tiles of the polar caps have no page", () => {
        const ctx = createFillLayer();
        const { m } = ctx.apply(node(3, 1, 1, { projection: EPSG4326 }));
        expect(m.isReady).toBe(true);
        expect(m.textureExists).toBe(false);
        expect(m.texture).toBe(null);
        expect(ctx.layer._pageQueue.length).toBe(0);
    });

    test("while its page is drawn a terrain tile shows the part of an ancestor page", () => {
        const ctx = createFillLayer();
        const child = node(10, 3, 1);
        const parent = child.parentNode;

        const [pm] = ctx.drawn([parent]);
        expect(pm.isReady).toBe(true);

        // The terrain tile 3, 1 of the zoom 10 is the south-east quarter of its parent 1, 0
        const c = ctx.apply(child);
        expect(c.m.isReady).toBe(false);
        expect(c.m.texture).toBe(pm.texture);
        expect(c.offset).toEqual([0.5, 0.5, 0.5, 0.5]);
        // The texture isn't its own
        expect(c.m.textureExists).toBe(false);

        // Freed, it doesn't take the page of the ancestor with it
        ctx.layer.clearMaterial(c.m);
        expect(ctx.deleted).toEqual([]);
        expect(c.m.texture).toBe(null);
        expect(pm.texture).not.toBe(null);

        // An ancestor too far above isn't used: its picture would be too coarse
        const deep = node(12, 12, 4);
        const far = deep.parentNode.parentNode.parentNode;
        expect(far.segment.tileZoom).toBe(9);
        far.segment.materials[ctx.layer.__id] = pm;
        expect(ctx.apply(deep).m.texture).toBe(null);

        // Two zooms above it is: the tile 5, 3 of the zoom 11 in its grandparent 1, 0
        const near = node(11, 5, 3);
        near.parentNode.parentNode.segment.materials[ctx.layer.__id] = pm;
        const d = ctx.apply(near);
        expect(d.m.texture).toBe(pm.texture);
        expect(d.offset).toEqual([0.25, 0.75, 0.25, 0.25]);
    });

    test("frees the own texture of a terrain tile", () => {
        const ctx = createFillLayer();
        const n = node(9, 0, 0);

        const [m] = ctx.drawn([n]);

        const texture = m.texture;
        ctx.layer.clearMaterial(m);

        expect(ctx.deleted).toEqual([texture]);
        expect(m.isReady).toBe(false);
        expect(m.textureExists).toBe(false);
        expect(ctx.layer.getStats().pages).toBe(0);

        // The material stays with its tile and is drawn again
        ctx.draw([n]);
        expect(m.isReady).toBe(true);
        expect(ctx.pages.rendered.length).toBe(2);
    });

    test("new fill rules redraw the pages in place, the terrain keeps the old picture until then", () => {
        const ctx = createFillLayer();
        const shown = node(9, 0, 0),
            away = node(9, 1, 1);

        // The roots of the two branches of the test
        let rootA = shown,
            rootB = away;
        while (rootA.parentNode) rootA = rootA.parentNode;
        while (rootB.parentNode) rootB = rootB.parentNode;
        ctx.planet.quadTreeStrategy.quadTreeList = [rootA, rootB];

        const [a, b] = ctx.drawn([shown, away]);
        expect(ctx.pages.rendered.length).toBe(2);

        // Only the first one is still drawn
        ctx.draw([shown]);
        ctx.draw([shown]);
        ctx.apply(shown);

        const texture = a.texture;
        ctx.layer.setFillRules([{ layer: "water", color: "#ff0000" }]);

        expect(ctx.pages.setRules).toHaveBeenCalled();
        expect(ctx.requests.length).toBe(0);

        // The page in use is to be drawn again, and is still shown
        expect(a.isReady).toBe(false);
        expect(a._updateTexture).toBe(texture);
        expect(ctx.apply(shown).m.texture).toBe(texture);
        // The other one is freed
        expect(b.textureExists).toBe(false);
        expect(ctx.deleted.length).toBe(1);

        ctx.frame([]);
        expect(ctx.pages.rendered.length).toBe(3);
        // Into the same texture
        expect(ctx.pages.rendered[2].texture).toBe(texture);
        expect(a.isReady).toBe(true);
        expect(a._updateTexture).toBe(null);

        // redraw does the same
        ctx.apply(shown);
        ctx.layer.redraw();
        expect(a.isReady).toBe(false);
        expect(a._updateTexture).toBe(texture);
    });

    test("a page is drawn into a new texture when the page size has changed", () => {
        const ctx = createFillLayer();
        const n = node(9, 0, 0);
        let root = n;
        while (root.parentNode) root = root.parentNode;
        ctx.planet.quadTreeStrategy.quadTreeList = [root];

        const [m] = ctx.drawn([n]);
        const old = m.texture;

        ctx.layer.pageSize = 512;
        ctx.apply(n);
        ctx.layer.redraw();
        ctx.draw([n]);

        expect(m.texture).not.toBe(old);
        expect(m.texture.size).toBe(512);
        expect(ctx.deleted).toEqual([old]);
    });

    test("keeps the pages under the limit, the ones in use stay", () => {
        const ctx = createFillLayer({ ...options, maxPages: 2 });
        const nodes = [node(9, 0, 0), node(9, 1, 0), node(9, 0, 1), node(9, 1, 1)];

        const materials = ctx.drawn(nodes);
        expect(ctx.layer.getStats().pages).toBe(4);

        // Two of them are still drawn
        for (let i = 0; i < 3; i++) {
            ctx.draw([nodes[2], nodes[3]]);
        }

        expect(ctx.layer.getStats().pages).toBe(2);
        expect(materials.map((m) => m.textureExists)).toEqual([false, false, true, true]);
        expect(ctx.deleted.length).toBe(2);
    });

    test("draws a few pages a frame", () => {
        const ctx = createFillLayer({ ...options, pageBudget: -1 });
        const nodes = [node(9, 0, 0), node(9, 1, 0), node(9, 0, 1)];

        ctx.draw(nodes);
        ctx.respond("/8/0/0.pbf", "ready", encodeDrapeTile());

        // One page at least, whatever the time budget is
        ctx.draw(nodes);
        expect(ctx.pages.rendered.length).toBe(1);
        expect(ctx.layer.getStats().pendingPages).toBe(2);
        expect(ctx.layer.isIdle).toBe(false);

        ctx.draw(nodes);
        ctx.draw(nodes);
        expect(ctx.pages.rendered.length).toBe(3);
    });

    test("a hidden layer draws no pages", () => {
        const ctx = createFillLayer();
        const n = node(9, 0, 0);

        const { m } = ctx.apply(n);
        expect(ctx.layer._pageQueue.length).toBe(1);

        ctx.layer.events.dispatch = () => {};
        ctx.layer.setVisibility(false);

        expect(ctx.layer._pageQueue.length).toBe(0);
        expect(m.isLoading).toBe(false);
    });
});
