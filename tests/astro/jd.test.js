import { describe, expect, test } from "vitest";
import * as jd from "../../src/astro/jd";

const utc = (h, m = 0, s = 0, ms = 0) => jd.DateToUTC(new Date(Date.UTC(2026, 0, 1, h, m, s, ms)));

describe("jd", () => {
    test("addMinutes adds minutes", () => {
        const t = utc(10);
        expect(jd.addMinutes(t, 1)).toBeCloseTo(utc(10, 1), 8);
        expect(jd.addMinutes(t, 90)).toBeCloseTo(jd.addHours(t, 1.5), 8);
        expect(jd.addMinutes(t, -30)).toBeCloseTo(utc(9, 30), 8);
    });

    test("addMilliseconds, addSeconds, addHours and addDays", () => {
        const t = utc(10);
        expect(jd.addMilliseconds(t, 1500)).toBeCloseTo(utc(10, 0, 1, 500), 8);
        expect(jd.addSeconds(t, 30)).toBeCloseTo(utc(10, 0, 30), 8);
        expect(jd.addHours(t, 2)).toBeCloseTo(utc(12), 8);
        expect(jd.addDays(t, 1)).toBeCloseTo(jd.DateToUTC(new Date(Date.UTC(2026, 0, 2, 10))), 8);
    });

    test("getHours returns the UTC hour of the day with its fraction", () => {
        expect(jd.getHours(utc(0))).toBeCloseTo(0, 6);
        expect(jd.getHours(utc(0, 15))).toBeCloseTo(0.25, 6);
        expect(jd.getHours(utc(10))).toBeCloseTo(10, 6);
        expect(jd.getHours(utc(10, 30))).toBeCloseTo(10.5, 6);
        expect(jd.getHours(utc(12))).toBeCloseTo(12, 6);
        expect(jd.getHours(utc(12, 0, 0, 900))).toBeCloseTo(12 + 0.9 / 3600, 6);
        expect(jd.getHours(utc(23, 30))).toBeCloseTo(23.5, 6);
    });
});
