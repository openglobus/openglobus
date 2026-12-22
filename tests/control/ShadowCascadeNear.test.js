import { ShadowCascadeFit } from "../../src/control/planetCascadeShadowMap/ShadowCascadeFit";

// What is seen between two view depths, with 6 maps of which nearCount are near ones
function fit(near, far, nearCount, mapCount = 6, params = {}) {
    const cascades = new ShadowCascadeFit(params);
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

test("the near maps start 10 m apart, the last one reaches the near distance, the others start from it", () => {
    const { depths } = fit(0.5, 20000, 2);

    expect(depths[0]).toBe(0.5);
    expect(depths[1]).toBe(10.5);
    expect(depths[2]).toBe(100);
    expect(depths.at(-1)).toBe(20000);
});

test("nothing near leaves the near maps off and the others as they are without them", () => {
    const { depths, enabled } = fit(300, 20000, 2);
    const without = fit(300, 20000, 0, 4);

    expect(enabled.slice(0, 2)).toEqual([false, false]);
    expect(enabled.slice(2)).toEqual(without.enabled);
    expect(depths.slice(2)).toEqual(without.depths);
});

test("four near maps up to 100 m", () => {
    const { depths } = fit(5, 20000, 4, 8);

    expect(depths.slice(0, 5)).toEqual([5, 15, 25, 35, 100]);
});

test("less than a step up to the near distance takes one map", () => {
    const { depths, enabled } = fit(95, 20000, 2);

    expect(depths.slice(0, 3)).toEqual([95, 100, 100]);
    expect(enabled.slice(0, 3)).toEqual([true, false, true]);
});

test("everything near leaves the others off", () => {
    const { depths, enabled } = fit(1, 14, 2);

    expect(depths[1]).toBe(11);
    expect(enabled).toEqual([true, true, false, false, false, false]);
});

test("works with near maps only", () => {
    const { count, enabled } = fit(1, 20000, 2, 2);

    expect(count).toBe(2);
    expect(enabled).toEqual([true, true]);
});
