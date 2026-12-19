import { DebugInfo } from "../../src/control/DebugInfo";

test("addWatch shows the label as text, not as HTML", () => {
    const debugInfo = new DebugInfo();
    debugInfo.el = document.createElement("div");

    const label = '<img src="x" onerror="alert(1)"> a & b';
    const watch = { label };
    debugInfo.addWatch(watch);

    expect(debugInfo.el.querySelector("img")).toBeNull();
    expect(debugInfo.el.querySelector(".og-watch-label").textContent).toBe(label);
    expect(watch.valEl).toBe(debugInfo.el.querySelector(".og-watch-value"));
});
