import type { EventsHandler } from "../Events";
import { View } from "./View";
import type { IViewParams, ViewEventsList } from "./View";
import { stringTemplate } from "../utils/shared";

export interface ICheckboxParams extends IViewParams {
    label?: string;
    checked?: boolean;
    disabled?: boolean;
    indeterminate?: boolean;
}

type CheckboxEventsList = ["change"];

const SLIDER_EVENTS: CheckboxEventsList = ["change"];

const TEMPLATE = `<div class="og-checkbox">
      <div class="og-input-label">{label}</div>
      <div class="og-checkbox-input">
        <input type="checkbox" {checked}/>
      </div>
    </div>`;

/**
 * Checkbox with an optional mixed state.
 *
 * A click on a mixed checkbox always makes it checked. Setting `checked` clears the mixed state,
 * setting `indeterminate` leaves `checked` as it is and fires no `change`.
 * `setChecked(v, true)` is how a program shows a state without it reading as a user's click.
 *
 * @param {ICheckboxParams} [options]
 * @param {string} [options.label] - Label text.
 * @param {boolean} [options.checked=false] - Checked state.
 * @param {boolean} [options.disabled=false] - Disabled state.
 * @param {boolean} [options.indeterminate=false] - Mixed state, for a group where only some items are on.
 *
 * @example
 * const all = new ui.Checkbox({ label: "All layers", indeterminate: true });
 * all.events.on("change", (checked) => layers.forEach((layer) => layer.setVisibility(checked)));
 * all.appendTo(dialog.container);
 */
class Checkbox extends View<null> {
    public override events: EventsHandler<CheckboxEventsList> & EventsHandler<ViewEventsList>;

    protected $label: HTMLElement | null;
    protected $input: HTMLInputElement | null;

    protected _checked: boolean;
    protected _disabled: boolean;
    protected _indeterminate: boolean;

    constructor(options: ICheckboxParams = {}) {
        super({
            template: stringTemplate(TEMPLATE, {
                label: options.label || "",
                checked: options.checked ? "checked" : ""
            })
        });

        this._checked = options.checked || false;
        this._disabled = options.disabled || false;
        this._indeterminate = options.indeterminate || false;

        //@ts-ignore
        this.events = this.events.registerNames(SLIDER_EVENTS);

        this.$label = null;
        this.$input = null;
    }

    public set disabled(disabled: boolean) {
        this._disabled = disabled;
        this._updateDisabled();
    }

    protected _updateDisabled() {
        if (!this.el) return;
        if (this._disabled) {
            this.el.classList.add("og-input-disabled");
            this.$input?.setAttribute("aria-disabled", "true");
        } else {
            this.el.classList.remove("og-input-disabled");
            this.$input?.removeAttribute("aria-disabled");
        }
    }

    public get disabled(): boolean {
        return this._disabled;
    }

    public override render(params: any): this {
        super.render(params);

        this.$label = this.select(".og-input-label")!;
        if (this.$label.innerHTML === "") {
            this.$label.style.display = "none";
        }
        this.$input = this.select<HTMLInputElement>("input");
        this.$input!.checked = this._checked;
        this.$input!.indeterminate = this._indeterminate;

        this._updateDisabled();

        this._initEvents();

        return this;
    }

    protected _onResize = () => {};

    /**
     * Checked state. Setting it clears the mixed state, also when the value stays the same.
     */
    public set checked(isChecked: boolean) {
        this.setChecked(isChecked);
    }

    public get checked(): boolean {
        return this._checked;
    }

    /**
     * Sets the checked state and clears the mixed state. Fires `change` only when the value changes.
     * @param {boolean} isChecked - Checked state.
     * @param {boolean} [silent=false] - Do not fire "change".
     */
    public setChecked(isChecked: boolean, silent: boolean = false): void {
        this.indeterminate = false;
        if (isChecked !== this._checked) {
            this._checked = isChecked;
            if (this.$input) {
                this.$input.checked = this._checked;
            }
            if (!silent) {
                this.events.dispatch(this.events.change, this._checked, this);
            }
        }
    }

    /**
     * Mixed state. Setting it fires no `change` and does not touch `checked`.
     */
    public set indeterminate(isIndeterminate: boolean) {
        this._indeterminate = isIndeterminate;
        if (this.$input) {
            this.$input.indeterminate = isIndeterminate;
        }
    }

    public get indeterminate(): boolean {
        return this._indeterminate;
    }

    public override afterRender(parentNode: HTMLElement) {
        this._initEvents();
    }

    protected _initEvents() {
        //@ts-ignore
        this.el?.addEventListener("mousewheel", this._onMouseWheel);
        this.el?.addEventListener("wheel", this._onMouseWheelFF);
        this.$input?.addEventListener("click", this._onClick);
    }

    protected _clearEvents() {
        //@ts-ignore
        this.el?.removeEventListener("mousewheel", this._onMouseWheel);
        this.el?.removeEventListener("wheel", this._onMouseWheelFF);
        this.$input?.removeEventListener("click", this._onClick);
    }

    protected _onMouseWheel = (e: WheelEvent) => {
        if (this._disabled) return;
        //@ts-ignore
        e = e || window.event;
        e.preventDefault();
        e.stopPropagation();
    };

    protected _onMouseWheelFF = (e: WheelEvent) => {
        this._onMouseWheel(e);
    };

    protected _onClick = (e: Event) => {
        //@ts-ignore
        e = e || window.event;
        e.stopPropagation();

        if (this._disabled) {
            e.preventDefault();
            return;
        }

        if (this._indeterminate) {
            this._checked = false;
        }

        this.checked = !this._checked;
    };

    public override remove() {
        this._clearEvents();
        super.remove();
    }

    set visibility(visibility: boolean) {
        if (this.el) {
            if (visibility) {
                this.el.style.display = "";
            } else {
                this.el.style.display = "none";
            }
        }
    }
}

export { Checkbox };
