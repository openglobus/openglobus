import { vi } from "vitest";

vi.mock("../../src/utils/RasterWorker", () => ({ getRasterWorker: () => null }));

import { writeArrayBuffer } from "geotiff";
import { GeoTIFFReader } from "../../src/layer/geotiff/GeoTIFFReader";

const URL = "https://example.com/data.tif";

function createTiff() {
    return writeArrayBuffer(new Uint8Array(16 * 8), {
        width: 16,
        height: 8,
        ModelPixelScale: [360 / 16, 180 / 8, 0],
        ModelTiepoint: [0, 0, 0, -180, 90, 0],
        GeographicTypeGeoKey: 4326
    });
}

// Answers a Range request with the requested bytes
function rangeResponse(buffer, init) {
    const [, start, end] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
    const last = Math.min(+end, buffer.byteLength - 1);
    return new Response(buffer.slice(+start, last + 1), {
        status: 206,
        headers: { "Content-Range": `bytes ${start}-${last}/${buffer.byteLength}` }
    });
}

function serve(respond) {
    vi.stubGlobal(
        "fetch",
        vi.fn(async (_url, init) => respond(init))
    );
}

async function openError(requestOptions) {
    const reader = new GeoTIFFReader({ workerPoolSize: 0, requestOptions });
    try {
        await reader.init(URL);
    } catch (err) {
        return err;
    } finally {
        reader.destroy();
    }
    return null;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

test("a missing file names the url and the HTTP status", async () => {
    serve(() => new Response(null, { status: 404, statusText: "Not Found" }));

    const err = await openError();

    expect(err.message).toBe(`[GeoTIFFReader] Failed to open ${URL}: HTTP 404 Not Found`);
    expect(err.cause.message).toBe("Request failed");
});

test("a server without Range support is told apart and suggests allowFullFile", async () => {
    serve(() => new Response(createTiff(), { status: 200 }));

    const err = await openError();

    expect(err.message).toBe(
        `[GeoTIFFReader] Failed to open ${URL}: the server ignores HTTP Range requests, ` +
            `set requestOptions.allowFullFile to read the whole file`
    );
});

test("allowFullFile opens the file of a server without Range support", async () => {
    serve(() => new Response(createTiff(), { status: 200 }));

    expect(await openError({ allowFullFile: true })).toBeNull();
});

test("a failed request names the network or CORS", async () => {
    serve(() => Promise.reject(new TypeError("Failed to fetch")));

    const err = await openError();

    expect(err.message).toBe(
        `[GeoTIFFReader] Failed to open ${URL}: no response (Failed to fetch), a network or CORS failure`
    );
});

test("an HTML page in place of the file is reported", async () => {
    serve(() => new Response("<!doctype html>", { status: 200, headers: { "Content-Type": "text/html" } }));

    const err = await openError({ allowFullFile: true });

    expect(err.message).toBe(`[GeoTIFFReader] Failed to open ${URL}: the server returned an HTML page, not a GeoTIFF`);
});

test("a file that is not a TIFF keeps the geotiff message", async () => {
    const notTiff = new Uint8Array(2048).buffer;
    serve((init) => rangeResponse(notTiff, init));

    const err = await openError();

    expect(err.message).toBe(`[GeoTIFFReader] Failed to open ${URL}: Invalid byte order value.`);
});
