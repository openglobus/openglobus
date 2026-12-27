import { Entity } from "../../src/entity/Entity";
import { GeometryHandler } from "../../src/entity/geometry/GeometryHandler";

const square = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
];

describe.each([
    ["LINESTRING", square],
    ["MULTILINESTRING", [square]],
    ["POLYGON", [square]],
    ["MULTIPOLYGON", [[square]]]
])("%s with empty coordinates", (type, coordinates) => {
    let handler, geometry;

    beforeEach(() => {
        handler = new GeometryHandler({});
        geometry = new Entity({ geometry: { type, coordinates: [] } }).geometry;
        handler.add(geometry);
    });

    test("is added with nothing to draw", () => {
        expect(geometry._handler).toBe(handler);
        expect(handler._polyIndexes).toEqual([]);
        expect(handler._lineIndexes).toEqual([]);
    });

    test("is drawn after setGeometry() gives it points", () => {
        geometry.setGeometry({ type, coordinates });
        expect(handler._lineIndexes.length).toBeGreaterThan(0);
    });

    test("replaces a drawn shape in setGeometry()", () => {
        geometry.setGeometry({ type, coordinates });
        geometry.setGeometry({ type, coordinates: [] });
        expect(handler._polyIndexes).toEqual([]);
        expect(handler._lineIndexes).toEqual([]);
    });

    test("is removed without touching the others", () => {
        const other = new Entity({ geometry: { type, coordinates } }).geometry;
        handler.add(other);
        const indexes = [...handler._lineIndexes];

        geometry.remove();
        expect(handler._geometries).toEqual([other]);
        expect(handler._lineIndexes).toEqual(indexes);
    });
});
