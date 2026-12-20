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

describe("QueueArray.get", () => {
    test("counts from the front whatever the items were added with", () => {
        const q = new QueueArray(4);
        ["c", "d", "e"].forEach((el) => q.push(el));
        ["b", "a", "0"].forEach((el) => q.unshift(el));
        q.shift();

        expect([0, 1, 2, 3, 4].map((i) => q.get(i))).toEqual(["a", "b", "c", "d", "e"]);
    });

    test("counts from the new front after a reset", () => {
        const q = new QueueArray(16);
        q.unshift("a");
        q.reset();
        q.push("b");

        expect(q.get(0)).toBe("b");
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

describe("QueueArray without negative indexes", () => {
    const negativeKeys = (q) => Object.keys(q._array).filter((k) => k < 0);

    test("more items than the half of the size can be unshifted", () => {
        for (const size of [0, 1, 2, 5, 16]) {
            const q = new QueueArray(size);
            for (let i = 0; i < 100; i++) q.unshift(i);
            expect(q.length).toBe(100);
            expect(negativeKeys(q)).toEqual([]);
            for (let i = 0; i < 100; i++) expect(q.pop()).toBe(i);
            expect(q.length).toBe(0);
        }
    });

    test("the order is kept and the array does not grow when a few items are always waiting", () => {
        const q = new QueueArray(16);
        for (let i = 0; i < 3; i++) q.unshift(i);
        for (let i = 3; i < 1000; i++) {
            q.unshift(i);
            expect(q.pop()).toBe(i - 3);
        }
        expect(toArray(q)).toEqual([999, 998, 997]);
        expect(negativeKeys(q)).toEqual([]);
        expect(q._array.length).toBeLessThan(32);
    });
});

describe("QueueArray with a million items", () => {
    const N = 1000000;

    // Counts the wrong items, an expect for every item is too slow
    const fillAndTake = (add, take, expected) => {
        const q = new QueueArray();
        for (let i = 0; i < N; i++) q[add](i);
        expect(q.length).toBe(N);
        let wrong = 0;
        for (let i = 0; i < N; i++) {
            if (q[take]() !== expected(i)) wrong++;
        }
        expect(wrong).toBe(0);
        expect(q.length).toBe(0);
        expect(q[take]()).toBeUndefined();
    };

    test("every item comes back in the right order", () => {
        const same = (i) => i,
            reverse = (i) => N - 1 - i;
        fillAndTake("push", "shift", same);
        fillAndTake("unshift", "pop", same);
        fillAndTake("push", "pop", reverse);
        fillAndTake("unshift", "shift", reverse);
    });

    test("random operations give the same items as a simple model", () => {
        const q = new QueueArray(),
            OPS = 3 * N,
            // The items are in [first, last), there is place for all the operations on both sides
            model = new Int32Array(2 * OPS);
        let first = OPS,
            last = OPS,
            seed = 1,
            wrong = 0;

        const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

        for (let i = 0; i < OPS; i++) {
            // Adds more often in the first half and takes more often in the second one
            const add = random() < (i < OPS / 2 ? 0.8 : 0.3),
                back = random() < 0.5;
            if (add) {
                if (back) {
                    q.push(i);
                    model[last++] = i;
                } else {
                    q.unshift(i);
                    model[--first] = i;
                }
            } else {
                const expected = first === last ? undefined : back ? model[--last] : model[first++];
                if ((back ? q.pop() : q.shift()) !== expected) wrong++;
            }
            if (q.length !== last - first) wrong++;
        }

        let i = first;
        q.forEach((item) => {
            if (item !== model[i++]) wrong++;
        });
        expect(i).toBe(last);
        expect(wrong).toBe(0);
    });
});
