import { Globe, control, LonLat, XYZ, CubeRgbTerrain, EquiangularCubeQuadTreeStrategy, moon } from "../../lib/og.es.js";

const sat = new XYZ("LROC WAC 100m", {
    isBaseLayer: true,
    url: "https://{s}.terrain.openglobus.org/moon/sat_cube/{f}/{z}/{x}/{y}.webp",
    maxNativeZoom: 7,
    attribution: "Lunar Reconnaissance Orbiter - LROC WAC Global Morphology Mosaic 100m"
});

const terrain = new CubeRgbTerrain("LOLA + SLDEM", {
    url: "https://{s}.terrain.openglobus.org/moon/dem_cube/{f}/{z}/{x}/{y}.webp",
    maxNativeZoom: 7,
    maxZoom: 10,
    minHeight: -10000,
    resolution: 0.1,
    maxHeight: 10800,
    attribution: "LRO LOLA DEM 118m, LRO LOLA - SELENE Kaguya TC DEM Merge 60N60S 59m"
});

const globus = new Globe({
    target: "globus",
    name: "Moon",
    ellipsoid: moon,
    quadTreeStrategyPrototype: EquiangularCubeQuadTreeStrategy,
    maxAltitude: 5841727,
    terrain,
    layers: [sat],
    nightTextureSrc: null,
    specularTextureSrc: null,
    atmosphereEnabled: false,
    idleMode: true,
    fontsSrc: "../../res/fonts",
    sun: {
        localDateTime: new Date(Date.UTC(2026, 7, 4, 7, 0))
    }
});

globus.planet.addControl(new control.TimelineControl());
globus.planet.addControl(new control.DebugInfo());
globus.planet.addControl(new control.LayerSwitcher());
globus.planet.addControl(new control.ToggleWireframe());
globus.planet.addControl(new control.PlanetCascadeShadowMap());
globus.planet.addControl(new control.PlanetCascadeShadowMapConfig());

globus.planet.renderer.controls.SimpleSkyBackground.deactivate();

// Central peaks of the Copernicus crater
const { camera, ellipsoid } = globus.planet;
const eye = ellipsoid.lonLatToCartesian(new LonLat(-20.1, 8.9, 1500));
const look = ellipsoid.lonLatToCartesian(new LonLat(-20.1, 9.6, -2500));
camera.set(eye, look, ellipsoid.getSurfaceNormal3v(eye));
camera.update();

window.globus = globus;
