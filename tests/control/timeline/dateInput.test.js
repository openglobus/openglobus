import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
    TimelineDateInput,
    formatInputDate,
    formatInputTime,
    fromPickerValue,
    parseInputDate,
    parseInputTime,
    stepDate,
    toPickerValue
} from "../../../src/control/timeline/TimelineDateInput";
import { TimelineView } from "../../../src/control/timeline/TimelineView";
import { TimelineControl } from "../../../src/control/timeline/TimelineControl";
import { Clock } from "../../../src/Clock";
import { TimelineModel } from "../../../src/control/timeline/TimelineModel";
import { UTCtoDate } from "../../../src/astro/jd";

const utc = (...args) => new Date(Date.UTC(...args));

function renderInput(date) {
    const input = new TimelineDateInput({ date });
    const div = document.createElement("div");
    document.body.appendChild(div);
    input.appendTo(div);
    return input;
}

function type(el, text) {
    el.focus();
    el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
}

function key(el, name) {
    const e = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e;
}

/**
 * A view whose scale is 600 pixels wide, so that it draws and knows its scale division.
 */
function renderView(rangeStart, rangeEnd, currentDate, options = {}) {
    const view = new TimelineView({ rangeStart, rangeEnd, currentDate, ...options });
    const div = document.createElement("div");
    document.body.appendChild(div);
    view.appendTo(div);
    // The canvas mock of the setup draws no text
    view["_ctx"].fillText ??= () => {};
    view["_canvasEl"].width = 600 * view.canvasScale;
    view["_canvasEl"].height = 40 * view.canvasScale;
    view.draw();
    return view;
}

describe("Timeline date input text", () => {
    it("formats the date and the time in UTC", () => {
        const date = utc(2026, 0, 5, 3, 4, 9, 500);

        expect(formatInputDate(date)).toBe("05.01.2026");
        expect(formatInputTime(date)).toBe("03:04:09");
    });

    it("reads dd.mm.yyyy with any of the usual separators", () => {
        expect(parseInputDate("26.12.2026")).toEqual([2026, 11, 26]);
        expect(parseInputDate("1/2/2026")).toEqual([2026, 1, 1]);
        expect(parseInputDate(" 01-02-0050 ")).toEqual([50, 1, 1]);
    });

    it("rejects dates that are not on the calendar", () => {
        expect(parseInputDate("31.02.2026")).toBeNull();
        expect(parseInputDate("29.02.2025")).toBeNull();
        expect(parseInputDate("00.01.2026")).toBeNull();
        expect(parseInputDate("12.13.2026")).toBeNull();
        expect(parseInputDate("12.12.26")).toBeNull();
        expect(parseInputDate("")).toBeNull();
        expect(parseInputDate("29.02.2024")).toEqual([2024, 1, 29]);
    });

    it("reads hh:mm:ss, hh:mm and hh.mm.ss", () => {
        expect(parseInputTime("14:05:33")).toEqual([14, 5, 33]);
        expect(parseInputTime("14.05.33")).toEqual([14, 5, 33]);
        expect(parseInputTime("7:5")).toEqual([7, 5, 0]);
    });

    it("rejects times out of the day", () => {
        expect(parseInputTime("24:00:00")).toBeNull();
        expect(parseInputTime("12:60:00")).toBeNull();
        expect(parseInputTime("12:00:60")).toBeNull();
        expect(parseInputTime("12")).toBeNull();
    });

    it("gives the picker the UTC parts and reads them back as UTC", () => {
        const date = utc(2026, 11, 26, 14, 5, 33);
        const input = document.createElement("input");
        input.type = "datetime-local";

        expect(toPickerValue(date)).toBe("2026-12-26T14:05:33");

        input.value = toPickerValue(date);
        expect(fromPickerValue(input).getTime()).toBe(date.getTime());

        input.value = "2026-12-26T14:05";
        expect(fromPickerValue(input).getTime()).toBe(utc(2026, 11, 26, 14, 5, 0).getTime());

        input.value = "";
        expect(fromPickerValue(input)).toBeNull();
    });

    it("steps a month or a year keeping the day inside the month", () => {
        expect(stepDate(utc(2026, 0, 31), "date", 1, 1).getTime()).toBe(utc(2026, 1, 28).getTime());
        expect(stepDate(utc(2024, 1, 29), "date", 2, 1).getTime()).toBe(utc(2025, 1, 28).getTime());
        expect(stepDate(utc(2026, 0, 15), "date", 1, -1).getTime()).toBe(utc(2025, 11, 15).getTime());
        expect(stepDate(utc(2026, 0, 31), "date", 0, 1).getTime()).toBe(utc(2026, 1, 1).getTime());
        expect(stepDate(utc(2026, 0, 1, 23, 59, 59), "time", 2, 1).getTime()).toBe(utc(2026, 0, 2).getTime());
    });
});

describe("Timeline date input fields", () => {
    it("applies the typed time on Enter, on the day shown", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onChange = vi.fn();
        input.events.on("change", onChange);

        const timeEl = input.el.querySelector(".og-timeline-datetime-time");
        type(timeEl, "08:30:00");
        key(timeEl, "Enter");

        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange.mock.calls[0][0].getTime()).toBe(utc(2026, 11, 26, 8, 30, 0).getTime());
    });

    it("keeps the text being typed while the timeline plays", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const dateEl = input.el.querySelector(".og-timeline-datetime-date");
        const timeEl = input.el.querySelector(".og-timeline-datetime-time");

        type(dateEl, "01.0");
        input.setDate(utc(2026, 11, 26, 14, 5, 34));

        expect(dateEl.value).toBe("01.0");
        expect(timeEl.value).toBe("14:05:34");
    });

    it("marks a wrong date and does not apply it", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onChange = vi.fn();
        input.events.on("change", onChange);

        const dateEl = input.el.querySelector(".og-timeline-datetime-date");
        type(dateEl, "31.02.2026");
        key(dateEl, "Enter");

        expect(onChange).not.toHaveBeenCalled();
        expect(dateEl.classList.contains("og-timeline-datetime__invalid")).toBe(true);

        dateEl.blur();

        expect(dateEl.value).toBe("26.12.2026");
        expect(dateEl.classList.contains("og-timeline-datetime__invalid")).toBe(false);
    });

    it("does not move the time when a field is left untouched", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onChange = vi.fn();
        input.events.on("change", onChange);

        const timeEl = input.el.querySelector(".og-timeline-datetime-time");
        timeEl.focus();
        timeEl.blur();

        expect(onChange).not.toHaveBeenCalled();
    });

    it("catches up with the date when a focused field is left untouched", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const timeEl = input.el.querySelector(".og-timeline-datetime-time");

        timeEl.focus();
        input.setDate(utc(2026, 11, 26, 18, 0, 0));
        expect(timeEl.value).toBe("14:05:33");

        timeEl.blur();
        expect(timeEl.value).toBe("18:00:00");
    });

    it("restores the field on Escape", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const timeEl = input.el.querySelector(".og-timeline-datetime-time");

        type(timeEl, "99");
        key(timeEl, "Escape");

        expect(timeEl.value).toBe("14:05:33");
    });

    it("steps the part under the caret with the arrows", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onChange = vi.fn();
        input.events.on("change", onChange);

        const timeEl = input.el.querySelector(".og-timeline-datetime-time");
        timeEl.focus();
        timeEl.setSelectionRange(4, 4);
        key(timeEl, "ArrowUp");

        expect(onChange.mock.calls[0][0].getTime()).toBe(utc(2026, 11, 26, 14, 6, 33).getTime());
        expect(timeEl.value).toBe("14:06:33");
    });

    it("keeps the typing away from the keyboard navigation", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onDocumentKey = vi.fn();
        document.addEventListener("keydown", onDocumentKey);

        key(input.el.querySelector(".og-timeline-datetime-time"), "ArrowLeft");

        document.removeEventListener("keydown", onDocumentKey);
        expect(onDocumentKey).not.toHaveBeenCalled();
    });

    it("applies the date taken in the picker", () => {
        const input = renderInput(utc(2026, 11, 26, 14, 5, 33));
        const onChange = vi.fn();
        input.events.on("change", onChange);

        const picker = input.el.querySelector(".og-timeline-datetime-picker-input");
        picker.value = "2027-03-01T10:00:15";
        picker.dispatchEvent(new Event("change"));

        expect(onChange.mock.calls[0][0].getTime()).toBe(utc(2027, 2, 1, 10, 0, 15).getTime());
        expect(input.el.querySelector(".og-timeline-datetime-date").value).toBe("01.03.2027");
    });
});

describe("Timeline view with the date input", () => {
    beforeAll(() => {
        global.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    });

    it("shows the current date in the fields as the marker moves", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));

        view.model.current = utc(2026, 11, 26, 18, 30, 15);

        expect(view.el.querySelector(".og-timeline-datetime-time").value).toBe("18:30:15");
    });

    it("leaves the scale in place for a typed date it shows", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const start = view.model.rangeStartTime;

        const timeEl = view.el.querySelector(".og-timeline-datetime-time");
        type(timeEl, "03:00:00");
        key(timeEl, "Enter");

        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 3).getTime());
        expect(view.model.rangeStartTime).toBe(start);
    });

    it("centers the scale on a typed date out of sight, keeping the zoom", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const range = view.model.range;

        const dateEl = view.el.querySelector(".og-timeline-datetime-date");
        type(dateEl, "28.12.2026");
        key(dateEl, "Enter");

        const target = utc(2026, 11, 28, 12).getTime();
        expect(view.model.currentTime).toBe(target);
        expect(view.model.range).toBe(range);
        expect(view.model.rangeStartTime + range * 0.5).toBe(target);
    });

    it("steps by one smallest scale division", () => {
        // A day over 600 pixels is labeled by days with an hour between the notches
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const start = view.model.rangeStartTime;

        expect(view.divisionMs).toBeGreaterThan(0);

        view.step(1);
        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 12).getTime() + view.divisionMs);
        expect(view.model.rangeStartTime).toBe(start);

        view.step(-2);
        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 12).getTime() - view.divisionMs);
    });

    it("follows the marker with the scale when a step leaves it", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 23, 59));

        view.step(1);

        expect(view.model.rangeStartTime + view.model.range * 0.5).toBe(view.model.currentTime);
    });

    it("edits the Sun marker while the local time is on", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const onLocal = vi.fn();
        view.events.on("changelocaldatetime", onLocal);

        view.localDateTime = utc(2026, 11, 26, 9, 15, 0);
        view.localTime = true;

        const datetime = view.el.querySelector(".og-timeline-datetime");
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");

        expect(datetime.classList.contains("og-timeline-datetime__local")).toBe(true);
        expect(view.el.querySelector(".og-timeline-datetime-zone").textContent).toBe("Local");
        expect(timeEl.value).toBe("09:15:00");

        // The current marker playing on leaves the fields alone
        view.model.current = utc(2026, 11, 26, 12, 0, 1);
        expect(timeEl.value).toBe("09:15:00");

        type(timeEl, "20:00:00");
        key(timeEl, "Enter");

        const start = view.model.rangeStartTime;
        const target = utc(2026, 11, 26, 20).getTime();
        expect(view.localDateTime.getTime()).toBe(target);
        expect(onLocal.mock.calls.at(-1)[0].getTime()).toBe(target);
        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 12, 0, 1).getTime());
        expect(view.model.rangeStartTime).toBe(start);

        const dateEl = view.el.querySelector(".og-timeline-datetime-date");
        type(dateEl, "28.12.2026");
        key(dateEl, "Enter");

        expect(view.model.rangeStartTime + view.model.range * 0.5).toBe(utc(2026, 11, 28, 20).getTime());
    });

    it("goes back to the current marker when the local time is off", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));

        view.localDateTime = utc(2026, 11, 26, 9, 15, 0);
        view.localTime = true;

        const timeEl = view.el.querySelector(".og-timeline-datetime-time");
        type(timeEl, "11:");
        view.localTime = false;

        expect(timeEl.value).toBe("12:00:00");
        expect(view.el.querySelector(".og-timeline-datetime-zone").textContent).toBe("UTC");
    });

    it("leaves the fields out when asked", () => {
        const view = new TimelineView({ dateInput: false });
        view.appendTo(document.createElement("div"));

        expect(view.el.querySelector(".og-timeline-datetime")).toBeNull();
    });

    it("leaves the field on Enter, so it follows the marker again", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");

        type(timeEl, "08:00:00");
        key(timeEl, "Enter");

        expect(document.activeElement).not.toBe(timeEl);

        view["_stepForwardBtn"].events.dispatch(view["_stepForwardBtn"].events.click);

        expect(timeEl.value).toBe(formatInputTime(new Date(utc(2026, 11, 26, 8).getTime() + view.divisionMs)));
    });

    it("keeps the focus and the highlight on Enter with a wrong value", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");

        type(timeEl, "25:00:00");
        key(timeEl, "Enter");

        expect(document.activeElement).toBe(timeEl);
        expect(timeEl.classList.contains("og-timeline-datetime__invalid")).toBe(true);
    });

    it("steps from a date typed without Enter, and its blur moves nothing", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");
        const stepped = utc(2026, 11, 26, 8).getTime() + view.divisionMs;

        type(timeEl, "08:00:00");
        view["_stepForwardBtn"].events.dispatch(view["_stepForwardBtn"].events.click);

        expect(view.model.currentTime).toBe(stepped);
        expect(timeEl.value).toBe(formatInputTime(new Date(stepped)));

        timeEl.blur();
        expect(view.model.currentTime).toBe(stepped);
    });

    it("applies a date typed without Enter before playing", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");
        const play = vi.spyOn(view, "play").mockImplementation(() => {
            expect(view.model.currentTime).toBe(utc(2026, 11, 26, 8).getTime());
        });

        type(timeEl, "08:00:00");
        view["_playBtn"].setActive(true);

        expect(play).toHaveBeenCalledTimes(1);
        expect(document.activeElement).not.toBe(timeEl);
    });

    it("drops the typing and leaves the field when the local time is switched", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const timeEl = view.el.querySelector(".og-timeline-datetime-time");

        view.localDateTime = utc(2026, 11, 26, 9, 15, 0);
        type(timeEl, "08:00:00");
        view.localTime = true;

        expect(document.activeElement).not.toBe(timeEl);
        expect(timeEl.value).toBe("09:15:00");
        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 12).getTime());
        expect(view.localDateTime.getTime()).toBe(utc(2026, 11, 26, 9, 15).getTime());
    });

    it("keeps a click beyond maxDate on the limit, for the model and every setcurrent", () => {
        const maxDate = utc(2026, 11, 26, 15);
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12), { maxDate });
        const onSetCurrent = vi.fn();
        view.events.on("setcurrent", onSetCurrent);

        // 22:00 is 22/24 of the 600 pixel scale
        const canvas = view["_canvasEl"];
        canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 40, width: 600, height: 40 });
        view["_startScaleDrag"](550, null);
        view["_stopScaleDrag"](550);

        expect(view.model.currentTime).toBe(maxDate.getTime());
        expect(onSetCurrent).toHaveBeenCalled();
        for (const [date] of onSetCurrent.mock.calls) {
            expect(date.getTime()).toBe(maxDate.getTime());
        }
    });
});

describe("Timeline control with limits", () => {
    beforeAll(() => {
        global.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    });

    it("starts inside the limits, with the marker on the scale", () => {
        const minDate = utc(2026, 11, 26, 6);
        const control = new TimelineControl({ current: utc(2026, 11, 25, 6), minDate });
        const div = document.createElement("div");
        document.body.appendChild(div);

        control.renderer = {
            div,
            events: { on: () => {}, off: () => {} },
            handler: { defaultClock: new Clock() },
            controls: { navigation: { activate: () => {}, deactivate: () => {} } },
            getUIContainer: () => div,
            topLeftContainer: () => div,
            requestRedraw: () => {}
        };
        control.oninit();

        const model = control.model;

        expect(model.currentTime).toBe(minDate.getTime());
        expect(model.rangeStartTime).toBeLessThanOrEqual(minDate.getTime());
        expect(model.rangeEndTime).toBeGreaterThanOrEqual(minDate.getTime());
        expect(div.querySelector(".og-timeline-datetime-date").value).toBe("26.12.2026");
        expect(div.querySelector(".og-timeline-datetime-time").value).toBe("06:00:00");
    });
});

/**
 * Runs the animation frames by hand, each one the given milliseconds after the last.
 */
function manualFrames() {
    let callbacks = [];
    let now = 0;
    let lastId = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
        callbacks.push(cb);
        return ++lastId;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(window.performance, "now").mockImplementation(() => now);

    return {
        get pending() {
            return callbacks.length;
        },
        run(ms) {
            now += ms;
            const run = callbacks;
            callbacks = [];
            run.forEach((cb) => cb(now));
        }
    };
}

describe("Timeline limits", () => {
    beforeAll(() => {
        global.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("brings the current date inside new limits, then reports them", () => {
        const model = new TimelineModel({ current: utc(2026, 11, 26, 18) });
        const order = [];
        model.events.on("current", (d) => order.push(["current", d.getTime()]));
        model.events.on("limitschange", (min, max) => order.push(["limitschange", min, max.getTime()]));

        model.maxDate = utc(2026, 11, 26, 15);

        expect(model.currentTime).toBe(utc(2026, 11, 26, 15).getTime());
        expect(order).toEqual([
            ["current", utc(2026, 11, 26, 15).getTime()],
            ["limitschange", null, utc(2026, 11, 26, 15).getTime()]
        ]);
    });

    it("leaves the current date and stays quiet while it is inside", () => {
        const model = new TimelineModel({ current: utc(2026, 11, 26, 12) });
        const onCurrent = vi.fn();
        model.events.on("current", onCurrent);

        model.setLimits(utc(2026, 11, 26, 6), utc(2026, 11, 26, 18));

        expect(model.currentTime).toBe(utc(2026, 11, 26, 12).getTime());
        expect(onCurrent).not.toHaveBeenCalled();
    });

    it("refuses a minDate later than the maxDate, and keeps the limits it had", () => {
        const minDate = utc(2026, 11, 26, 6),
            maxDate = utc(2026, 11, 26, 18);
        const model = new TimelineModel({ current: utc(2026, 11, 26, 12), minDate, maxDate });

        expect(() => (model.minDate = utc(2026, 11, 26, 20))).toThrow(RangeError);
        expect(() => (model.maxDate = utc(2026, 11, 26, 5))).toThrow(RangeError);
        expect(() => model.setLimits(maxDate, minDate)).toThrow(RangeError);
        expect(() => new TimelineModel({ minDate: maxDate, maxDate: minDate })).toThrow(RangeError);

        expect(model.minDate).toBe(minDate);
        expect(model.maxDate).toBe(maxDate);
    });

    it("moves the whole interval at once, past the old maxDate", () => {
        const model = new TimelineModel({
            current: utc(2026, 11, 26, 12),
            minDate: utc(2026, 11, 26, 6),
            maxDate: utc(2026, 11, 26, 18)
        });

        model.setLimits(utc(2026, 11, 27, 6), utc(2026, 11, 27, 18));

        expect(model.currentTime).toBe(utc(2026, 11, 27, 6).getTime());
    });

    it("stops playing at the maxDate", () => {
        const frames = manualFrames();
        const maxDate = utc(2026, 11, 26, 12, 0, 1);
        const model = new TimelineModel({ current: utc(2026, 11, 26, 12), maxDate });
        // As the view does
        const onLimit = vi.fn(() => model.stop());
        model.events.on("limitreached", onLimit);

        model.play();
        frames.run(600);
        expect(model.stopped()).toBe(false);

        frames.run(600);
        expect(model.currentTime).toBe(maxDate.getTime());
        expect(onLimit).toHaveBeenCalledTimes(1);
        expect(model.stopped()).toBe(true);
        expect(frames.pending).toBe(0);
    });

    it("pauses the view at the minDate while playing back", () => {
        const frames = manualFrames();
        const minDate = utc(2026, 11, 26, 11, 59, 59);
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12), { minDate });
        const onPause = vi.fn();
        view.events.on("pause", onPause);

        view.playBack();
        frames.run(2000);

        expect(view.model.currentTime).toBe(minDate.getTime());
        expect(view.model.stopped()).toBe(true);
        expect(frames.pending).toBe(0);
        expect(onPause).toHaveBeenCalledTimes(1);
        expect(view["_pauseBtn"].isActive).toBe(true);
        expect(view["_playBackBtn"].isActive).toBe(false);
    });

    it("gives the new limits to the picker and keeps the marker in sight", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const picker = view.el.querySelector(".og-timeline-datetime-picker-input");

        view.model.setLimits(utc(2026, 11, 28, 6), utc(2026, 11, 28, 18));

        expect(picker.min).toBe("2026-12-28T06:00:00");
        expect(picker.max).toBe("2026-12-28T18:00:00");
        expect(view.el.querySelector(".og-timeline-datetime-date").value).toBe("28.12.2026");
        expect(view.model.rangeStartTime + view.model.range * 0.5).toBe(utc(2026, 11, 28, 6).getTime());
    });

    it("moves the scene clock with the current date a new limit moved", () => {
        const control = new TimelineControl({ current: utc(2026, 11, 26, 18) });
        const div = document.createElement("div");
        document.body.appendChild(div);
        const defaultClock = new Clock();

        control.renderer = {
            div,
            events: { on: () => {}, off: () => {} },
            handler: { defaultClock },
            controls: { navigation: { activate: () => {}, deactivate: () => {} } },
            getUIContainer: () => div,
            topLeftContainer: () => div,
            requestRedraw: () => {}
        };
        control.oninit();

        control.maxDate = utc(2026, 11, 26, 15);

        expect(control.model.currentTime).toBe(utc(2026, 11, 26, 15).getTime());
        expect(Math.abs(UTCtoDate(defaultClock.currentDate).getTime() - utc(2026, 11, 26, 15).getTime())).toBeLessThan(
            1000
        );
    });

    it("gives the picker the limits set before the control was added", () => {
        const control = new TimelineControl({ current: utc(2026, 11, 26, 12) });
        control.setLimits(utc(2026, 11, 26, 6), utc(2026, 11, 26, 18));

        const div = document.createElement("div");
        document.body.appendChild(div);
        control.renderer = {
            div,
            events: { on: () => {}, off: () => {} },
            handler: { defaultClock: new Clock() },
            controls: { navigation: { activate: () => {}, deactivate: () => {} } },
            getUIContainer: () => div,
            topLeftContainer: () => div,
            requestRedraw: () => {}
        };
        control.oninit();

        const picker = div.querySelector(".og-timeline-datetime-picker-input");
        expect(picker.min).toBe("2026-12-26T06:00:00");
        expect(picker.max).toBe("2026-12-26T18:00:00");
    });

    it("leaves the scale where it was moved to when the limits keep the marker", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        view.model.set(utc(2026, 11, 28, 0), utc(2026, 11, 29, 0));

        view.model.maxDate = utc(2026, 11, 26, 18);

        expect(view.model.rangeStartTime).toBe(utc(2026, 11, 28, 0).getTime());
    });

    it("goes on playing when a listener moves the time, with no limits", () => {
        const frames = manualFrames();
        const start = utc(2026, 11, 26, 12);
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), start);
        const onLimit = vi.fn();
        view.model.events.on("limitreached", onLimit);
        view.events.on("setcurrent", (d) => {
            if (d.getTime() >= start.getTime() + 1000) {
                view.model.current = start;
            }
        });

        view.play();
        for (let i = 0; i < 6; i++) {
            frames.run(600);
        }

        expect(view.model.stopped()).toBe(false);
        expect(onLimit).not.toHaveBeenCalled();
        view.pause();
    });

    it("keeps one animation loop when playing restarts from limitreached", () => {
        const frames = manualFrames();
        const start = utc(2026, 11, 26, 12);
        const model = new TimelineModel({ current: start, maxDate: utc(2026, 11, 26, 12, 0, 1) });
        const onLimit = vi.fn(() => {
            model.stop();
            model.current = start;
            model.play();
        });
        model.events.on("limitreached", onLimit);

        model.play();
        for (let i = 0; i < 10; i++) {
            frames.run(600);
            expect(frames.pending).toBe(1);
        }

        expect(onLimit.mock.calls.length).toBeGreaterThanOrEqual(3);
        model.stop();
    });
});

describe("Timeline control drags and limits", () => {
    beforeAll(() => {
        global.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    /**
     * Adds the control to the little of the renderer it touches, with a 600 pixel scale.
     */
    function addControl(control) {
        const div = document.createElement("div");
        document.body.appendChild(div);
        const defaultClock = new Clock();

        control.renderer = {
            div,
            events: { on: () => {}, off: () => {} },
            handler: { defaultClock },
            controls: { navigation: { activate: () => {}, deactivate: () => {} } },
            getUIContainer: () => div,
            topLeftContainer: () => div,
            requestRedraw: () => {}
        };
        control.oninit();

        const view = control["_timelineView"];
        view["_ctx"].fillText ??= () => {};
        view["_canvasEl"].width = 600 * view.canvasScale;
        view["_canvasEl"].height = 40 * view.canvasScale;
        view.draw();

        return { view, defaultClock, div };
    }

    /** Drags the current marker by the given pixels, with a frame played meanwhile. */
    function dragCurrent(view, frames, dx) {
        view["_startCurrentDrag"](300, new Event("pointerdown"));
        view["_moveCurrentDrag"](300 + dx);
        frames.run(600);
        view["_stopCurrentDrag"]();
    }

    it("leaves the clock stopped when a limit paused the timeline during the drag", () => {
        const frames = manualFrames();
        const control = new TimelineControl({
            current: utc(2026, 11, 26, 12),
            maxDate: utc(2026, 11, 26, 13)
        });
        const { view, defaultClock } = addControl(control);

        view.play();
        expect(defaultClock["_running"]).toBe(1);

        // Two hours to the right, past the maxDate
        dragCurrent(view, frames, 50);

        expect(control.model.currentTime).toBe(utc(2026, 11, 26, 13).getTime());
        expect(control.model.stopped()).toBe(true);
        expect(defaultClock["_running"]).toBe(0);
    });

    it("runs the clock again after a drag inside the limits while playing", () => {
        const frames = manualFrames();
        const control = new TimelineControl({
            current: utc(2026, 11, 26, 12),
            maxDate: utc(2026, 11, 26, 18)
        });
        const { view, defaultClock } = addControl(control);

        view.play();
        dragCurrent(view, frames, 25);

        expect(control.model.stopped()).toBe(false);
        expect(defaultClock["_running"]).toBe(1);
        view.pause();
    });

    it("shows the marker on the nearest limit set before the control was added", () => {
        const control = new TimelineControl({ current: utc(2026, 11, 26, 12) });
        control.setLimits(utc(2026, 11, 28, 6), utc(2026, 11, 28, 18));

        const { view, div } = addControl(control);
        const model = control.model;

        expect(model.currentTime).toBe(utc(2026, 11, 28, 6).getTime());
        expect(model.rangeStartTime).toBeLessThanOrEqual(model.currentTime);
        expect(model.rangeEndTime).toBeGreaterThanOrEqual(model.currentTime);
        expect(view["_currentEl"].style.display).not.toBe("none");
        expect(div.querySelector(".og-timeline-datetime-date").value).toBe("28.12.2026");
    });
});

