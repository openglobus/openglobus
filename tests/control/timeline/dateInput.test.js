import { beforeAll, describe, expect, it, vi } from "vitest";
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
function renderView(rangeStart, rangeEnd, currentDate) {
    const view = new TimelineView({ rangeStart, rangeEnd, currentDate });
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

        expect(toPickerValue(date)).toBe("2026-12-26T14:05:33");
        expect(fromPickerValue("2026-12-26T14:05:33").getTime()).toBe(date.getTime());
        expect(fromPickerValue("2026-12-26T14:05").getTime()).toBe(utc(2026, 11, 26, 14, 5, 0).getTime());
        expect(fromPickerValue("")).toBeNull();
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

    it("centers the scale on a typed date, keeping the zoom", () => {
        const view = renderView(utc(2026, 11, 26, 0), utc(2026, 11, 27, 0), utc(2026, 11, 26, 12));
        const range = view.model.range;

        const timeEl = view.el.querySelector(".og-timeline-datetime-time");
        type(timeEl, "03:00:00");
        key(timeEl, "Enter");

        const target = utc(2026, 11, 26, 3).getTime();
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

        const target = utc(2026, 11, 26, 20).getTime();
        expect(view.localDateTime.getTime()).toBe(target);
        expect(onLocal.mock.calls.at(-1)[0].getTime()).toBe(target);
        expect(view.model.currentTime).toBe(utc(2026, 11, 26, 12, 0, 1).getTime());
        expect(view.model.rangeStartTime + view.model.range * 0.5).toBe(target);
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
});
