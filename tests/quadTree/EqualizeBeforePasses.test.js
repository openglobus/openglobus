import { EarthQuadTreeStrategy } from "../../src/quadTree/earth/EarthQuadTreeStrategy";
import { createStrategy } from "./quadTreeScene";

function collect(equalizeVertices) {
    const qts = createStrategy(EarthQuadTreeStrategy),
        calls = [];

    qts.planet.terrain.equalizeVertices = equalizeVertices;
    qts._transitionOpacityEnabled = false;
    qts._skipPreRender = true;

    const node = (name) => ({
        __id: name,
        _neighborFrame: -1,
        clearNeighbors: () => {},
        getRenderedNodesNeighbors: () => calls.push("link " + name),
        segment: { tileZoom: 5, equalize: () => calls.push("equalize " + name) }
    });

    qts._updateHorizonDist = () => {};
    qts._collectRenderNodes = () => qts._renderedNodes.push(node("a"), node("b"));
    qts._collectRenderedNodesMaxZoom = () => {};
    qts._collectViewCamerasRenderNodes = () => calls.push("view cameras");

    qts.collectRenderNodes({});

    return calls;
}

describe("edges of the opaque nodes", () => {
    test("are joined once a frame, after the linking and before the passes", () => {
        expect(collect(true)).toEqual(["link a", "link b", "equalize b", "equalize a", "view cameras"]);
    });

    test("are left alone when the terrain does not equalize", () => {
        expect(collect(false)).toEqual(["link a", "link b", "view cameras"]);
    });
});
