import { FreeNavigation } from "../../src/control/FreeNavigation";

const wheel = (navigation, wheelDelta, count) => {
    for (let i = 0; i < count; i++) {
        navigation._onMouseWheel({ wheelDelta });
    }
};

test("the mouse wheel does not make the speed negative", () => {
    for (const speedFactor of [0.45, 0]) {
        const navigation = new FreeNavigation({ speedFactor });
        wheel(navigation, -120, 5);
        expect(navigation.speed).toBe(0);

        wheel(navigation, 120, 5);
        expect(navigation.speed).toBeGreaterThan(0);

        wheel(navigation, -120, 20);
        expect(navigation.speed).toBe(0);

        // The wheel up works at once after the stop
        wheel(navigation, 120, 1);
        expect(navigation.speed).toBeGreaterThan(0);
    }
});

test("a negative speed is available with a negative minSpeed", () => {
    const navigation = new FreeNavigation({ minSpeed: -10 });
    wheel(navigation, -120, 50);
    expect(navigation.speed).toBe(-10);
});
