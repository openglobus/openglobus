import { describe, expect, test } from "vitest";
import * as jd from "../../src/astro/jd";

const iso = (t) => jd.UTCtoDate(t).toISOString();

describe("jd.UTCtoDate", () => {
    test("keeps whole seconds after adding time", () => {
        const t = jd.DateToUTC(new Date("2026-01-01T10:00:00.000Z"));
        expect(iso(jd.addSeconds(t, 30))).toBe("2026-01-01T10:00:30.000Z");
        expect(iso(jd.addMilliseconds(t, 1500))).toBe("2026-01-01T10:00:01.500Z");
        expect(iso(jd.addHours(t, 2))).toBe("2026-01-01T12:00:00.000Z");
    });

    test("is the inverse of DateToUTC", () => {
        const start = Date.UTC(2026, 0, 1);
        for (let ms = 0; ms < 2 * 86400000; ms += 7777) {
            expect(jd.UTCtoDate(jd.DateToUTC(new Date(start + ms))).getTime()).toBe(start + ms);
        }
    });

    test("noon, midnight and the milliseconds before them", () => {
        for (const s of [
            "2026-01-01T00:00:00.000Z",
            "2026-01-01T11:59:59.999Z",
            "2026-01-01T12:00:00.000Z",
            "2026-01-01T23:59:59.999Z",
            "2026-12-31T23:59:59.999Z",
            "2024-02-29T18:30:00.000Z"
        ]) {
            expect(iso(jd.DateToUTC(new Date(s)))).toBe(s);
        }
    });
});
