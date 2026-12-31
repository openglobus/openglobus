import { Entity } from "../../src/entity/Entity";
import { EntityCollection } from "../../src/entity/EntityCollection";
import { Object3d } from "../../src/Object3d";
import { Quat } from "../../src/math/Quat";
import { Vec3 } from "../../src/math/Vec3";

const EPS = 1e-3;

/** Box 2 x 4 x 6 m, its center is at 10, 0, 0 */
const createMesh = () => Object3d.createCube(2, 4, 6).translate(new Vec3(10, 0, 0));

let tagIndex = 0;

const createPart = (options = {}) =>
    new Entity({
        relativePosition: true,
        geoObject: { tag: `part${tagIndex++}`, object3d: createMesh() },
        ...options
    });

/** Drawn vertices of the entity and its parts, the same as in geo_object.vert.glsl */
function getDrawnVertices(entity, res = []) {
    const geoObject = entity.geoObject;

    if (geoObject) {
        const { vertices } = geoObject;
        for (let i = 0; i < vertices.length; i += 3) {
            const v = new Vec3(vertices[i], vertices[i + 1], vertices[i + 2])
                .mulA(geoObject.getScale())
                .addA(geoObject.getTranslate());
            res.push(geoObject._qRot.mulVec3(v).addA(geoObject.getLocalPosition()).addA(geoObject.getPosition()));
        }
    }

    entity.childEntities.forEach((child) => child.relativePosition && getDrawnVertices(child, res));

    return res;
}

/** Bounds of points along the axes of the entity */
function getBounds(points, entity) {
    const toEntity = entity.getAbsoluteRotation().conjugate(),
        local = points.map((p) => toEntity.mulVec3(p.sub(entity.getAbsoluteCartesian()))),
        side = (fn, axis) => fn(...local.map((p) => p[axis]));

    return ["x", "y", "z"].map((a) => side(Math.min, a)).concat(["x", "y", "z"].map((a) => side(Math.max, a)));
}

function expectBounds(actual, expected) {
    actual.forEach((value, i) => expect(Math.abs(value - expected[i])).toBeLessThan(EPS));
}

/** Volumes that fit the drawn vertices exactly */
function expectTight(entity) {
    const vertices = getDrawnVertices(entity),
        bounds = getBounds(vertices, entity),
        size = new Vec3(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2]);

    expectBounds(getBounds(entity.bbox.vertices, entity), bounds);
    expect(Math.abs(entity.bsphere.radius - size.length() * 0.5)).toBeLessThan(EPS);
    expectInside(entity);
}

/** Volumes that hold all the drawn vertices */
function expectInside(entity) {
    const vertices = getDrawnVertices(entity),
        bounds = getBounds(vertices, entity),
        box = getBounds(entity.bbox.vertices, entity),
        { center, radius } = entity.bsphere;

    for (let i = 0; i < 3; i++) {
        expect(box[i]).toBeLessThan(bounds[i] + EPS);
        expect(box[i + 3]).toBeGreaterThan(bounds[i + 3] - EPS);
    }

    expect(Math.max(...vertices.map((v) => v.distance(center)))).toBeLessThan(radius + EPS);
}

describe("Entity volumes", () => {
    test("are ready after the construction", () => {
        const entity = new Entity({
            cartesian: new Vec3(100, 200, 300),
            scale: 2,
            geoObject: { tag: "a", object3d: createMesh() }
        });

        expect(entity.bsphere.radius).toBeCloseTo(Math.hypot(2, 4, 6), 5);
        new EntityCollection().add(entity);
        expectTight(entity);
        expect(entity.bsphere.center.equal(new Vec3(120, 200, 300))).toBe(true);
    });

    test("a call returns the ready objects, a change is written into them", () => {
        const entity = createPart({ relativePosition: false }),
            { bsphere, bbox } = entity;

        entity.setCartesian(1000, 0, 0);
        entity.setPitchYawRoll(0.3, 0.7, -0.2);
        entity.setScale(3);

        expect(entity.bsphere).toBe(bsphere);
        expect(entity.bbox).toBe(bbox);
        expectTight(entity);
    });

    test("hold all parts of a nested object, also before it is added to a collection", () => {
        const root = createPart({ relativePosition: false, scale: 2 }),
            group = new Entity({ relativePosition: true, cartesian: new Vec3(0, 50, 0), scale: 3 }),
            part = createPart({ cartesian: new Vec3(0, 0, 20) });

        // An empty group is added first
        root.appendChild(group);
        group.appendChild(part);
        const { radius } = root.bsphere;

        new EntityCollection().add(root);
        expect(root.bsphere.radius).toBeCloseTo(radius, 5);
        expectTight(root);
        expectTight(group);
    });

    test("moving and turning the whole object does not find them again", () => {
        const root = createPart({ relativePosition: false }),
            part = createPart({ cartesian: new Vec3(0, 50, 0) });
        root.appendChild(part);
        new EntityCollection().add(root);

        const spy = vi.spyOn(Entity.prototype, "_updateLocalBounds");

        root.setCartesian(1000, 2000, 3000);
        root.setPitchYawRoll(0.3, 0.7, -0.2);
        root.setDirectQuaternionRotation(Quat.xRotation(1));

        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
        expectTight(root);
        expectTight(part);
    });

    test("with an uneven scale only a turn finds them again", () => {
        const root = createPart({ relativePosition: false, scale: new Vec3(1, 2, 1) });
        root.appendChild(createPart({ cartesian: new Vec3(0, 50, 0) }));
        new EntityCollection().add(root);

        const spy = vi.spyOn(Entity.prototype, "_updateLocalBounds");

        root.setCartesian(1000, 2000, 3000);
        root.setCartesian(1000, 2000, 3000);
        expect(spy).not.toHaveBeenCalled();

        root.setYaw(0.5);
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
        expectInside(root);
    });

    test("follow a part that takes the rotation of its parent", () => {
        const root = createPart({ relativePosition: false });
        root.appendChild(createPart({ cartesian: new Vec3(0, 50, 0), forceGlobalRotation: true }));
        new EntityCollection().add(root);

        root.setYaw(0.5);
        expectInside(root);
    });

    test("follow a part that is moved, turned, scaled or shifted", () => {
        const root = new Entity(),
            group = new Entity({ relativePosition: true, yaw: Math.PI / 2 }),
            parts = [0, 50, 100].map((x) => createPart({ cartesian: new Vec3(x, 0, 0) }));
        root.appendChild(group);
        group.appendChildren(parts);
        new EntityCollection().add(root);
        expectTight(root);

        // out of the box, back inside of it, a part that holds no side
        parts[2].setCartesian(500, 0, 0);
        expectTight(root);
        parts[2].setCartesian(20, 0, 0);
        expectTight(root);
        parts[0].setCartesian(30, 0, 0);
        expectTight(root);

        parts[1].setPitch(Math.PI / 2);
        expectTight(root);
        parts[1].setAbsoluteYaw(Math.PI);
        expectTight(root);
        parts[1].setScale(7);
        expectTight(root);
        parts[1].setScale(0.5);
        expectTight(root);
        parts[0].geoObject.setTranslate3v(new Vec3(0, 0, -70));
        expectTight(root);
        group.setScale(2);
        expectTight(root);
    });

    test("follow added, removed and replaced parts", () => {
        const root = createPart({ relativePosition: false }),
            part = createPart({ cartesian: new Vec3(0, 50, 0) }),
            far = createPart({ cartesian: new Vec3(0, 0, 500) });
        root.appendChild(part);
        new EntityCollection().add(root);

        part.appendChild(far);
        expectTight(root);
        expectTight(part);

        far.remove();
        expectTight(root);
        expectTight(part);

        part.geoObject.setObject(Object3d.createCube(100, 1, 1));
        expectTight(root);

        part.remove();
        expectTight(root);
    });

    test("a child with its own position is not a part of the parent", () => {
        const root = createPart({ relativePosition: false }),
            child = createPart({ relativePosition: false, cartesian: new Vec3(5000, 0, 0) });
        root.appendChild(child);
        new EntityCollection().add(root);
        expectTight(root);
        expectTight(child);

        child.relativePosition = true;
        expectTight(root);
        expect(root.bsphere.radius).toBeGreaterThan(2000);

        child.relativePosition = false;
        expectTight(root);
        expect(root.bsphere.radius).toBeLessThan(10);
    });

    test("an uneven or negative scale anywhere in the tree", () => {
        const root = new Entity(),
            group = new Entity({ relativePosition: true, scale: new Vec3(1, 5, 1) }),
            part = createPart({ cartesian: new Vec3(0, 50, 0), scale: new Vec3(-1, 2, 1) });
        root.appendChild(group);
        group.appendChild(part);
        new EntityCollection().add(root);
        expectTight(root);

        // Offsets are scaled along the scene axes, so a turn changes the shape of the object
        root.setPitch(Math.PI / 2);
        expectTight(root);
        root.setPitch(0.5);
        expectInside(root);
        expectInside(group);
    });

    test("an entity without geo objects is a point", () => {
        const entity = new Entity({ cartesian: new Vec3(1, 2, 3), billboard: {} });
        new EntityCollection().add(entity);

        expect(entity.bsphere.radius).toBe(0);
        expect(entity.bsphere.center.equal(new Vec3(1, 2, 3))).toBe(true);

        // It does not stretch the box of the parent
        const root = createPart({ relativePosition: false });
        root.appendChild(new Entity({ relativePosition: true, cartesian: new Vec3(0, 900, 0), label: {} }));
        expectTight(root);
    });

    test("a loaded mesh gives volumes to all entities of its tag", () => {
        const collection = new EntityCollection(),
            create = () => new Entity({ geoObject: { tag: "obj" } }),
            entity = create(),
            later = create();

        collection.add(entity);
        expect(entity.bsphere.radius).toBe(0);

        collection.geoObjectHandler._updateInstanceData(createMesh(), "obj");
        expectTight(entity);

        collection.add(later);
        expectTight(later);
    });

    test("after any changes they are the same as in a new object", () => {
        let seed = 1;
        const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1,
            pick = (arr) => arr[Math.floor((random() * 0.5 + 0.5) * arr.length)],
            randomVec = (size) => new Vec3(random() * size, random() * size, random() * size);

        const copy = (entity) => {
            const res = new Entity({
                relativePosition: entity.relativePosition,
                forceGlobalRotation: entity.forceGlobalRotation,
                cartesian: entity.getCartesian(),
                scale: entity.getScale(),
                pitch: entity.getPitch(),
                yaw: entity.getYaw(),
                roll: entity.getRoll(),
                geoObject: entity.geoObject && { tag: entity.geoObject.tag, object3d: entity.geoObject.object3d }
            });
            entity.childEntities.forEach((child) => res.appendChild(copy(child)));
            return res;
        };

        const collection = new EntityCollection(),
            root = new Entity(),
            entities = [root];
        collection.add(root);

        for (let i = 0; i < 400; i++) {
            const entity = pick(entities);

            switch (pick(["add", "add", "remove", "move", "move", "turn", "turn", "scale", "flag"])) {
                case "add": {
                    const child = random() > -0.5 ? createPart() : new Entity({ relativePosition: true });
                    child.forceGlobalRotation = random() > 0.5;
                    child.setCartesian3v(randomVec(100));
                    entity.appendChild(child);
                    entities.push(child);
                    break;
                }
                case "remove":
                    if (entity !== root) {
                        entity.remove();
                        entities.splice(0, entities.length, root);
                        const collect = (e) => e.childEntities.forEach((c) => (entities.push(c), collect(c)));
                        collect(root);
                    }
                    break;
                case "move":
                    entity.setCartesian3v(randomVec(100));
                    break;
                case "turn":
                    entity.setPitchYawRoll(random() * 3, random() * 3, random() * 3);
                    break;
                case "scale":
                    entity.setScale3v(random() > 0.5 ? randomVec(1.5) : new Vec3(1, 1, 1).scale(1 + random() * 0.5));
                    break;
                case "flag":
                    if (entity !== root && random() > 0.5) {
                        entity.relativePosition = !entity.relativePosition;
                    }
                    break;
            }

            const fresh = copy(root);
            new EntityCollection().add(fresh);

            if (root._localBounds[0] === Infinity) {
                expect(fresh._localBounds[0]).toBe(Infinity);
                continue;
            }

            const size = root.bsphere.radius + 1;
            root._localBounds.forEach((side, j) => expect(Math.abs(side - fresh._localBounds[j]) / size).toBeLessThan(1e-5));
            expectInside(root);
        }

        expect(entities.length).toBeGreaterThan(10);
    });
});
