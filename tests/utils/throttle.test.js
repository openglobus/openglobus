import { throttle } from "../../src/utils/shared";

describe("throttle", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    test("runs the first call at once and holds the next one till the end of the window", () => {
        const func = vi.fn();
        const throttled = throttle(func, 30);

        throttled();
        expect(func).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(10);
        throttled();
        expect(func).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(20);
        expect(func).toHaveBeenCalledTimes(2);
    });

    test("keeps a single pending call when the skip flag is on", () => {
        const func = vi.fn();
        const throttled = throttle(func, 30, true);

        throttled();
        for (let i = 0; i < 5; i++) {
            vi.advanceTimersByTime(5);
            throttled();
        }

        // 25 ms of the 30 ms window have passed
        expect(func).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(1);

        vi.advanceTimersByTime(5);
        expect(func).toHaveBeenCalledTimes(2);
    });

    test("cancel drops the pending call", () => {
        const func = vi.fn();
        const throttled = throttle(func, 30, true);

        throttled();
        vi.advanceTimersByTime(10);
        throttled();
        expect(vi.getTimerCount()).toBe(1);

        throttled.cancel();

        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(1000);
        expect(func).toHaveBeenCalledTimes(1);
    });

    test("cancel resets the window, so the next call runs at once", () => {
        const func = vi.fn();
        const throttled = throttle(func, 30, true);

        throttled();
        vi.advanceTimersByTime(10);
        throttled.cancel();

        // Without the reset the call would have been deferred till the end of the old window
        throttled();
        expect(func).toHaveBeenCalledTimes(2);

        // And the window starts over from here
        vi.advanceTimersByTime(10);
        throttled();
        expect(func).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(20);
        expect(func).toHaveBeenCalledTimes(3);
    });

    test("cancel on an idle function does nothing", () => {
        const func = vi.fn();
        const throttled = throttle(func, 30, true);

        expect(() => throttled.cancel()).not.toThrow();

        throttled();
        expect(func).toHaveBeenCalledTimes(1);
    });
});
