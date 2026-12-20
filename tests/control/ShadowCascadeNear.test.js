import { ShadowCascadeFit } from "../../src/control/planetCascadeShadowMap/ShadowCascadeFit";

// What is seen between two view depths, with 6 maps of which nearCount are near ones
function fit(near, far, nearCount, mapCount = 6) {
    const cascades = new ShadowCascadeFit();
    const maps = Array.from({ length: mapCount }, () => ({ depthCamera: { width: 2048 } }));

    cascades._ensureCascades(mapCount);
    cascades._tiles.near = near;
    cascades._tiles.far = far;
    cascades.fits.forEach((item) => {
        item.updateTiles = () => true;
        item.getTexelSize = (tiles, resolution, nearDepth, farDepth) => {
            tiles.nearestDepth = nearDepth;
            return farDepth / resolution;
        };
        item.fit = (depthCamera, camera, nearDepth, farDepth) => nearDepth <= far && farDepth >= near;
    });
    cascades.fit(maps, { isOrthographic: false, viewAngle: 47, height: 1080 }, null, nearCount);

    const depths = [];
    cascades.depths.forEach((depth) => depths.push(depth));

    return { depths, count: cascades.cascadeCount, enabled: maps.map((map) => map.enabled) };
}

test("the near maps share the depths up to the near distance, the others start from it", () => {
    const { depths } = fit(0.5, 20000, 2);

    expect(depths[0]).toBe(0.5);
    expect(depths[1]).toBeCloseTo(5, 5);
    expect(depths[2]).toBe(50);
    expect(depths.at(-1)).toBe(20000);
});

test("nothing near leaves the near maps off and the others as they are without them", () => {
    const { depths, enabled } = fit(300, 20000, 2);
    const without = fit(300, 20000, 0, 4);

    expect(enabled.slice(0, 2)).toEqual([false, false]);
    expect(enabled.slice(2)).toEqual(without.enabled);
    expect(depths.slice(2)).toEqual(without.depths);
});

test("everything near leaves the others off", () => {
    const { depths, enabled } = fit(1, 4, 2);

    expect(depths[1]).toBeCloseTo(2, 5);
    expect(enabled).toEqual([true, true, false, false, false, false]);
});

test("works with near maps only", () => {
    const { count, enabled } = fit(1, 20000, 2, 2);

    expect(count).toBe(2);
    expect(enabled).toEqual([true, true]);
});
