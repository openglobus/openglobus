import type { EventsHandler } from "../../Events";
import { View } from "../../ui/View";
import type { IViewParams, ViewEventsList } from "../../ui/View";

interface ITimelineDateInputParams extends IViewParams {
    date?: Date;
    minDate?: Date | null;
    maxDate?: Date | null;
}

type TimelineDateInputEventsList = ["change"];

const TIMELINEDATEINPUT_EVENTS: TimelineDateInputEventsList = ["change"];

const ICON_CALENDAR_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11zM7 11h5v5H7z"/></svg>';

const TEMPLATE = `<div class="og-timeline-datetime">
  <input class="og-timeline-datetime-date" type="text" inputmode="numeric" maxlength="10" spellcheck="false" autocomplete="off" placeholder="dd.mm.yyyy" title="Date, UTC"/>
  <input class="og-timeline-datetime-time" type="text" inputmode="numeric" maxlength="8" spellcheck="false" autocomplete="off" placeholder="hh:mm:ss" title="Time, UTC"/>
  <div class="og-timeline-datetime-picker" title="Pick date and time, UTC">
    ${ICON_CALENDAR_SVG}
    <input class="og-timeline-datetime-picker-input" type="datetime-local" step="1" tabindex="-1" aria-hidden="true"/>
  </div>
  <div class="og-timeline-datetime-zone">UTC</div>
</div>`;

const INVALID_CLASS = "og-timeline-datetime__invalid";
const LOCAL_CLASS = "og-timeline-datetime__local";

type DateField = "date" | "time";

function pad(value: number, length: number): string {
    return value.toString().padStart(length, "0");
}

/** Date part of the field, dd.mm.yyyy, in UTC as the scale shows it. */
export function formatInputDate(date: Date): string {
    return `${pad(date.getUTCDate(), 2)}.${pad(date.getUTCMonth() + 1, 2)}.${pad(date.getUTCFullYear(), 4)}`;
}

/** Time part of the field, hh:mm:ss in 24 hours, in UTC as the scale shows it. */
export function formatInputTime(date: Date): string {
    return `${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}:${pad(date.getUTCSeconds(), 2)}`;
}

function utcDate(year: number, month: number, day: number, hours: number, minutes: number, seconds: number): Date {
    const date = new Date(0);
    // setUTCFullYear keeps years below 100, which Date.UTC would move to the 1900s
    date.setUTCFullYear(year, month, day);
    date.setUTCHours(hours, minutes, seconds, 0);
    return date;
}

/**
 * Reads d.m.yyyy, with a dot, a slash or a dash between the parts.
 * @returns [year, month from 0, day], or null when it is no calendar date.
 */
export function parseInputDate(text: string): [number, number, number] | null {
    const match = /^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*$/.exec(text);

    if (!match) return null;

    const day = Number(match[1]),
        month = Number(match[2]) - 1,
        year = Number(match[3]);

    const date = utcDate(year, month, day, 0, 0, 0);

    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) {
        return null;
    }

    return [year, month, day];
}

/**
 * Reads h:m:s or h:m, with a colon or a dot between the parts.
 * @returns [hours, minutes, seconds], or null when it is no time of day.
 */
export function parseInputTime(text: string): [number, number, number] | null {
    const match = /^\s*(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?\s*$/.exec(text);

    if (!match) return null;

    const hours = Number(match[1]),
        minutes = Number(match[2]),
        seconds = match[3] !== undefined ? Number(match[3]) : 0;

    if (hours > 23 || minutes > 59 || seconds > 59) return null;

    return [hours, minutes, seconds];
}

/**
 * The value of a datetime-local input carries no time zone, so it is given the UTC
 * parts: the picker then shows the same time the scale does.
 */
export function toPickerValue(date: Date): string {
    return (
        `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}` +
        `T${formatInputTime(date)}`
    );
}

/** Reads the value of a datetime-local input as UTC, see {@link toPickerValue}. */
export function fromPickerValue(value: string): Date | null {
    const match = /^(\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);

    if (!match) return null;

    return utcDate(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        match[6] !== undefined ? Number(match[6]) : 0
    );
}

function daysInMonth(year: number, month: number): number {
    // Day 0 of the next month is the last day of this one
    return utcDate(year, month + 1, 0, 0, 0, 0).getUTCDate();
}

/**
 * Moves one part of the date, keeping the day inside the month when the month or the
 * year moves, so 31.01 a month later is 28.02 (or 29.02), not 03.03.
 * @param part - 0 is the day or the hours, 1 the month or the minutes, 2 the year or the seconds.
 */
export function stepDate(date: Date, field: DateField, part: number, delta: number): Date {
    const res = new Date(date.getTime());

    if (field === "time") {
        if (part === 0) {
            res.setUTCHours(res.getUTCHours() + delta);
        } else if (part === 1) {
            res.setUTCMinutes(res.getUTCMinutes() + delta);
        } else {
            res.setUTCSeconds(res.getUTCSeconds() + delta);
        }
        return res;
    }

    if (part === 0) {
        res.setUTCDate(res.getUTCDate() + delta);
        return res;
    }

    let year = res.getUTCFullYear(),
        month = res.getUTCMonth();

    if (part === 1) {
        month += delta;
        year += Math.floor(month / 12);
        month = ((month % 12) + 12) % 12;
    } else {
        year += delta;
    }

    res.setUTCFullYear(year, month, Math.min(res.getUTCDate(), daysInMonth(year, month)));

    return res;
}

/**
 * Date and time fields of the timeline, dd.mm.yyyy and hh:mm:ss in UTC, with a button
 * that opens the browser's own date and time picker.
 *
 * Enter or leaving an edited field applies it, Escape restores it, ArrowUp and ArrowDown
 * move the part under the caret. A field being edited is never overwritten while the
 * timeline plays.
 * @class
 *
 * @param {ITimelineDateInputParams} [options] - Options:
 * @param {Date} [options.date=new Date()] - Date the fields show.
 * @param {Date | null} [options.minDate=null] - Earliest date the picker offers, null for no limit.
 * @param {Date | null} [options.maxDate=null] - Latest date the picker offers, null for no limit.
 *
 * @fires change - Triggered when a date is typed in, stepped with the arrows or taken in the picker, with the new date.
 */
class TimelineDateInput extends View<null> {
    public override events: EventsHandler<TimelineDateInputEventsList> & EventsHandler<ViewEventsList>;

    protected _date: Date;
    protected _minDate: Date | null;
    protected _maxDate: Date | null;
    protected _dateEl: HTMLInputElement | null;
    protected _timeEl: HTMLInputElement | null;
    protected _pickerEl: HTMLElement | null;
    protected _pickerInputEl: HTMLInputElement | null;
    protected _dirty: Record<DateField, boolean>;
    protected _local: boolean;

    constructor(options: ITimelineDateInputParams = {}) {
        super({
            template: TEMPLATE
        });

        //@ts-ignore
        this.events = this.events.registerNames(TIMELINEDATEINPUT_EVENTS);

        this._date = options.date || new Date();
        this._minDate = options.minDate || null;
        this._maxDate = options.maxDate || null;
        this._dateEl = null;
        this._timeEl = null;
        this._pickerEl = null;
        this._pickerInputEl = null;
        this._dirty = { date: false, time: false };
        this._local = false;
    }

    public override render(params?: any): this {
        super.render(params);

        this._dateEl = this.select<HTMLInputElement>(".og-timeline-datetime-date");
        this._timeEl = this.select<HTMLInputElement>(".og-timeline-datetime-time");
        this._pickerEl = this.select(".og-timeline-datetime-picker");
        this._pickerInputEl = this.select<HTMLInputElement>(".og-timeline-datetime-picker-input");

        // Typing here must not reach the keyboard navigation, which listens on the document
        for (const type of ["keydown", "keyup", "keypress"]) {
            this.el!.addEventListener(type, this._stopPropagation);
        }

        for (const el of [this._dateEl!, this._timeEl!]) {
            el.addEventListener("input", this._onInput);
            el.addEventListener("keydown", this._onKeyDown);
            el.addEventListener("blur", this._onBlur);
        }

        this._pickerEl!.addEventListener("click", this._onPickerClick);
        this._pickerInputEl!.addEventListener("change", this._onPickerChange);

        this._applyLimits();
        this._applyLocal();
        this._sync(true);

        return this;
    }

    /** Date the fields show. */
    public get date(): Date {
        return this._date;
    }

    /**
     * Shows the date, except in a field the user is typing in. Does not dispatch.
     * @param {Date} date - Date to show.
     * @param {boolean} [force=false] - Overwrites the fields being typed in as well.
     */
    public setDate(date: Date, force: boolean = false) {
        this._date = date;
        this._sync(force);
    }

    /**
     * Whether the fields edit the local time of the Sun marker instead of the current
     * date. The local time is the clock under the camera and is not held to the min and
     * max dates, so the picker offers any date then.
     */
    public get local(): boolean {
        return this._local;
    }

    public set local(local: boolean) {
        if (this._local !== local) {
            this._local = local;
            this._applyLocal();
            this._applyLimits();
        }
    }

    protected _applyLocal() {
        if (!this.el) return;

        const zone = this._local ? "local time" : "UTC";

        this.el.classList.toggle(LOCAL_CLASS, this._local);
        this.select(".og-timeline-datetime-zone")!.textContent = this._local ? "Local" : "UTC";
        this._dateEl!.title = `Date, ${zone}`;
        this._timeEl!.title = `Time, ${zone}`;
        this._pickerEl!.title = `Pick date and time, ${zone}`;
    }

    /** Earliest and latest date the picker offers. */
    public setLimits(minDate: Date | null, maxDate: Date | null) {
        this._minDate = minDate;
        this._maxDate = maxDate;
        this._applyLimits();
    }

    protected _applyLimits() {
        if (!this._pickerInputEl) return;

        const minDate = this._local ? null : this._minDate,
            maxDate = this._local ? null : this._maxDate;

        this._pickerInputEl.min = minDate ? toPickerValue(minDate) : "";
        this._pickerInputEl.max = maxDate ? toPickerValue(maxDate) : "";
    }

    protected _sync(force: boolean = false) {
        this._syncField("date", this._dateEl, formatInputDate(this._date), force);
        this._syncField("time", this._timeEl, formatInputTime(this._date), force);
    }

    protected _syncField(field: DateField, el: HTMLInputElement | null, text: string, force: boolean) {
        if (!el) return;

        if (!force && (this._dirty[field] || document.activeElement === el)) return;

        this._dirty[field] = false;
        el.classList.remove(INVALID_CLASS);

        // Played back, the date comes every frame: writing the same text is not free
        if (el.value !== text) {
            el.value = text;
        }
    }

    protected _fieldOf(el: HTMLInputElement): DateField {
        return el === this._timeEl ? "time" : "date";
    }

    /**
     * Date the fields spell, the one being edited read from its text and the other one
     * from the date shown, so a time typed while the timeline plays lands on the day shown.
     */
    protected _readFields(): Date | null {
        const dateParts = this._dirty.date
            ? parseInputDate(this._dateEl!.value)
            : ([this._date.getUTCFullYear(), this._date.getUTCMonth(), this._date.getUTCDate()] as const);

        const timeParts = this._dirty.time
            ? parseInputTime(this._timeEl!.value)
            : ([this._date.getUTCHours(), this._date.getUTCMinutes(), this._date.getUTCSeconds()] as const);

        this._dateEl!.classList.toggle(INVALID_CLASS, !dateParts);
        this._timeEl!.classList.toggle(INVALID_CLASS, !timeParts);

        if (!dateParts || !timeParts) return null;

        return utcDate(dateParts[0], dateParts[1], dateParts[2], timeParts[0], timeParts[1], timeParts[2]);
    }

    protected _commit(date: Date) {
        this._date = date;
        this.events.dispatch(this.events.change, date);
        this._sync(true);
    }

    protected _stopPropagation = (e: Event) => {
        e.stopPropagation();
    };

    protected _onInput = (e: Event) => {
        const el = e.target as HTMLInputElement;
        this._dirty[this._fieldOf(el)] = true;
        el.classList.remove(INVALID_CLASS);
    };

    protected _onKeyDown = (e: KeyboardEvent) => {
        const el = e.target as HTMLInputElement;

        if (e.key === "Enter") {
            e.preventDefault();
            this._applyFields();
        } else if (e.key === "Escape") {
            e.preventDefault();
            this._sync(true);
            el.blur();
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            this._stepField(el, e.key === "ArrowUp" ? 1 : -1);
        }
    };

    protected _onBlur = (e: FocusEvent) => {
        if (this._dirty[this._fieldOf(e.target as HTMLInputElement)]) {
            this._applyFields();
        }

        this._sync(true);
    };

    protected _applyFields(): boolean {
        if (!this._dirty.date && !this._dirty.time) return true;

        const date = this._readFields();

        if (!date) return false;

        this._commit(date);

        return true;
    }

    protected _stepField(el: HTMLInputElement, delta: number) {
        const base = this._readFields() || this._date;
        const caret = el.selectionStart || 0;
        // dd.mm.yyyy and hh:mm:ss both have their second part at 3 and their third at 6
        const part = caret <= 2 ? 0 : caret <= 5 ? 1 : 2;

        this._commit(stepDate(base, this._fieldOf(el), part, delta));

        el.setSelectionRange(caret, caret);
    }

    protected _onPickerClick = () => {
        const input = this._pickerInputEl!;

        input.value = toPickerValue(this._date);

        try {
            input.showPicker();
        } catch {
            input.focus();
            input.click();
        }
    };

    protected _onPickerChange = () => {
        const date = fromPickerValue(this._pickerInputEl!.value);

        if (date) {
            this._dirty.date = this._dirty.time = false;
            this._commit(date);
        }
    };

    public override remove() {
        if (this.el) {
            for (const type of ["keydown", "keyup", "keypress"]) {
                this.el.removeEventListener(type, this._stopPropagation);
            }
        }

        for (const el of [this._dateEl, this._timeEl]) {
            if (el) {
                el.removeEventListener("input", this._onInput);
                el.removeEventListener("keydown", this._onKeyDown);
                el.removeEventListener("blur", this._onBlur);
            }
        }

        this._pickerEl?.removeEventListener("click", this._onPickerClick);
        this._pickerInputEl?.removeEventListener("change", this._onPickerChange);

        super.remove();
    }
}

export { TimelineDateInput };
