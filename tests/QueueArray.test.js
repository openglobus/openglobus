import { QueueArray } from "../src/QueueArray";

function toArray(q) {
    const out = [];
    q.forEach((el) => out.push(el));
    return out;
}

describe("QueueArray as a queue", () => {
    test("shift returns items in the order they were pushed", () => {
        const q = new QueueArray(16);
        q.push("a");
        q.push("b");
        q.push("c");
        expect(q.length).toBe(3);
        expect(q.shift()).toBe("a");
        expect(q.shift()).toBe("b");
        expect(q.shift()).toBe("c");
        expect(q.length).toBe(0);
        expect(q.shift()).toBeUndefined();
    });

    test("unshift puts items in front", () => {
        const q = new QueueArray(16);
        q.push("b");
        q.unshift("a");
        expect(toArray(q)).toEqual(["a", "b"]);
        expect(q.shift()).toBe("a");
        expect(q.shift()).toBe("b");
    });
});

describe("QueueArray as a stack", () => {
    test("pop returns items in reverse push order", () => {
        const q = new QueueArray(16);
        q.push("a");
        q.push("b");
        q.push("c");
        expect(q.pop()).toBe("c");
        expect(q.pop()).toBe("b");
        expect(q.pop()).toBe("a");
        expect(q.length).toBe(0);
        expect(q.pop()).toBeUndefined();
    });

    test("pop takes unshifted items after the pushed ones", () => {
        const q = new QueueArray(16);
        q.unshift("a");
        q.unshift("b");
        expect(q.pop()).toBe("a");
        expect(q.pop()).toBe("b");
        expect(q.pop()).toBeUndefined();
    });
});

describe("QueueArray as a queue and a stack at once", () => {
    test("mixed operations keep the order", () => {
        const q = new QueueArray(16);
        q.push("c");
        q.unshift("b");
        q.push("d");
        q.unshift("a");
        expect(toArray(q)).toEqual(["a", "b", "c", "d"]);
        expect(q.shift()).toBe("a");
        expect(q.pop()).toBe("d");
        expect(toArray(q)).toEqual(["b", "c"]);
        expect(q.length).toBe(2);
        expect(q.pop()).toBe("c");
        expect(q.shift()).toBe("b");
        expect(q.length).toBe(0);
    });

    test("an emptied queue can be reused", () => {
        const q = new QueueArray(8);
        for (let round = 0; round < 3; round++) {
            q.push(1);
            q.push(2);
            expect(q.shift()).toBe(1);
            expect(q.pop()).toBe(2);
            expect(q.length).toBe(0);
        }
        q.push("x");
        expect(toArray(q)).toEqual(["x"]);
    });

    test("reset and clear empty the queue", () => {
        const q = new QueueArray(8);
        q.push("a");
        q.unshift("b");
        q.reset();
        expect(q.length).toBe(0);
        expect(toArray(q)).toEqual([]);
        q.push("c");
        q.clear();
        expect(q.length).toBe(0);
        expect(q.pop()).toBeUndefined();
    });
});

describe("QueueArray with zero, falsy values and overflow", () => {
    test("a queue of size zero still takes items", () => {
        const q = new QueueArray(0);
        q.push("a");
        q.push("b");
        expect(q.shift()).toBe("a");
        expect(q.pop()).toBe("b");
        expect(q.length).toBe(0);
    });

    test("more items than the size can be pushed and unshifted", () => {
        const q = new QueueArray(4);
        for (let i = 0; i < 10; i++) q.push(i + 100);
        for (let i = 0; i < 10; i++) q.unshift(i + 200);
        expect(q.length).toBe(20);
        for (let i = 9; i >= 0; i--) expect(q.shift()).toBe(i + 200);
        for (let i = 9; i >= 0; i--) expect(q.pop()).toBe(i + 100);
        expect(q.length).toBe(0);
    });

    test("shift keeps the rest of the queue when the next item is falsy", () => {
        const q = new QueueArray(16);
        q.push(1);
        q.push(0);
        q.push(2);
        expect(q.shift()).toBe(1);
        expect(q.length).toBe(2);
        expect(toArray(q)).toEqual([0, 2]);
        expect(q.shift()).toBe(0);
        expect(q.shift()).toBe(2);
    });

    test("pop keeps the rest of the stack when the next item is falsy", () => {
        const q = new QueueArray(16);
        q.push(false);
        q.push(true);
        expect(q.pop()).toBe(true);
        expect(q.length).toBe(1);
        expect(toArray(q)).toEqual([false]);
        expect(q.pop()).toBe(false);
        expect(q.pop()).toBeUndefined();
    });
});
