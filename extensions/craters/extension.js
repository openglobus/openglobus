import { defineExtension, ProceduralTerrain } from "../../lib/og.es.js";

const SIZE = 33;
const RADIANS = Math.PI / 180;

function random(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function toUnit(lonLat) {
    const lon = lonLat.lon * RADIANS,
        lat = lonLat.lat * RADIANS,
        c = Math.cos(lat);
    return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)];
}

const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));

/**
 * Terrain pitted with craters as on the Moon.
 * @example
 * new CratersTerrain("Craters", { count: 20000, maxRadius: 150000 })
 */
class CratersTerrain extends ProceduralTerrain {
    constructor(name, options = {}) {
        super(name || "Craters", {
            plainGridSize: SIZE - 1,
            maxZoom: 14,
            maxNativeZoom: 10,
            maxHeight: 10000,
            ...options,
            getHeights: (segment) => this._craterHeights(segment)
        });
        this.count = options.count || 20000;
        this.seed = options.seed || 1;
        this.minRadius = options.minRadius || 3000;
        this.maxRadius = options.maxRadius || 150000;
        this._craters = null;
    }

    // Centers on the unit sphere and angular radii, many small craters and few large ones
    _createCraters(planetRadius) {
        const rnd = random(this.seed),
            k = this.minRadius / this.maxRadius,
            craters = [];
        for (let i = 0; i < this.count; i++) {
            const z = 2 * rnd() - 1,
                a = 2 * Math.PI * rnd(),
                s = Math.sqrt(1 - z * z),
                r = this.minRadius / (1 - rnd() * (1 - k));
            // Large craters are shallow for their size
            const depth = (0.2 * r) / (1 + r / 20000);
            craters.push({ c: [s * Math.cos(a), s * Math.sin(a), z], r: r / planetRadius, depth });
        }
        return craters;
    }

    _craterHeights(segment) {
        this._craters ||= this._createCraters(segment.planet.ellipsoid.equatorialSize);

        const e = segment.getExtent(),
            west = e.southWest.lon,
            north = e.northEast.lat,
            step = e.getWidth() / (SIZE - 1);

        const center = toUnit(segment.getLonLat(west + e.getWidth() * 0.5, north - e.getHeight() * 0.5));
        let radius = 0;
        for (const [x, y] of [
            [west, north],
            [west + e.getWidth(), north],
            [west, e.southWest.lat],
            [west + e.getWidth(), e.southWest.lat]
        ]) {
            radius = Math.max(radius, angle(center, toUnit(segment.getLonLat(x, y))));
        }

        // A crater and its rim reach twice its radius
        const near = this._craters.filter((c) => angle(center, c.c) < radius + 2 * c.r);

        const heights = new Float32Array(SIZE * SIZE);
        for (let i = 0; i < SIZE; i++) {
            for (let j = 0; j < SIZE; j++) {
                const p = toUnit(segment.getLonLat(west + j * step, north - i * step));
                let h = 0;
                for (const c of near) {
                    const d = angle(p, c.c) / c.r;
                    if (d < 2) {
                        const bowl = d < 1 ? d * d - 1 : 0,
                            rim = 0.25 * Math.exp(-((d - 1) * (d - 1)) / 0.04);
                        h += c.depth * (bowl + rim);
                    }
                }
                heights[i * SIZE + j] = h;
            }
        }
        return heights;
    }
}

export default defineExtension({
    id: "demo.craters",
    version: "1.0.0",
    extensionApi: "^1",

    activate() {
        return { CratersTerrain };
    }
});
