import { LonLat } from "@openglobus/og";
import {
    createFly,
    DEFAULT_STYLE,
    ensureSandboxFont,
    fillFontSelect,
    fillStyleSelect,
    FONTS,
    keepViewOnLink,
    styleFileName,
    styleFromUrl,
    styleStorageKey
} from "../sandbox/demo";

function createGlobe() {
    const camera = {
        position: new LonLat(10, 50, 1000),
        altitude: 1000,
        getLonLat: () => camera.position,
        getAltitude: () => camera.altitude,
        getViewAngle: () => 47,
        setLonLat: vi.fn((ll) => {
            camera.position = ll;
            camera.altitude = ll.height;
        }),
        flyLonLat: vi.fn()
    };

    const fontAtlas = {
        atlasIndexes: {},
        getFullIndex: (face) => face.trim().toLowerCase(),
        loadFont: vi.fn((face) => {
            fontAtlas.atlasIndexes[face.toLowerCase()] = 1;
        })
    };

    return {
        planet: { camera },
        renderer: { fontAtlas, handler: { canvas: { clientHeight: 600 } } }
    };
}

afterEach(() => {
    vi.useRealTimers();
    document.body.textContent = "";
});

describe("sandbox pages", () => {
    test("the font select has the fonts by their groups, the layer font first", () => {
        const select = document.createElement("select");
        fillFontSelect(select);

        expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual([
            "extension",
            "sandbox",
            "engine"
        ]);
        expect([...select.options].map((o) => o.value)).toEqual(FONTS.map((f) => f.face));
        expect(select.value).toBe("");
    });

    test("a sandbox font is made known to the renderer once, the other ones are left to the layer", () => {
        const globe = createGlobe();
        const loadFont = globe.renderer.fontAtlas.loadFont;

        ensureSandboxFont(globe, "Karla-Medium-LGC");
        ensureSandboxFont(globe, "Karla-Medium-LGC");
        expect(loadFont).toHaveBeenCalledTimes(1);
        expect(loadFont).toHaveBeenCalledWith("Karla-Medium-LGC", "./sandbox/fonts", "Karla-Medium-LGC.json");

        ensureSandboxFont(globe, "GoogleSans-Regular-LGC");
        ensureSandboxFont(globe, "arial");
        ensureSandboxFont(globe, undefined);
        expect(loadFont).toHaveBeenCalledTimes(1);
    });

    test("the camera goes to the height of the zoom, and over the terrain when it is there", () => {
        vi.useFakeTimers();

        const globe = createGlobe();
        const camera = globe.planet.camera;
        const fly = createFly({ globe, LonLat, resolutionFromZoom: (zoom) => 1000 / Math.pow(2, zoom) });

        fly(24, 57, 3, 0);

        expect(camera.setLonLat).toHaveBeenCalledTimes(1);
        const height = camera.position.height;
        expect(camera.position.lon).toBe(24);
        expect(height).toBeCloseTo((125 * 600) / (2 * Math.tan((47 * Math.PI) / 360)), 6);

        // The terrain under the camera is 5 km high
        camera.altitude = height - 5000;
        vi.advanceTimersByTime(300);
        expect(camera.position.height).toBeCloseTo(height + 5000, 6);

        // Less than 2 percent off is left as it is
        camera.altitude = camera.position.height - 5000 - 1000;
        const corrected = camera.position.height;
        vi.advanceTimersByTime(300);
        expect(camera.position.height).toBe(corrected);

        // Flying takes its time
        fly(10, 50, 5);
        expect(camera.flyLonLat).toHaveBeenCalledTimes(1);
    });

    test("a link to another page takes the view", () => {
        const globe = createGlobe();
        const link = document.createElement("a");
        link.setAttribute("href", "styleEditor.html");

        keepViewOnLink(link, globe, () => 7.256);
        link.dispatchEvent(new MouseEvent("mousedown"));

        expect(link.getAttribute("href")).toBe("styleEditor.html?lon=10.00000&lat=50.00000&zoom=7.26");

        globe.planet.camera.position = new LonLat(24.1, 56.95, 10);
        link.dispatchEvent(new MouseEvent("mousedown"));
        expect(link.getAttribute("href")).toBe("styleEditor.html?lon=24.10000&lat=56.95000&zoom=7.26");
    });
});

describe("styles of the pages", () => {
    const STYLES = {
        satellite: { version: 1, name: "satellite", description: "The default" },
        "satellite-soft": { version: 1, name: "satellite-soft" }
    };

    test("the style of the url, when there is one of the name", () => {
        expect(DEFAULT_STYLE).toBe("satellite-soft");
        expect(styleFromUrl(STYLES, "?style=satellite&zoom=3")).toBe("satellite");
        expect(styleFromUrl(STYLES, "?style=satellite-soft")).toBe("satellite-soft");
        expect(styleFromUrl(STYLES, "?style=nope")).toBe("satellite-soft");
        expect(styleFromUrl(STYLES, "?style=toString")).toBe("satellite-soft");
        expect(styleFromUrl(STYLES, "")).toBe("satellite-soft");
    });

    test("a select of the styles", () => {
        const select = document.createElement("select");
        select.append(document.createElement("option"));
        fillStyleSelect(select, STYLES, "satellite-soft");

        expect([...select.options].map((o) => o.value)).toEqual(["satellite", "satellite-soft"]);
        expect(select.options[0].title).toBe("The default");
        expect(select.value).toBe("satellite-soft");
    });

    test("the file and the storage of a style", () => {
        expect(styleFileName("satellite")).toBe("satellite.json");
        expect(styleFileName("satellite-soft")).toBe("satelliteSoft.json");
        // The changes made before there were styles are of the default one
        expect(styleStorageKey("satellite")).toBe("og-mvt-style");
        expect(styleStorageKey("satellite-soft")).toBe("og-mvt-style:satellite-soft");
    });

    test("a link keeps the style", () => {
        const globe = createGlobe();
        const link = document.createElement("a");
        link.setAttribute("href", "mvt.html");

        let style = "satellite-soft";
        keepViewOnLink(
            link,
            globe,
            () => 5,
            () => ({ style, none: undefined })
        );
        link.dispatchEvent(new MouseEvent("mousedown"));
        expect(link.getAttribute("href")).toBe("mvt.html?lon=10.00000&lat=50.00000&zoom=5.00&style=satellite-soft");

        style = "satellite";
        link.dispatchEvent(new MouseEvent("mousedown"));
        expect(link.getAttribute("href")).toBe("mvt.html?lon=10.00000&lat=50.00000&zoom=5.00&style=satellite");
    });
});
