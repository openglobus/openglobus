import { WMS } from "../../src/layer/WMS";

function createUrl(url) {
    return WMS.createRequestUrl(url, "roads", undefined, undefined, undefined, "EPSG:4326", "0,0,1,1");
}

test.each([
    ["https://example.org/wms", "https://example.org/wms?LAYERS=roads"],
    ["https://example.org/wms?", "https://example.org/wms?LAYERS=roads"],
    ["https://example.org/mapserv?map=/city.map", "https://example.org/mapserv?map=/city.map&LAYERS=roads"],
    ["https://example.org/mapserv?map=/city.map&", "https://example.org/mapserv?map=/city.map&LAYERS=roads"]
])("createRequestUrl adds the parameters to %s", (url, start) => {
    expect(createUrl(url).startsWith(`${start}&FORMAT=image/png&`)).toBe(true);
});

test("createRequestUrl keeps the query of the service url", () => {
    const params = new URL(createUrl("https://example.org/mapserv?map=/city.map")).searchParams;
    expect(params.get("map")).toBe("/city.map");
    expect(params.get("LAYERS")).toBe("roads");
    expect(params.get("REQUEST")).toBe("GetMap");
});
