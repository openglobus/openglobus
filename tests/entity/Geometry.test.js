import { Entity } from "../../src/entity/Entity";
import { Geometry } from "../../src/entity/geometry/Geometry";
import { GeometryHandler } from "../../src/entity/geometry/GeometryHandler";

const makeGeometry = (style) =>
    new Geometry({
        type: "POINT",
        coordinates: [0, 0],
        style
    });

test("Geometry color getters return the normalized colors stored in the style", () => {
    const geometry = makeGeometry({
        fillColor: [0.1, 0.2, 0.3, 0.4],
        lineColor: [0.5, 0.6, 0.7, 0.8],
        strokeColor: [0.9, 1.0, 0.0, 0.25]
    });

    expect(geometry.getFillColor4v().toArray()).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(geometry.getLineColor4v().toArray()).toEqual([0.5, 0.6, 0.7, 0.8]);
    expect(geometry.getStrokeColor4v().toArray()).toEqual([0.9, 1.0, 0.0, 0.25]);
});

test("Geometry color getters return the default style colors", () => {
    const geometry = makeGeometry();

    expect(geometry.getFillColor4v().toArray()).toEqual([0.19, 0.62, 0.85, 0.4]);
    expect(geometry.getLineColor4v().toArray()).toEqual([0.19, 0.62, 0.85, 1]);
    expect(geometry.getStrokeColor4v().toArray()).toEqual([1, 1, 1, 0.95]);
});

test("Geometry color getters return copies of the internal style colors", () => {
    const geometry = makeGeometry({
        fillColor: [0.1, 0.2, 0.3, 0.4],
        lineColor: [0.5, 0.6, 0.7, 0.8],
        strokeColor: [0.9, 1.0, 0.0, 0.25]
    });

    const fill = geometry.getFillColor4v();
    const line = geometry.getLineColor4v();
    const stroke = geometry.getStrokeColor4v();

    expect(fill).not.toBe(geometry._style.fillColor);
    expect(line).not.toBe(geometry._style.lineColor);
    expect(stroke).not.toBe(geometry._style.strokeColor);

    fill.x = 1;
    line.y = 1;
    stroke.w = 1;

    expect(geometry.getFillColor4v().toArray()).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(geometry.getLineColor4v().toArray()).toEqual([0.5, 0.6, 0.7, 0.8]);
    expect(geometry.getStrokeColor4v().toArray()).toEqual([0.9, 1.0, 0.0, 0.25]);
});

test("Geometry line width is 3 by default, 0 is kept: no line", () => {
    expect(makeGeometry()._style.lineWidth).toBe(3);
    expect(makeGeometry({ lineWidth: 0 })._style.lineWidth).toBe(0);
    expect(makeGeometry({ lineWidth: 2 })._style.lineWidth).toBe(2);
});

test("Geometry color getters reflect the setters", () => {
    const geometry = makeGeometry();

    geometry.setFillColor(0.1, 0.2, 0.3, 0.4);
    geometry.setLineColor(0.5, 0.6, 0.7, 0.8);
    geometry.setStrokeColor(0.9, 1.0, 0.0, 0.25);

    expect(geometry.getFillColor4v().toArray()).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(geometry.getLineColor4v().toArray()).toEqual([0.5, 0.6, 0.7, 0.8]);
    expect(geometry.getStrokeColor4v().toArray()).toEqual([0.9, 1.0, 0.0, 0.25]);
});

describe("Geometry.setGeometry", () => {
    const square = (x, size = 1) => [
        [x, 0],
        [x + size, 0],
        [x + size, size],
        [x, size]
    ];
    const line = (x, length) => [...Array(length).keys()].map((i) => [x + i, i]);

    const ARRAYS = ["_polyVerticesHighMerc", "_polyIndexes", "_lineVerticesHighMerc", "_lineIndexes", "_lineOrders"];

    const build = (...shapes) => {
        const handler = new GeometryHandler({});
        const [first, ...rest] = shapes;
        const { geometry } = new Entity({ geometry: structuredClone(first) });
        handler.add(geometry);
        for (const shape of rest) geometry.setGeometry(shape);
        return { geometry, arrays: ARRAYS.map((name) => handler[name]) };
    };

    test.each([
        ["a shorter line", "LINESTRING", line(10, 4), "LINESTRING", line(20, 2)],
        ["fewer lines", "MULTILINESTRING", [line(10, 4), line(20, 4)], "MULTILINESTRING", [line(30, 2)]],
        ["a polygon without the hole", "POLYGON", [square(0, 10), square(4)], "POLYGON", [square(0, 10)]],
        ["fewer polygons", "MULTIPOLYGON", [[square(0)], [square(5)]], "MULTIPOLYGON", [[square(8)]]],
        ["another type", "LINESTRING", line(10, 4), "POLYGON", [square(0)]]
    ])("draws %s without the old points", (_name, oldType, oldCoordinates, type, coordinates) => {
        const { geometry, arrays } = build({ type: oldType, coordinates: oldCoordinates }, { type, coordinates });

        expect(geometry._coordinates).toEqual(coordinates);
        expect(arrays).toEqual(build({ type, coordinates }).arrays);
    });

    test("accepts the array it was created with", () => {
        const coordinates = line(10, 4);
        const { geometry } = new Entity({ geometry: { type: "LINESTRING", coordinates } });
        new GeometryHandler({}).add(geometry);

        coordinates.length = 2;
        geometry.setGeometry({ type: "LINESTRING", coordinates });

        expect(geometry._coordinates).toEqual(line(10, 2));
    });
});
