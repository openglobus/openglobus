import { MVT_POINT } from "../src/tile/VectorTile";
import { command, encodeTile, zigzag } from "./pbfWriter";

const tile = () =>
    encodeTile([
        {
            name: "place",
            features: [
                {
                    type: MVT_POINT,
                    properties: { name: "Rīga", class: "city" },
                    geometry: [command(1, 1), zigzag(1024), zigzag(2048)]
                }
            ]
        }
    ]);

const request = { z: 10, x: 582, y: 312, pointLayers: ["place"] };

describe("vector tiles worker", () => {
    let post, handler;

    beforeAll(async () => {
        const before = self.onmessage;
        await import("../src/tile/MVTWorker.worker.js");
        handler = self.onmessage;
        self.onmessage = before;
    });

    beforeEach(() => {
        post = vi.fn();
        vi.stubGlobal("postMessage", post);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test("decodes a task and posts the result back with its id", () => {
        handler({ data: { id: 7, data: tile(), request } });

        expect(post).toHaveBeenCalledTimes(1);
        const [message, transfer] = post.mock.calls[0];
        expect(message.id).toBe(7);
        expect(message.result.pointLayers.map((l) => l.name)).toEqual(["place"]);
        expect(Array.isArray(transfer)).toBe(true);
    });

    test("a tile that can't be decoded is posted back as null, the page isn't left waiting", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        handler({ data: { id: 8, data: new Uint8Array([0xff, 0xff, 0xff]), request } });

        expect(post).toHaveBeenCalledWith({ id: 8, result: null }, []);
    });

    test("what isn't a decoding task is ignored", () => {
        for (const data of [
            null,
            undefined,
            "decode",
            {},
            { id: "1", data: tile(), request },
            { id: 1, data: "tile", request },
            { id: 1, data: tile() },
            { id: 1, data: tile(), request: "place" }
        ]) {
            handler({ data });
        }

        expect(post).not.toHaveBeenCalled();
    });
});
