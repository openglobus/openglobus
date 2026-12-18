import { DepthRange } from "../../src/renderer/depthRange/DepthRange";
import { createEvents } from "../../src/Events";

function createDepthRange() {
    const renderer = { events: createEvents(["depthrange"]) };
    const depthRange = new DepthRange(renderer);
    depthRange._read = vi.fn(() => {
        depthRange.tiles = new Float32Array([5, 20, 0, 0, 3, 8, 0, 0, 0, -1, 0, 0]);
    });
    return { renderer, depthRange };
}

test("the depths are read while anyone listens", () => {
    const { renderer, depthRange } = createDepthRange();
    const first = vi.fn();
    const second = vi.fn();

    depthRange.frame();
    expect(depthRange._read).not.toHaveBeenCalled();

    renderer.events.on("depthrange", first);
    renderer.events.on("depthrange", second);
    depthRange.frame();
    expect(depthRange._read).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(depthRange);
    expect(second).toHaveBeenCalledWith(depthRange);

    renderer.events.off("depthrange", first);
    depthRange.frame();
    expect(depthRange._read).toHaveBeenCalledTimes(2);

    renderer.events.off("depthrange", second);
    depthRange.frame();
    expect(depthRange._read).toHaveBeenCalledTimes(2);
});

test("getRange takes all the tiles but the empty ones", () => {
    const { renderer, depthRange } = createDepthRange();
    const range = [0, 0];

    expect(depthRange.getRange(range)).toBe(false);

    renderer.events.on("depthrange", () => {});
    depthRange.frame();

    expect(depthRange.getRange(range)).toBe(true);
    expect(range).toEqual([3, 20]);
});
