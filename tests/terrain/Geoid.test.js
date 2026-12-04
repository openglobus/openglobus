import { Geoid } from "../../src/terrain/Geoid";

// 2 x 3 raster (north, equator, south rows); every sample of a row has the same value.
const model = (north, equator, south) => ({
    width: 2,
    height: 3,
    rlonres: 1 / 180,
    rlatres: 1 / 90,
    scale: 1,
    offset: 0,
    i: 0,
    rawfile: new Uint8Array([0, north, 0, north, 0, equator, 0, equator, 0, south, 0, south])
});

describe("Geoid.getHeight", () => {
    test("reads the model on the first query of the first raster cell", () => {
        const geoid = new Geoid({ model: model(10, 10, 10) });
        expect(geoid.getHeight(0, 90)).toBe(10);
    });

    test("reads the new model after setModel, in the same raster cell", () => {
        const geoid = new Geoid({ model: model(10, 10, 10) });
        expect(geoid.getHeight(180, 0)).toBe(10);

        geoid.setModel(model(20, 20, 20));
        expect(geoid.getHeight(180, 0)).toBe(20);
    });

    test("reads the south pole row at latitude -90", () => {
        const geoid = new Geoid({ model: model(10, 20, 30) });
        expect(geoid.getHeight(0, -90)).toBe(30);
        expect(geoid.getHeight(0, -89.999)).toBeCloseTo(30, 2);
        expect(geoid.getHeight(0, 90)).toBe(10);
        expect(geoid.getHeight(0, 0)).toBe(20);
    });
});
