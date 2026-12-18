import { describe, expect, test } from "vitest";
import * as units from "../../src/utils/units";

describe("units", () => {
    test("convert between length units", () => {
        expect(units.convert(units.m, units.km, 1500)).toBeCloseTo(1.5);
        expect(units.convert(units.km, units.m, 1.5)).toBeCloseTo(1500);
        expect(units.convert(units.ft, units.m, 1)).toBeCloseTo(0.3048);
        expect(units.convert(units.m, units.ft, 0.3048)).toBeCloseTo(1);
        expect(units.convert(units.km, units.ft, 0.0003048)).toBeCloseTo(1);
    });

    test("convert between speed units", () => {
        expect(units.convert(units.ms, units.kmh, 10)).toBeCloseTo(36);
        expect(units.convert(units.kmh, units.ms, 36)).toBeCloseTo(10);
    });

    test("convertExt uses the default number of decimals of the target unit", () => {
        expect(units.convertExt(true, units.m, units.km, 1234)).toBe("1.23");
        expect(units.convertExt(true, units.m, units.m, 12.7)).toBe("13");
    });

    test("convertExt uses the given number of decimals", () => {
        expect(units.convertExt(true, units.m, units.m, 12.345, 2)).toBe("12.35");
        expect(units.convertExt(true, units.m, units.km, 1234, 0)).toBe("1");
    });

    test("convertExt returns -- for NaN", () => {
        expect(units.convertExt(false, units.m, units.km, 1234)).toBe("--");
    });

    test("toString", () => {
        expect(units.toString(units.km)).toBe("km");
        expect(units.toString(units.kmh)).toBe("km/h");
    });
});
