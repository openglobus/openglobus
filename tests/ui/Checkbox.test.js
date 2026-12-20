import { Checkbox } from "../../src/ui/Checkbox";

function addCheckbox(options) {
    const checkbox = new Checkbox(options);
    checkbox.appendTo(document.body);

    const fired = [];
    checkbox.events.on("change", (checked) => fired.push(checked));

    return { checkbox, fired, input: checkbox.el.querySelector("input") };
}

afterEach(() => {
    document.body.innerHTML = "";
});

test("is not mixed by default", () => {
    const { checkbox, input } = addCheckbox();

    expect(checkbox.indeterminate).toBe(false);
    expect(input.indeterminate).toBe(false);
});

test("the indeterminate option makes the input mixed", () => {
    const { checkbox, input } = addCheckbox({ indeterminate: true });

    expect(checkbox.indeterminate).toBe(true);
    expect(input.indeterminate).toBe(true);
    expect(input.hasAttribute("aria-checked")).toBe(false);
});

test("indeterminate set before render is applied by render", () => {
    const checkbox = new Checkbox();
    checkbox.indeterminate = true;
    checkbox.appendTo(document.body);

    expect(checkbox.el.querySelector("input").indeterminate).toBe(true);
});

test.each([true, false])("setting indeterminate keeps checked=%s and fires nothing", (checked) => {
    const { checkbox, fired, input } = addCheckbox({ checked });

    checkbox.indeterminate = true;
    expect(checkbox.indeterminate).toBe(true);
    expect(input.indeterminate).toBe(true);
    expect(checkbox.checked).toBe(checked);

    checkbox.indeterminate = false;
    expect(checkbox.indeterminate).toBe(false);
    expect(input.indeterminate).toBe(false);
    expect(checkbox.checked).toBe(checked);

    expect(fired).toEqual([]);
});

test.each([true, false])("a click on a mixed checkbox checks it, checked=%s underneath", (checked) => {
    const { checkbox, fired, input } = addCheckbox({ checked, indeterminate: true });

    input.click();

    expect(checkbox.indeterminate).toBe(false);
    expect(checkbox.checked).toBe(true);
    expect(input.indeterminate).toBe(false);
    expect(input.checked).toBe(true);
    expect(fired).toEqual([true]);
});

test.each([true, false])("a click toggles a checkbox that is not mixed, checked=%s", (checked) => {
    const { checkbox, fired, input } = addCheckbox({ checked });

    input.click();
    expect(checkbox.checked).toBe(!checked);
    expect(input.checked).toBe(!checked);

    input.click();
    expect(checkbox.checked).toBe(checked);
    expect(input.checked).toBe(checked);

    expect(fired).toEqual([!checked, checked]);
});

test("setting checked clears indeterminate, and fires change only for a new value", () => {
    const { checkbox, fired, input } = addCheckbox({ indeterminate: true });

    checkbox.checked = false;
    expect(checkbox.indeterminate).toBe(false);
    expect(input.indeterminate).toBe(false);
    expect(fired).toEqual([]);

    checkbox.indeterminate = true;
    checkbox.checked = true;
    expect(checkbox.indeterminate).toBe(false);
    expect(input.checked).toBe(true);
    expect(fired).toEqual([true]);
});

test("a silent setChecked checks the checkbox and fires nothing", () => {
    const { checkbox, fired, input } = addCheckbox();

    checkbox.setChecked(true, true);

    expect(checkbox.checked).toBe(true);
    expect(input.checked).toBe(true);
    expect(fired).toEqual([]);
});

test.each([true, false])("a silent setChecked(false) clears indeterminate, checked=%s underneath", (checked) => {
    const { checkbox, fired, input } = addCheckbox({ checked, indeterminate: true });

    checkbox.setChecked(false, true);

    expect(checkbox.indeterminate).toBe(false);
    expect(input.indeterminate).toBe(false);
    expect(checkbox.checked).toBe(false);
    expect(input.checked).toBe(false);
    expect(fired).toEqual([]);
});

test("setChecked without silent fires change once for a new value and not for the same one", () => {
    const { checkbox, fired } = addCheckbox();

    checkbox.setChecked(true);
    expect(fired).toEqual([true]);

    checkbox.setChecked(true);
    expect(fired).toEqual([true]);
});

test("a click after a silent setChecked fires change once", () => {
    const { checkbox, fired, input } = addCheckbox();

    checkbox.setChecked(true, true);
    input.click();

    expect(checkbox.checked).toBe(false);
    expect(input.checked).toBe(false);
    expect(fired).toEqual([false]);
});

test.each([
    { checked: false, indeterminate: false },
    { checked: true, indeterminate: false },
    { checked: false, indeterminate: true },
    { checked: true, indeterminate: true }
])("a click does not change a disabled checkbox, %o", (state) => {
    const { checkbox, fired, input } = addCheckbox({ ...state, disabled: true });

    input.click();

    expect({ checked: checkbox.checked, indeterminate: checkbox.indeterminate }).toEqual(state);
    expect({ checked: input.checked, indeterminate: input.indeterminate }).toEqual(state);
    expect(fired).toEqual([]);
});

test("disabled is announced, and the checkbox works again once enabled", () => {
    const { checkbox, fired, input } = addCheckbox({ disabled: true });

    expect(checkbox.el.classList.contains("og-input-disabled")).toBe(true);
    expect(input.getAttribute("aria-disabled")).toBe("true");

    checkbox.disabled = false;
    expect(checkbox.el.classList.contains("og-input-disabled")).toBe(false);
    expect(input.hasAttribute("aria-disabled")).toBe(false);

    input.click();
    expect(checkbox.checked).toBe(true);
    expect(fired).toEqual([true]);
});

test("setting checked still works on a disabled checkbox", () => {
    const { checkbox, fired, input } = addCheckbox({ disabled: true });

    checkbox.checked = true;

    expect(input.checked).toBe(true);
    expect(fired).toEqual([true]);
});

function wheelOver(checkbox) {
    const bubbled = [];
    const onWheel = (e) => bubbled.push(e);
    document.body.addEventListener("wheel", onWheel);

    const e = new WheelEvent("wheel", { bubbles: true, cancelable: true });
    checkbox.el.dispatchEvent(e);

    document.body.removeEventListener("wheel", onWheel);

    return { e, bubbled };
}

test("a wheel over the checkbox scrolls the page and does not reach a parent listener", () => {
    const { checkbox } = addCheckbox();

    const { e, bubbled } = wheelOver(checkbox);

    expect(e.defaultPrevented).toBe(false);
    expect(bubbled.length).toBe(0);
});

test("a wheel over a disabled checkbox scrolls the page and reaches a parent listener", () => {
    const { checkbox } = addCheckbox({ disabled: true });

    const { e, bubbled } = wheelOver(checkbox);

    expect(e.defaultPrevented).toBe(false);
    expect(bubbled.length).toBe(1);
});
