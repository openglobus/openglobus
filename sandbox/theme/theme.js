import * as og from "../../lib/og.es.js";

const { Globe, GlobusRgbTerrain, OpenStreetMap, Bing, control, ui } = og;

const osm = new OpenStreetMap();
const sat = new Bing();

const globus = new Globe({
    target: "earth",
    name: "Earth",
    terrain: new GlobusRgbTerrain(),
    layers: [osm, sat],
    atmosphereEnabled: false
});

// The globe adds the navigation, the coordinates, the scale and the compass itself
globus.planet.addControls([
    new control.LayerSwitcher(),
    new control.TimelineControl(),
    new control.ShowFps(),
    new control.MyLocation(),
    new control.Theme(),
    new control.OrthoSwitcher(),
    new control.DebugInfo()
]);

const dialog = new ui.Dialog({
    title: "Theme check",
    visible: true,
    width: 260,
    left: 200,
    top: 120
});

dialog.appendTo(globus.planet.renderer.div);

const slider = new ui.Slider({ label: "Slider", value: 40, min: 0, max: 100 });
slider.appendTo(dialog.container);

const input = new ui.Input({ label: "Input", value: "text" });
input.appendTo(dialog.container);

const checkbox = new ui.Checkbox({ label: "Checkbox", checked: true });
checkbox.appendTo(dialog.container);

const checkboxOff = new ui.Checkbox({ label: "Unchecked", checked: false });
checkboxOff.appendTo(dialog.container);

const color = new ui.Color({ label: "Color", value: "#3871e1" });
color.appendTo(dialog.container);

const titleBar = new ui.TitleBarView({ title: "Title bar" });
titleBar.appendTo(dialog.container);

const button = new ui.ToggleButton({ classList: ["og-button-size__20"], text: "T", isActive: true });
button.appendTo(dialog.container);

window.__globus__ = globus;
window.og = og;
