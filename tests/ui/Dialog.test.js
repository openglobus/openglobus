import { Dialog } from "../../src/ui/Dialog";

function openDialog(options) {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const dialog = new Dialog(options);
    dialog.appendTo(host);

    const fired = [];
    dialog.events.on("remove", (d) => fired.push(["remove", d]));
    dialog.events.on("visibility", (v, d) => fired.push(["visibility", v, d]));

    return { host, dialog, fired };
}

function clickClose(dialog) {
    dialog.$buttons.querySelector(".og-button").click();
}

test.each([
    ["close()", (dialog) => dialog.close()],
    ["remove()", (dialog) => dialog.remove()],
    ["the close button", clickClose]
])("%s fires remove once", (_name, act) => {
    const { dialog, fired } = openDialog();

    act(dialog);
    act(dialog);

    expect(fired).toEqual([["remove", dialog]]);
});

test("close() with useHide fires visibility only", () => {
    const { host, dialog, fired } = openDialog({ useHide: true });

    dialog.close();
    dialog.close();

    expect(fired).toEqual([["visibility", false, dialog]]);
    expect(host.contains(dialog.el)).toBe(true);
});

test("the dialog is already detached when remove fires", () => {
    const { host, dialog } = openDialog();

    let attached = null;
    dialog.events.on("remove", () => (attached = host.contains(dialog.el)));
    dialog.close();

    expect(attached).toBe(false);
});

test("the close button works after the dialog is reopened", () => {
    const { host, dialog, fired } = openDialog();

    dialog.close();
    dialog.appendTo(host);
    clickClose(dialog);

    expect(host.contains(dialog.el)).toBe(false);
    expect(fired).toHaveLength(2);
});
