import { NetworkMonitor } from "../../src/utils/NetworkMonitor";

let monitor;
let fetchMock;

const flush = () => vi.advanceTimersByTimeAsync(0);

const answer = () => Promise.resolve({ type: "opaque" });

const fail = () => Promise.reject(new TypeError("Failed to fetch"));

const hang = (url, options) =>
    new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });

const track = (monitor) => {
    const calls = [];
    monitor.events.on("connectionlost", () => calls.push(["connectionlost"]));
    monitor.events.on("connectionrestored", (session) => calls.push(["connectionrestored", session]));
    return calls;
};

const verdict = (promise) => {
    const result = { value: undefined };
    promise.then((lost) => (result.value = lost));
    return result;
};

beforeEach(() => {
    vi.useFakeTimers();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});

afterEach(() => {
    monitor && monitor.destroy();
    monitor = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test("NetworkMonitor starts online in session 0", () => {
    monitor = new NetworkMonitor({ log: false });
    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(0);
    expect(monitor.heartbeatUrl).toBe("https://openglobus.org");

    const withLog = new NetworkMonitor();
    expect(withLog.log).toBe(true);
    withLog.destroy();
});

test("NetworkMonitor does not ping without network errors", async () => {
    monitor = new NetworkMonitor({ log: false });
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetchMock).not.toHaveBeenCalled();
});

test("NetworkMonitor pings at once after a network error, a successful ping means no connection loss", async () => {
    monitor = new NetworkMonitor({ log: false });
    const calls = track(monitor);
    fetchMock.mockImplementation(answer);

    const a = verdict(monitor.reportNetworkError());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://openglobus.org");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "HEAD", mode: "no-cors", cache: "no-store" });

    await flush();
    expect(a.value).toBe(false);
    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(0);
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(60000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("NetworkMonitor shares one check between simultaneous network errors", async () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(answer);

    const a = monitor.reportNetworkError();
    const b = monitor.reportNetworkError();

    expect(b).toBe(a);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await a).toBe(false);

    monitor.reportNetworkError();
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("NetworkMonitor: a failed ping means the connection is lost", async () => {
    monitor = new NetworkMonitor({ log: false });
    const calls = track(monitor);
    fetchMock.mockImplementation(fail);

    const a = verdict(monitor.reportNetworkError());
    await flush();

    expect(a.value).toBe(true);
    expect(monitor.isOnline).toBe(false);
    expect(calls).toEqual([["connectionlost"]]);

    const b = verdict(monitor.reportNetworkError());
    await flush();
    expect(b.value).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("NetworkMonitor: the connection is lost at once when the browser is offline", async () => {
    monitor = new NetworkMonitor({ log: false });
    const calls = track(monitor);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    const a = verdict(monitor.reportNetworkError());
    await flush();

    expect(a.value).toBe(true);
    expect(monitor.isOnline).toBe(false);
    expect(calls).toEqual([["connectionlost"]]);
    expect(fetchMock).not.toHaveBeenCalled();
});

test("NetworkMonitor: the browser offline event resolves the check in progress", async () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(hang);

    const a = verdict(monitor.reportNetworkError());
    window.dispatchEvent(new Event("offline"));
    await flush();

    expect(a.value).toBe(true);
    expect(monitor.isOnline).toBe(false);
});

test("NetworkMonitor: a ping started before the browser offline event does not restore the connection", async () => {
    monitor = new NetworkMonitor({ minDelay: 1000, log: false });
    const calls = track(monitor);
    let answerPing;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answerPing = resolve)));

    monitor.reportNetworkError();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("offline"));
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);

    answerPing({ type: "opaque" });
    await flush();

    expect(monitor.isOnline).toBe(false);
    expect(monitor.session).toBe(0);
    expect(calls).toEqual([["connectionlost"]]);

    fetchMock.mockImplementation(answer);
    await vi.advanceTimersByTimeAsync(1000);
    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(1);
});

test("NetworkMonitor pings with a doubling delay up to maxDelay and restores the connection with a new session", async () => {
    monitor = new NetworkMonitor({ minDelay: 1000, maxDelay: 4000, log: false });
    const calls = track(monitor);
    fetchMock.mockImplementation(fail);

    monitor.reportNetworkError();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(monitor.isOnline).toBe(false);

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    fetchMock.mockImplementation(answer);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(1);
    expect(calls).toEqual([["connectionlost"], ["connectionrestored", 1]]);

    await vi.advanceTimersByTimeAsync(60000);
    expect(fetchMock).toHaveBeenCalledTimes(5);
});

test("NetworkMonitor pings at once on the browser online event", async () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(answer);

    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await flush();
    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(1);
});

test("NetworkMonitor does not ping on the browser online event while online", () => {
    monitor = new NetworkMonitor({ log: false });
    window.dispatchEvent(new Event("online"));
    expect(fetchMock).not.toHaveBeenCalled();
});

test("NetworkMonitor runs one ping at a time", () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(hang);

    window.dispatchEvent(new Event("offline"));
    monitor.checkNow();
    monitor.checkNow();
    window.dispatchEvent(new Event("online"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("NetworkMonitor treats a hung ping as failed after the timeout", async () => {
    monitor = new NetworkMonitor({ minDelay: 1000, timeout: 500, log: false });
    fetchMock.mockImplementation(hang);

    const a = verdict(monitor.reportNetworkError());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(a.value).toBe(true);
    expect(monitor.isOnline).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("NetworkMonitor starts offline and pings when the browser is offline at creation", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockImplementation(answer);

    monitor = new NetworkMonitor({ minDelay: 1000, log: false });
    expect(monitor.isOnline).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(1);
});

test("NetworkMonitor aborts the ping, releases the check and stops listening after destroy", async () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(hang);

    const a = verdict(monitor.reportNetworkError());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    monitor.destroy();
    await flush();

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(a.value).toBe(false);

    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    const b = verdict(monitor.reportNetworkError());
    await vi.advanceTimersByTimeAsync(60000);

    expect(b.value).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("NetworkMonitor logs connection loss, heartbeat attempts and restore", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    monitor = new NetworkMonitor({ minDelay: 1000, maxDelay: 4000 });
    fetchMock.mockImplementation(fail);

    monitor.reportNetworkError();
    await flush();
    expect(warn).toHaveBeenLastCalledWith("NetworkMonitor: connection lost, next check in 1s");

    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toHaveBeenLastCalledWith("NetworkMonitor: heartbeat attempt 1 failed, next in 2s");

    fetchMock.mockImplementation(answer);
    await vi.advanceTimersByTimeAsync(2000);
    expect(warn).toHaveBeenLastCalledWith("NetworkMonitor: connection restored after 3s, session 1");
});

test("NetworkMonitor does not log with log: false", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(fail);

    monitor.reportNetworkError();
    await vi.advanceTimersByTimeAsync(10000);

    expect(warn).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
});

test("NetworkMonitor disabled treats network errors as no connection loss and does not ping", async () => {
    monitor = new NetworkMonitor({ enabled: false, log: false });
    const calls = track(monitor);

    const a = verdict(monitor.reportNetworkError());
    window.dispatchEvent(new Event("offline"));
    await vi.advanceTimersByTimeAsync(60000);

    expect(a.value).toBe(false);
    expect(monitor.isOnline).toBe(true);
    expect(calls).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
});

test("NetworkMonitor disabled at creation ignores the offline browser", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    monitor = new NetworkMonitor({ enabled: false, log: false });
    expect(monitor.isOnline).toBe(true);
});

test("NetworkMonitor disabled while checking releases the check with no connection loss", async () => {
    monitor = new NetworkMonitor({ log: false });
    fetchMock.mockImplementation(hang);

    const a = verdict(monitor.reportNetworkError());
    monitor.enabled = false;
    await flush();

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(a.value).toBe(false);
});

test("NetworkMonitor disabled while the connection is lost releases the waiting data with a new session", async () => {
    monitor = new NetworkMonitor({ log: false });
    const calls = track(monitor);

    window.dispatchEvent(new Event("offline"));
    monitor.enabled = false;

    expect(monitor.isOnline).toBe(true);
    expect(monitor.session).toBe(1);
    expect(calls).toEqual([["connectionlost"], ["connectionrestored", 1]]);

    await vi.advanceTimersByTimeAsync(60000);
    expect(fetchMock).not.toHaveBeenCalled();

    monitor.enabled = true;
    fetchMock.mockImplementation(answer);
    expect(await monitor.reportNetworkError()).toBe(false);
});

test("NetworkMonitor enabled again while the browser is offline loses the connection", () => {
    monitor = new NetworkMonitor({ enabled: false, log: false });
    const calls = track(monitor);

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    monitor.enabled = true;

    expect(monitor.isOnline).toBe(false);
    expect(calls).toEqual([["connectionlost"]]);
});

test("NetworkMonitor ignores enabled changes after destroy", () => {
    monitor = new NetworkMonitor({ log: false });
    window.dispatchEvent(new Event("offline"));
    const calls = track(monitor);

    monitor.destroy();
    monitor.enabled = false;

    expect(monitor.session).toBe(0);
    expect(calls).toEqual([]);
});

test("NetworkMonitor.getDefault returns one shared instance until it is destroyed", () => {
    const a = NetworkMonitor.getDefault();
    expect(NetworkMonitor.getDefault()).toBe(a);
    a.destroy();
    const b = NetworkMonitor.getDefault();
    expect(b).not.toBe(a);
    b.destroy();
});
