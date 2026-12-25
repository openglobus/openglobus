import { ShadowCascadeFit } from "../../src/control/planetCascadeShadowMap/ShadowCascadeFit";

// A ground plane seen from above: the deeper the slice goes, the wider it is
function split(height, far, maxCount, remember) {
    const fit = new ShadowCascadeFit();
    const measured = [];

    fit._ensureCascades(maxCount);
    fit._camera = { isOrthographic: false, viewAngle: 47, height: 1080 };
    fit._resolution = 2048;
    fit._near = height;
    fit._far = far;
    fit.fits[0].getTexelSize = (tiles, resolution, nearDepth, farDepth) => {
        tiles.nearestDepth = nearDepth;
        measured.push(`${nearDepth} ${farDepth}`);
        return Math.max(farDepth * 1.6, farDepth - nearDepth) / resolution;
    };
    if (!remember) {
        fit._measures.set = () => fit._measures;
    }

    const quality = fit._split(maxCount);
    const depths = [];
    fit.depths.forEach((depth) => depths.push(depth));

    return { depths, quality, falloff: fit.qualityFalloff, measured };
}

describe.each([
    [2, 30000, 4],
    [300, 60000, 4],
    [3000, 200000, 3],
    [40000, 900000, 4]
])("view from %i to %i meters, %i maps", (height, far, maxCount) => {
    const kept = split(height, far, maxCount, true);
    const plain = split(height, far, maxCount, false);

    test("the slices are the same as when each is measured anew", () => {
        expect(kept.depths).toEqual(plain.depths);
        expect(kept.quality).toBe(plain.quality);
        expect(kept.falloff).toBe(plain.falloff);
        expect(kept.depths.at(-1)).toBe(far);
    });

    test("no slice is measured twice", () => {
        expect(new Set(kept.measured).size).toBe(kept.measured.length);
        expect(kept.measured.length).toBeLessThanOrEqual(plain.measured.length);
    });
});
