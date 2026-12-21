/**
 * What the pages of the sandbox share (mvt.html, styleEditor.html): a camera that flies to a place
 * at a style zoom, the fonts to try, and links between the pages that keep the view.
 */

/** Fonts of the font selectors: the ones of the extension, the sandbox ones and the engine one. */
export const FONTS = [
    { group: "extension", face: "", name: "Arial" },
    { group: "extension", face: "GoogleSans-Regular-LGC", name: "Google Sans" },
    // Made of the fonts of the repository by fonts/build.sh sandbox. Karla and Ephesis have the Latin letters only,
    // a Greek or Cyrillic name is drawn without its letters.
    { group: "sandbox", face: "Roboto-Regular-LGC", name: "Roboto" },
    { group: "sandbox", face: "Karla-Light-LGC", name: "Karla Light" },
    { group: "sandbox", face: "Karla-Medium-LGC", name: "Karla Medium" },
    { group: "sandbox", face: "Karla-Bold-LGC", name: "Karla Bold" },
    { group: "sandbox", face: "Karla-Italic-LGC", name: "Karla Italic" },
    { group: "sandbox", face: "Ephesis-Regular-LGC", name: "Ephesis" },
    { group: "engine", face: "arial", name: "arial, few accents" }
];

/** Directory of the sandbox fonts, from the pages. */
export const SANDBOX_FONTS_SRC = "./sandbox/fonts";

/**
 * Puts the fonts into a select, grouped.
 * @param {HTMLSelectElement} select - Select.
 */
export function fillFontSelect(select) {
    const groups = new Map();
    for (const font of FONTS) {
        let group = groups.get(font.group);
        if (!group) {
            group = document.createElement("optgroup");
            group.label = font.group;
            groups.set(font.group, group);
            select.append(group);
        }
        const option = document.createElement("option");
        option.value = font.face;
        option.textContent = font.name;
        group.append(option);
    }
}

/**
 * Makes a sandbox font known to the renderer. The layer takes a face the font atlas of the renderer has,
 * the engine loads only its own fonts by a face.
 * @param {Object} globe - Globe.
 * @param {string | undefined} face - Font face, nothing is done for a face that isn't a sandbox one.
 */
export function ensureSandboxFont(globe, face) {
    const font = FONTS.find((f) => f.face === face);
    const fontAtlas = globe.renderer.fontAtlas;
    if (font && font.group === "sandbox" && fontAtlas.atlasIndexes[fontAtlas.getFullIndex(face)] === undefined) {
        fontAtlas.loadFont(face, SANDBOX_FONTS_SRC, `${face}.json`);
    }
}

/**
 * Makes the fly function of a page: the camera goes to a place and is at the height that shows it
 * at the style zoom, as a Mapbox GL map at this zoom does.
 *
 * The zoom is to the ground, the terrain. How high it is at a place is known when the terrain there
 * is loaded: the camera goes by the ellipsoid first, and is put at its height over the terrain
 * when the terrain is there.
 * @param {Object} options -
 * @param {Object} options.globe - Globe.
 * @param {Function} options.LonLat - LonLat class of the engine.
 * @param {Function} options.resolutionFromZoom - Of the extension.
 * @returns {Function} - fly(lon, lat, zoom, duration = 2000), a duration of 0 jumps.
 */
export function createFly({ globe, LonLat, resolutionFromZoom }) {
    // Camera height that shows the place at the style zoom
    const zoomToHeight = (lat, zoom) => {
        const cam = globe.planet.camera;
        const viewportHeight = globe.renderer.handler.canvas.clientHeight;
        const resolution = resolutionFromZoom(zoom, lat);
        return (resolution * viewportHeight) / (2 * Math.tan((cam.getViewAngle() * Math.PI) / 360));
    };

    let target = null;

    // The terrain under the camera gets finer for a while after the camera has come
    setInterval(() => {
        if (!target) {
            return;
        }

        if (performance.now() > target.until) {
            target = null;
            return;
        }

        const cam = globe.planet.camera;
        const ll = cam.getLonLat();

        // Still on its way, or moved away by hand
        if (Math.abs(ll.lon - target.lon) > 1e-6 || Math.abs(ll.lat - target.lat) > 1e-6) {
            return;
        }

        const height = zoomToHeight(target.lat, target.zoom),
            overTerrain = cam.getAltitude();

        if (Math.abs(overTerrain - height) > height * 0.02) {
            cam.setLonLat(new LonLat(target.lon, target.lat, ll.height + height - overTerrain));
        }
    }, 300);

    return (lon, lat, zoom, duration = 2000) => {
        const ll = new LonLat(lon, lat, zoomToHeight(lat, zoom));
        target = { lon, lat, zoom, until: performance.now() + duration + 15000 };
        if (duration) {
            globe.planet.camera.flyLonLat(ll, { duration });
        } else {
            globe.planet.camera.setLonLat(ll);
        }
    };
}

/**
 * Makes a link go to another page of the sandbox with the view of this one: the place under the camera
 * and the style zoom.
 * @param {HTMLAnchorElement} link - Link, its href is the page.
 * @param {Object} globe - Globe.
 * @param {Function} getZoom - Returns the style zoom of the view.
 */
export function keepViewOnLink(link, globe, getZoom) {
    const page = link.getAttribute("href").split("?")[0];
    const update = () => {
        const ll = globe.planet.camera.getLonLat();
        link.href = `${page}?lon=${ll.lon.toFixed(5)}&lat=${ll.lat.toFixed(5)}&zoom=${getZoom().toFixed(2)}`;
    };
    // Before the browser takes the href, a middle click too
    link.addEventListener("mousedown", update);
    link.addEventListener("focus", update);
}
