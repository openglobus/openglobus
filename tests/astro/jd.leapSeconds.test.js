import { describe, expect, test } from "vitest";
import * as jd from "../../src/astro/jd";

const utc = (s) => jd.DateToUTC(new Date(s));
const taiMinusUtc = (s) => Math.round((jd.UTCtoTAI(utc(s)) - utc(s)) * jd.SECONDS_PER_DAY);

describe("jd leap seconds", () => {
    test("TAI - UTC", () => {
        expect(taiMinusUtc("1972-01-01T00:00:00Z")).toBe(10);
        expect(taiMinusUtc("2000-01-01T12:00:00Z")).toBe(32);
        expect(taiMinusUtc("2016-06-01T00:00:00Z")).toBe(36);
        // The last leap second so far was inserted at the end of 2016-12-31
        expect(taiMinusUtc("2017-01-01T00:00:00Z")).toBe(37);
        expect(taiMinusUtc("2026-01-01T00:00:00Z")).toBe(37);
    });

    test("TAItoUTC undoes UTCtoTAI", () => {
        for (const s of ["2016-06-01T00:00:00Z", "2017-06-01T00:00:00Z", "2026-01-01T00:00:00Z"]) {
            expect(jd.TAItoUTC(jd.UTCtoTAI(utc(s)))).toBeCloseTo(utc(s), 9);
        }
    });

    test("DateToTAI and TAItoDate", () => {
        const date = new Date("2026-01-01T10:00:00.000Z");
        expect((jd.DateToTAI(date) - utc(date)) * jd.SECONDS_PER_DAY).toBeCloseTo(37, 3);
        expect(Math.abs(jd.TAItoDate(jd.DateToTAI(date)).getTime() - date.getTime())).toBeLessThanOrEqual(1);
    });
});
