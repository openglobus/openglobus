import { describe, expect, test } from "vitest";
import { Clock } from "../src/Clock";
import * as jd from "../src/astro/jd";

const START = jd.DateToUTC(new Date("2026-01-01T00:00:00Z"));
const END = jd.addMilliseconds(START, 10000);

describe("Clock", () => {
    test("keeps the current date inside start and end", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: jd.addMilliseconds(END, 5000) });
        expect(clock.currentDate).toBe(END);
        clock.setDate(new Date("2025-01-01T00:00:00Z"));
        expect(clock.currentDate).toBe(START);
    });

    test("goes back to the start after the end and dispatches end", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: START });
        let ends = 0;
        clock.events.on("end", () => ends++);
        for (let i = 0; i < 11; i++) {
            clock.tick(1000);
        }
        expect(ends).toBe(1);
        expect(clock.currentDate).toBe(START);
    });

    test("does not move while stopped", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: START });
        clock.stop();
        clock.tick(1000);
        expect(clock.currentDate).toBe(START);
        clock.start();
        clock.tick(1000);
        expect(clock.currentDate).toBeGreaterThan(START);
    });

    test("calls the interval callback every delay", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: START });
        let calls = 0;
        clock.setInterval(2000, () => calls++);
        for (let i = 0; i < 8; i++) {
            clock.tick(500);
        }
        expect(calls).toBe(2);
        clock.clearInterval();
        for (let i = 0; i < 8; i++) {
            clock.tick(500);
        }
        expect(calls).toBe(2);
    });

    test("keeps calling the interval callback after going back to the start", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: START });
        let calls = 0;
        clock.setInterval(2000, () => calls++);
        // two passes over the 10 s range
        for (let i = 0; i < 44; i++) {
            clock.tick(500);
        }
        expect(calls).toBeGreaterThanOrEqual(8);
    });

    test("calls the interval callback when running backwards", () => {
        const clock = new Clock({ startDate: START, endDate: END, currentDate: END, multiplier: -1 });
        let calls = 0;
        clock.setInterval(2000, () => calls++);
        for (let i = 0; i < 8; i++) {
            clock.tick(500);
        }
        expect(calls).toBe(2);
    });
});
