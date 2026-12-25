import { EarthQuadTreeStrategy } from "../../src/quadTree/earth/EarthQuadTreeStrategy";
import { NOTRENDERING, RENDERING, WALKTHROUGH } from "../../src/quadTree/quadTree";
import { createStrategy } from "./quadTreeScene";

const TRANSITION_TIME = 580;

describe("level of detail transition interrupted by the next one", () => {
    let now, qts, root, kids, grandkids;

    const split = (node) => {
        if (!node.ready) {
            node.createChildNodes();
        }
        return node.nodes;
    };

    // As the tree walk leaves the nodes: the rendered ones, with everything above them walked through
    const drawFrame = (rendered) => {
        qts._collectRenderNodes = () => {
            for (const n of [root, ...kids, ...grandkids]) {
                n.prevState = n.state;
                n.state = rendered.includes(n) ? RENDERING : NOTRENDERING;
            }
            for (const n of rendered) {
                for (let p = n.parentNode; p; p = p.parentNode) {
                    p.state = WALKTHROUGH;
                }
            }
            qts._renderedNodes.push(...rendered);
        };
        qts._skipPreRender = true;
        qts.collectRenderNodes({});
    };

    const opacity = (n) => n.segment._transitionOpacity;

    beforeEach(() => {
        now = 1000;
        vi.spyOn(window.performance, "now").mockImplementation(() => now);

        qts = createStrategy(EarthQuadTreeStrategy);
        qts.disableNeighbors = true;
        qts.planet.terrain.equalizeVertices = false;
        qts._updateHorizonDist = () => {};
        qts._collectRenderedNodesMaxZoom = () => {};
        qts._collectViewCamerasRenderNodes = () => {};

        root = qts.quadTreeList[0];
        while (root.segment.tileZoom < 4) {
            root = split(root)[0];
        }
        kids = split(root);
        grandkids = split(kids[0]);
        [root, ...kids, ...grandkids].forEach((n) => {
            n.whileTerrainLoading = () => {};
        });

        drawFrame([root]);
        drawFrame([root]);
        drawFrame(kids);
        now += TRANSITION_TIME / 2;
        drawFrame(kids);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    test("a split node fades out under its children", () => {
        expect(opacity(root)).toBeCloseTo(1.5);
        kids.forEach((n) => expect(opacity(n)).toBeCloseTo(0.5));
        expect([...qts._fadingNodes.values()]).toEqual([root]);
    });

    test("the other children go on lighting up when a child is split", () => {
        now += TRANSITION_TIME / 4;
        drawFrame([kids[1], kids[2], kids[3], ...grandkids]);

        kids.slice(1).forEach((n) => expect(opacity(n)).toBeCloseTo(0.75));
        expect(opacity(root)).toBeCloseTo(1.25);
        expect(opacity(kids[0])).toBe(2);
        grandkids.forEach((n) => expect(opacity(n)).toBe(0));
    });

    test("every place keeps an opaque surface until the end of the transition", () => {
        for (let i = 0; i < 15; i++) {
            drawFrame([kids[1], kids[2], kids[3], ...grandkids]);
            kids.slice(1).forEach((n) => expect(Math.max(opacity(n), opacity(root))).toBeGreaterThanOrEqual(1));
            grandkids.forEach((n) => expect(Math.max(opacity(n), opacity(kids[0]))).toBeGreaterThanOrEqual(1));
            now += TRANSITION_TIME / 5;
        }
        expect(qts._fadingNodes.size).toBe(0);
    });
});
