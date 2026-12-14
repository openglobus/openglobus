import { Loader } from "../../src/utils/Loader";
import { createEvents } from "../../src/Events";

let fetchMock;

const ok = (text = "data") => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(text) });

const notFound = () => Promise.resolve({ ok: false, status: 404 });

const networkError = () => Promise.reject(new TypeError("Failed to fetch"));

const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

let senderId = 0;

const createSender = () => {
    const sender = {
        __id: senderId++,
        isIdle: true,
        events: createEvents(["loadend"]),
        isEqual: (s) => s.__id === sender.__id
    };
    return sender;
};

const createMonitor = (lost = false) => ({
    isOnline: true,
    events: createEvents(["connectionlost", "connectionrestored"]),
    reportNetworkError: vi.fn(() => Promise.resolve(lost))
});

// runs the animation frames by hand
const stubFrames = () => {
    let id = 0;
    const frames = new Map();
    vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((cb) => {
            frames.set(++id, cb);
            return id;
        })
    );
    vi.stubGlobal(
        "cancelAnimationFrame",
        vi.fn((i) => frames.delete(i))
    );
    return {
        get count() {
            return frames.size;
        },
        run() {
            const list = Array.from(frames.values());
            frames.clear();
            list.forEach((cb) => cb());
        }
    };
};

const createLoader = (monitor, maxRequests = 24, timeout = 30000) => {
    const loader = new Loader(maxRequests, timeout);
    loader._networkMonitor = monitor;
    return loader;
};

const load = (loader, params = {}) => {
    const callback = vi.fn();
    loader.load({ sender: params.sender, src: params.src || "tile", type: "text", filter: params.filter }, callback);
    return callback;
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test("Loader returns ready data without calling the network monitor", async () => {
    const monitor = createMonitor();
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(() => ok("hello"));

    const callback = load(loader);
    await flush();

    expect(callback).toHaveBeenCalledWith({ status: "ready", data: "hello" });
    expect(monitor.reportNetworkError).not.toHaveBeenCalled();
});

test("Loader treats an HTTP error as a server answer, not a network error", async () => {
    const monitor = createMonitor();
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(notFound);

    const callback = load(loader);
    await flush();

    expect(callback.mock.calls[0][0].status).toBe("error");
    expect(monitor.reportNetworkError).not.toHaveBeenCalled();
});

test("Loader treats broken data as a server answer, not a network error", async () => {
    const monitor = createMonitor();
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(() =>
        Promise.resolve({ ok: true, text: () => Promise.reject(new SyntaxError("Unexpected token")) })
    );

    const callback = load(loader);
    await flush();

    expect(callback.mock.calls[0][0].status).toBe("error");
    expect(monitor.reportNetworkError).not.toHaveBeenCalled();
});

test("Loader gives the offline status to a network error when the connection is lost", async () => {
    const monitor = createMonitor(true);
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(networkError);

    const callback = load(loader);
    await flush();

    expect(monitor.reportNetworkError).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0].status).toBe("offline");
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("Loader treats a body reading failure as a network error", async () => {
    const monitor = createMonitor(true);
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(() =>
        Promise.resolve({ ok: true, text: () => Promise.reject(new TypeError("network error")) })
    );

    const callback = load(loader);
    await flush();

    expect(callback.mock.calls[0][0].status).toBe("offline");
});

test("Loader retries once when a network error is not a connection loss", async () => {
    const monitor = createMonitor(false);
    const loader = createLoader(monitor);
    fetchMock.mockImplementationOnce(networkError).mockImplementationOnce(() => ok("second"));

    const callback = load(loader);
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({ status: "ready", data: "second" });
});

test("Loader gives the error status when the retry fails too", async () => {
    const monitor = createMonitor(false);
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(networkError);

    const callback = load(loader);
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0].status).toBe("error");
});

test("Loader treats a timed out request as a network error", async () => {
    vi.useFakeTimers();
    const monitor = createMonitor(true);
    const loader = createLoader(monitor, 24, 500);
    fetchMock.mockImplementation(
        (src, options) =>
            new Promise((resolve, reject) => {
                options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
            })
    );

    const callback = load(loader);
    await vi.advanceTimersByTimeAsync(499);
    expect(callback).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(callback.mock.calls[0][0].status).toBe("offline");
});

test.each([0, Infinity])("Loader with the timeout %s never aborts a request", async (timeout) => {
    vi.useFakeTimers();
    const monitor = createMonitor(true);
    const loader = createLoader(monitor, 24, timeout);
    const response = deferred();
    fetchMock.mockImplementation(() => response.promise);

    const callback = load(loader);
    await vi.advanceTimersByTimeAsync(3000000000);

    expect(fetchMock.mock.calls[0][1]?.signal).toBe(undefined);
    expect(callback).not.toHaveBeenCalled();

    response.resolve({ ok: true, status: 200, text: () => Promise.resolve("data") });
    await vi.advanceTimersByTimeAsync(0);
    expect(callback.mock.calls[0][0].status).toBe("ready");
});

test("Loader frees the request slot while a network error is checked", async () => {
    const monitor = createMonitor();
    const check = deferred();
    monitor.reportNetworkError = vi.fn(() => check.promise);
    const loader = createLoader(monitor, 1);
    fetchMock.mockImplementationOnce(networkError).mockImplementationOnce(() => ok("b"));

    const a = load(loader, { src: "a" });
    const b = load(loader, { src: "b" });
    await flush();

    expect(b).toHaveBeenCalledWith({ status: "ready", data: "b" });
    expect(a).not.toHaveBeenCalled();

    check.resolve(true);
    await flush();
    expect(a.mock.calls[0][0].status).toBe("offline");
});

test("Loader.abort cancels requests held for the network check", async () => {
    const monitor = createMonitor();
    const check = deferred();
    monitor.reportNetworkError = vi.fn(() => check.promise);
    const loader = createLoader(monitor);
    const sender = createSender();
    fetchMock.mockImplementation(networkError);

    const callback = load(loader, { sender });
    await flush();

    loader.abort(sender);
    expect(callback).toHaveBeenCalledWith({ status: "abort" });

    check.resolve(true);
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
});

test("Loader.abortAll cancels requests held for the network check", async () => {
    const monitor = createMonitor();
    const check = deferred();
    monitor.reportNetworkError = vi.fn(() => check.promise);
    const loader = createLoader(monitor);
    fetchMock.mockImplementation(networkError);

    const callback = load(loader);
    await flush();

    loader.abortAll();
    expect(callback).toHaveBeenCalledWith({ status: "abort" });

    check.resolve(false);
    await flush();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("Loader.fetch gives the offline status when the connection is lost and retries once otherwise", async () => {
    const lostMonitor = createMonitor(true);
    const lostLoader = createLoader(lostMonitor);
    fetchMock.mockImplementation(networkError);

    expect((await lostLoader.fetch({ src: "a", type: "text" })).status).toBe("offline");

    fetchMock.mockReset();
    const monitor = createMonitor(false);
    const loader = createLoader(monitor);
    fetchMock.mockImplementationOnce(networkError).mockImplementationOnce(() => ok("b"));

    expect(await loader.fetch({ src: "b", type: "text" })).toEqual({ status: "ready", data: "b" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("Loader counts the finished requests of a sender with no loadend listeners", async () => {
    stubFrames();
    const loader = createLoader(createMonitor());
    const sender = createSender();
    fetchMock.mockImplementation(() => ok());

    load(loader, { sender });
    expect(loader.getRequestCounter(sender)).toBe(1);
    await flush();
    expect(loader.getRequestCounter(sender)).toBe(0);
});

test("Loader dispatches loadend once, after the requests waiting for the network check", async () => {
    const monitor = createMonitor(true);
    const verdict = deferred();
    monitor.reportNetworkError = vi.fn(() => verdict.promise);
    const loader = createLoader(monitor);
    const loadend = vi.fn();
    loader.events.on("loadend", loadend);
    fetchMock.mockImplementation(networkError);

    const callback = load(loader);
    await flush();
    expect(loader.isFree).toBe(true);
    expect(loadend).not.toHaveBeenCalled();

    verdict.resolve(true);
    await flush();
    expect(callback.mock.calls[0][0].status).toBe("offline");
    expect(loadend).toHaveBeenCalledTimes(1);
});

test("Loader.abortAll resets the request counter of the requests waiting for the network check", async () => {
    const monitor = createMonitor();
    monitor.reportNetworkError = vi.fn(() => new Promise(() => {}));
    const loader = createLoader(monitor);
    const sender = createSender();
    fetchMock.mockImplementation(networkError);

    load(loader, { sender });
    await flush();
    expect(loader.getRequestCounter(sender)).toBe(1);

    loader.abortAll();
    expect(loader.getRequestCounter(sender)).toBe(0);
});

test("Loader dispatches the sender loadend when the planet terrain is completed", async () => {
    const frames = stubFrames();
    const loader = createLoader(createMonitor());
    const sender = createSender();
    const quadTreeStrategy = { _terrainCompletedActivated: false };
    sender._planet = { quadTreeStrategy };
    const loadend = vi.fn();
    sender.events.on("loadend", loadend);
    fetchMock.mockImplementation(() => ok());

    load(loader, { sender });
    await flush();
    frames.run();
    frames.run();
    expect(loadend).not.toHaveBeenCalled();

    quadTreeStrategy._terrainCompletedActivated = true;
    frames.run();
    expect(loadend).toHaveBeenCalledTimes(1);
    expect(frames.count).toBe(0);
});

test("Loader does not time out a request with its own signal, and its abort is an abort", async () => {
    vi.useFakeTimers();
    const monitor = createMonitor();
    const loader = createLoader(monitor, 24, 500);
    fetchMock.mockImplementation(
        (src, options) =>
            new Promise((resolve, reject) => {
                options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
            })
    );

    const user = new AbortController();
    const pending = loader.fetch({ src: "tile", type: "text", options: { signal: user.signal } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock.mock.calls[0][1].signal).toBe(user.signal);

    user.abort();
    expect((await pending).status).toBe("abort");
    expect(monitor.reportNetworkError).not.toHaveBeenCalled();
});

test("Loader keeps loading the queue after aborted requests", async () => {
    const monitor = createMonitor();
    const loader = createLoader(monitor, 1);
    const first = deferred();
    fetchMock.mockImplementationOnce(() => first.promise).mockImplementation(() => ok());

    const s1 = createSender();
    const s2 = createSender();

    load(loader, { sender: s1, src: "a" });
    load(loader, { sender: s2, src: "b" });
    const c = load(loader, { sender: s1, src: "c" });
    load(loader, { sender: s2, src: "d" });

    loader.abort(s2);
    first.resolve({ ok: true, text: () => Promise.resolve("a") });
    await flush();

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(["a", "c"]);
    expect(c).toHaveBeenCalledWith({ status: "ready", data: "data" });
});

test("Loader keeps loading the queue when a callback throws", async () => {
    const loader = createLoader(createMonitor(), 1);
    fetchMock.mockImplementation(() => ok());
    const unhandled = [];
    const onUnhandled = (e) => {
        unhandled.push(e);
        e.preventDefault?.();
    };
    process.on("unhandledRejection", onUnhandled);

    loader.load({ src: "a", type: "text" }, () => {
        throw new Error("callback");
    });
    const second = load(loader);
    await flush();
    await flush();
    process.off("unhandledRejection", onUnhandled);

    expect(second.mock.calls[0][0].status).toBe("ready");
    expect(loader.loading).toBe(0);
    expect(unhandled.length).toBe(1);
});

test("a request aborted while loading does not count for the new requests of the sender", async () => {
    const frames = stubFrames();
    const loader = createLoader(createMonitor());
    const sender = createSender();
    const loadend = vi.fn();
    sender.events.on("loadend", loadend);
    const a = deferred(),
        b = deferred();
    fetchMock.mockImplementationOnce(() => a.promise).mockImplementationOnce(() => b.promise);

    const first = load(loader, { sender });
    loader.abort(sender);
    load(loader, { sender });
    expect(loader.getRequestCounter(sender)).toBe(1);

    a.resolve({ ok: true, status: 200, text: () => Promise.resolve("a") });
    await flush();
    frames.run();

    expect(first.mock.calls[0][0].status).toBe("ready");
    expect(loader.getRequestCounter(sender)).toBe(1);
    expect(loadend).not.toHaveBeenCalled();

    b.resolve({ ok: true, status: 200, text: () => Promise.resolve("b") });
    await flush();
    frames.run();
    expect(loader.getRequestCounter(sender)).toBe(0);
    expect(loadend).toHaveBeenCalledTimes(1);
});

test("a request aborted while loading is not checked or retried after a network error", async () => {
    const monitor = createMonitor();
    const loader = createLoader(monitor);
    const sender = createSender();
    const a = deferred();
    fetchMock.mockImplementationOnce(() => a.promise);

    const callback = load(loader, { sender });
    loader.abort(sender);
    a.reject(new TypeError("Failed to fetch"));
    await flush();

    expect(callback.mock.calls.map((c) => c[0].status)).toEqual(["abort"]);
    expect(monitor.reportNetworkError).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a load started by an abortAll callback is kept", () => {
    const loader = createLoader(createMonitor(), 1);
    const sender = createSender();
    const busy = deferred();
    fetchMock.mockImplementation(() => busy.promise);

    load(loader, { src: "busy" });
    let restarted = false;
    loader.load({ sender, src: "queued", type: "text" }, (response) => {
        if (response.status === "abort" && !restarted) {
            restarted = true;
            load(loader, { sender, src: "again" });
        }
    });

    loader.abortAll();

    expect(loader.queue.length).toBe(1);
    expect(loader.queue[0].params.src).toBe("again");
    expect(loader.getRequestCounter(sender)).toBe(1);
});

test("Loader.abort calls the callback once when it calls abortAll", () => {
    const loader = createLoader(createMonitor(), 1);
    const sender = createSender();
    fetchMock.mockImplementation(() => new Promise(() => {}));

    load(loader, { src: "busy" });
    const callback = vi.fn(() => loader.abortAll());
    loader.load({ sender, src: "queued", type: "text" }, callback);
    const other = load(loader, { sender, src: "other" });

    loader.abort(sender);

    expect(callback).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
});

test("Loader answers an unknown data type with an error and frees the slot", async () => {
    const loader = createLoader(createMonitor(), 1);
    fetchMock.mockImplementation(() => ok());

    const callback = vi.fn();
    loader.load({ src: "a", type: "unknown" }, callback);
    await flush();

    expect(callback.mock.calls[0][0].status).toBe("error");
    expect(loader.loading).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
});

test("Loader dispatches loadend once when a callback starts a load that is filtered out", async () => {
    const loader = createLoader(createMonitor());
    const loadend = vi.fn();
    loader.events.on("loadend", loadend);
    fetchMock.mockImplementation(() => ok());

    loader.load({ src: "a", type: "text" }, () => {
        loader.load({ src: "b", type: "text", filter: () => false }, () => {});
    });
    await flush();

    expect(loadend).toHaveBeenCalledTimes(1);
});

test("Loader goes through many filtered out requests without growing the stack", () => {
    const loader = createLoader(createMonitor(), 1);
    fetchMock.mockImplementation(() => new Promise(() => {}));
    load(loader, { src: "busy" });

    const callback = vi.fn();
    for (let i = 0; i < 10000; i++) {
        loader.queue.push({ params: { src: "old", type: "text", filter: () => false }, callback });
    }
    loader._loading = 0;
    loader._exec();

    expect(callback).toHaveBeenCalledTimes(10000);
    expect(loader.queue.length).toBe(0);
});

test("Loader goes through the queue when the callback of a filtered out request throws, and throws after", () => {
    const loader = createLoader(createMonitor(), 1);
    fetchMock.mockImplementation(() => new Promise(() => {}));
    load(loader, { src: "busy" });

    const next = vi.fn();
    loader.queue.push({ params: { src: "next", type: "text", filter: () => false }, callback: next });
    loader.queue.push({
        params: { src: "throws", type: "text", filter: () => false },
        callback: () => {
            throw new Error("callback");
        }
    });
    loader._loading = 0;

    expect(() => loader._exec()).toThrow("callback");
    expect(next).toHaveBeenCalledTimes(1);
    expect(loader.queue.length).toBe(0);
});

test("the error of a request the server answered has its HTTP status, a failed request has none", async () => {
    const responses = {
        "./ok": () => ok(),
        "./missing": () => Promise.resolve({ ok: false, status: 404 }),
        "./busy": () => Promise.resolve({ ok: false, status: 503 }),
        "./offline": networkError
    };
    fetchMock.mockImplementation((src) => responses[src]());

    const loader = createLoader(createMonitor(false)),
        loaded = {};

    for (const src of Object.keys(responses)) {
        loader.load({ src, type: "text" }, (response) => (loaded[src] = response));
    }
    await flush();
    await flush();

    expect(loaded["./ok"].status).toBe("ready");
    expect(loaded["./missing"]).toMatchObject({ status: "error", statusCode: 404 });
    expect(loaded["./busy"]).toMatchObject({ status: "error", statusCode: 503 });
    expect(loaded["./offline"].status).toBe("error");
    expect(loaded["./offline"].statusCode).toBe(undefined);

    expect(await loader.fetch({ src: "./missing", type: "text" })).toMatchObject({ status: "error", statusCode: 404 });
    expect((await loader.fetch({ src: "./offline", type: "text" })).statusCode).toBe(undefined);
});
