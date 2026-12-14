import { Globe, GlobusRgbTerrain, NetworkMonitor, OpenStreetMap } from "../../lib/og.es.js";

const globus = new Globe({
    target: "earth",
    name: "Earth",
    terrain: new GlobusRgbTerrain(),
    layers: [new OpenStreetMap()],
    atmosphereEnabled: true,
    fontsSrc: "../../res/fonts"
});

const monitor = NetworkMonitor.getDefault();

const stateEl = document.getElementById("state");
const sessionEl = document.getElementById("session");

const showState = () => {
    stateEl.textContent = monitor.isOnline ? "online" : "lost";
    stateEl.className = `state ${monitor.isOnline ? "online" : "offline"}`;
    sessionEl.textContent = String(monitor.session);
};

monitor.events.on("connectionlost", showState);
monitor.events.on("connectionrestored", showState);

showState();

window.globus = globus;
