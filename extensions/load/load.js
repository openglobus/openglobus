// Build the extension first: cd extensions/template && npm install && npm run build
// og is loaded as a file here, so load gives the extension this file. An app with og bundled inside
// passes it: import * as og from "@openglobus/og"; globe.extensions.load(url, { og })
import { Globe, OpenStreetMap } from "../../lib/og.es.js";

const globe = new Globe({
    target: "earth",
    layers: [new OpenStreetMap()],
    fontsSrc: "../../res/fonts"
});

const url = document.getElementById("url");
const integrity = document.getElementById("integrity");
const status = document.getElementById("status");

let loaded = null;

document.getElementById("load").onclick = async () => {
    try {
        loaded = await globe.extensions.load(url.value, { integrity: integrity.value || undefined });
        status.textContent = `${loaded.id} ${loaded.extension.version} is ${loaded.state}`;
    } catch (e) {
        status.textContent = e.message;
    }
};

document.getElementById("remove").onclick = async () => {
    if (loaded) {
        await globe.extensions.remove(loaded.id);
        status.textContent = `${loaded.id} is ${loaded.state}`;
    }
};

window.globe = globe;
