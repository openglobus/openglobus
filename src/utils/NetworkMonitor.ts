import { createEvents, type EventsHandler } from "../Events";

export interface INetworkMonitorParams {
    heartbeatUrl?: string;
    minDelay?: number;
    maxDelay?: number;
    timeout?: number;
    log?: boolean;
    enabled?: boolean;
}

export type NetworkMonitorEventsList = ["connectionlost", "connectionrestored"];

export type NetworkMonitorEvents = EventsHandler<NetworkMonitorEventsList>;

const CONNECTION_LOST = Promise.resolve(true);
const CONNECTION_AVAILABLE = Promise.resolve(false);

const NETWORK_MONITOR_EVENTS: NetworkMonitorEventsList = [
    /**
     * Triggered when the connection is lost.
     * @event NetworkMonitor#connectionlost
     */
    "connectionlost",

    /**
     * Triggered when the connection is back. The handler gets the new session number.
     * @event NetworkMonitor#connectionrestored
     */
    "connectionrestored"
];

/**
 * Watches the internet connection, so that tiles and terrain that failed to load
 * without the connection are loaded again when it is back.
 *
 * Reporting:
 * the loaders call reportNetworkError() when a request fails with no answer from the server.
 * It resolves true if the connection is lost, false otherwise.
 *
 * Check:
 * the monitor pings heartbeatUrl. If the ping fails, the connection is lost, and the ping
 * repeats with a growing delay until it succeeds.
 *
 * Session:
 * the session number increments every time the connection is restored.
 *
 * Events:
 * - connectionlost - the connection is lost.
 * - connectionrestored - the connection is back, the handler gets the new session number.
 *
 * @class
 * @param {INetworkMonitorParams} [options] - Monitor options:
 * @param {string} [options.heartbeatUrl="https://openglobus.org"] - URL pinged to check the connection. Any HTTP response means the network is alive.
 * @param {number} [options.minDelay=1000] - Heartbeat delay after the connection is lost, in milliseconds; doubles after every failed ping.
 * @param {number} [options.maxDelay=30000] - Heartbeat delay ceiling in milliseconds.
 * @param {number} [options.timeout=10000] - Heartbeat request timeout in milliseconds.
 * @param {boolean} [options.log=true] - Logs connection loss, heartbeat attempts and connection restore to the console.
 * @param {boolean} [options.enabled=true] - When disabled, every network error counts as no connection loss:
 * the loaders retry the request once and then treat the data as missing, no pings are made.
 * The monitor returned by NetworkMonitor.getDefault() is shared by all the planets, so disabling it affects all of them.
 */
export class NetworkMonitor {
    public static DEFAULT_HEARTBEAT_URL = "https://openglobus.org";

    protected static _default: NetworkMonitor | null = null;

    /**
     * The monitor shared by all the loaders, planets and globes, created on first call.
     * Its options can be changed through its public properties, e.g. NetworkMonitor.getDefault().enabled = false.
     * @public
     * @static
     * @returns {NetworkMonitor}
     */
    public static getDefault(): NetworkMonitor {
        if (!NetworkMonitor._default) {
            NetworkMonitor._default = new NetworkMonitor();
        }
        return NetworkMonitor._default;
    }

    public events: NetworkMonitorEvents;

    public heartbeatUrl: string;
    public minDelay: number;
    public maxDelay: number;
    public timeout: number;
    public log: boolean;

    protected _isOnline: boolean;
    protected _session: number;
    protected _pending: Promise<boolean> | null;
    protected _resolve: ((lost: boolean) => void) | null;
    protected _delay: number;
    protected _attempts: number;
    protected _lostAt: number;
    protected _timer: ReturnType<typeof setTimeout> | null;
    protected _controller: AbortController | null;
    protected _destroyed: boolean;
    protected _enabled: boolean;

    constructor(options: INetworkMonitorParams = {}) {
        this.events = createEvents<NetworkMonitorEventsList>(NETWORK_MONITOR_EVENTS, this);

        this.heartbeatUrl = options.heartbeatUrl || NetworkMonitor.DEFAULT_HEARTBEAT_URL;
        this.minDelay = options.minDelay ?? 1000;
        this.maxDelay = Math.max(this.minDelay, options.maxDelay ?? 30000);
        this.timeout = options.timeout ?? 10000;
        this.log = options.log ?? true;

        this._isOnline = true;
        this._session = 0;
        this._pending = null;
        this._resolve = null;
        this._delay = this.minDelay;
        this._attempts = 0;
        this._lostAt = 0;
        this._timer = null;
        this._controller = null;
        this._destroyed = false;
        this._enabled = options.enabled ?? true;

        if (typeof window !== "undefined") {
            window.addEventListener("online", this._onBrowserOnline);
            window.addEventListener("offline", this._onBrowserOffline);
        }

        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", this._onVisibilityChange);
        }

        if (this._enabled && typeof navigator !== "undefined" && navigator.onLine === false) {
            this._isOnline = false;
            this._lostAt = Date.now();
            this._log("warn", "the browser is offline");
            this._scheduleHeartbeat();
        }
    }

    /**
     * False while the connection is lost.
     * @public
     * @type {boolean}
     */
    public get isOnline(): boolean {
        return this._isOnline;
    }

    /**
     * Session number. Increments every time the connection is restored.
     * @public
     * @type {number}
     */
    public get session(): number {
        return this._session;
    }

    /**
     * Connection loss handling switch. Disabling it while the connection is lost increments the session,
     * so that the data waiting for the connection is loaded again.
     * @public
     * @type {boolean}
     */
    public get enabled(): boolean {
        return this._enabled;
    }

    public set enabled(value: boolean) {
        if (this._destroyed || value === this._enabled) {
            return;
        }

        this._enabled = value;

        if (value) {
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
                this._setOffline();
            }
            return;
        }

        this._stopHeartbeat();
        this._resolvePending(false);

        if (!this._isOnline) {
            this._isOnline = true;
            this._session++;
            this._log("warn", `disabled while the connection was lost, session ${this._session}`);
            this.events.dispatch(this.events.connectionrestored, this._session);
        }
    }

    /**
     * Reports that a request failed without a server answer (fetch rejected or timed out).
     * Aborts made by the application itself must not be reported.
     * @public
     * @returns {Promise<boolean>} - Resolves true if the connection is lost, false otherwise.
     */
    public reportNetworkError(): Promise<boolean> {
        if (this._destroyed || !this._enabled) {
            return CONNECTION_AVAILABLE;
        }

        if (!this._isOnline) {
            return CONNECTION_LOST;
        }

        if (this._pending) {
            return this._pending;
        }

        const pending = new Promise<boolean>((resolve) => {
            this._resolve = resolve;
        });

        this._pending = pending;

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
            this._setOffline();
        } else {
            this._ping();
        }

        return pending;
    }

    /**
     * Pings the heartbeat URL right away if the connection is lost.
     * @public
     */
    public checkNow() {
        if (this._destroyed || !this._enabled || this._isOnline) {
            return;
        }

        this._delay = this.minDelay;

        if (!this._controller) {
            this._clearTimer();
            this._ping();
        }
    }

    /**
     * Stops the heartbeat and removes the browser listeners.
     * @public
     */
    public destroy() {
        this._destroyed = true;
        this._stopHeartbeat();
        this._resolvePending(false);

        if (typeof window !== "undefined") {
            window.removeEventListener("online", this._onBrowserOnline);
            window.removeEventListener("offline", this._onBrowserOffline);
        }

        if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", this._onVisibilityChange);
        }

        if (NetworkMonitor._default === this) {
            NetworkMonitor._default = null;
        }
    }

    protected _setOffline() {
        if (!this._isOnline || this._destroyed || !this._enabled) {
            return;
        }
        this._isOnline = false;
        this._lostAt = Date.now();
        this._attempts = 0;
        this._delay = this.minDelay;

        //
        // a ping started before the connection loss must not restore it
        //
        this._stopHeartbeat();
        this._scheduleHeartbeat();
        this._resolvePending(true);
        this._log("warn", `connection lost, next check in ${this._delay / 1000}s`);
        this.events.dispatch(this.events.connectionlost, this);
    }

    protected _restore() {
        if (this._isOnline || this._destroyed) {
            return;
        }

        this._isOnline = true;
        this._stopHeartbeat();
        this._session++;

        this._log(
            "warn",
            `connection restored after ${Math.round((Date.now() - this._lostAt) / 1000)}s, session ${this._session}`
        );

        this.events.dispatch(this.events.connectionrestored, this._session);
    }

    protected _resolvePending(lost: boolean) {
        const resolve = this._resolve;
        this._resolve = null;
        this._pending = null;
        resolve && resolve(lost);
    }

    protected _stopHeartbeat() {
        this._clearTimer();
        if (this._controller) {
            const controller = this._controller;
            this._controller = null;
            controller.abort();
        }
    }

    protected _scheduleHeartbeat() {
        this._clearTimer();
        this._timer = setTimeout(() => {
            this._timer = null;
            this._ping();
        }, this._delay);
    }

    protected _clearTimer() {
        if (this._timer !== null) {
            clearTimeout(this._timer);
            this._timer = null;
        }
    }

    protected _ping() {
        if (this._controller || this._destroyed || (this._isOnline && !this._pending)) {
            return;
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        this._controller = controller;

        fetch(this.heartbeatUrl, {
            method: "HEAD",
            mode: "no-cors",
            cache: "no-store",
            signal: controller.signal
        }).then(
            () => {
                clearTimeout(timeoutId);
                if (this._controller === controller) {
                    this._controller = null;
                    if (this._isOnline) {
                        this._resolvePending(false);
                    } else {
                        this._restore();
                    }
                }
            },
            () => {
                clearTimeout(timeoutId);
                if (this._controller === controller) {
                    this._controller = null;
                    if (this._isOnline) {
                        this._setOffline();
                    } else {
                        this._attempts++;
                        this._delay = Math.min(this._delay * 2, this.maxDelay);
                        this._log("log", `heartbeat attempt ${this._attempts} failed, next in ${this._delay / 1000}s`);
                        this._scheduleHeartbeat();
                    }
                }
            }
        );
    }

    protected _log(method: "log" | "warn", message: string) {
        if (this.log) {
            console[method](`NetworkMonitor: ${message}`);
        }
    }

    protected _onBrowserOffline = () => {
        this._setOffline();
    };

    protected _onBrowserOnline = () => {
        this.checkNow();
    };

    protected _onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
            this.checkNow();
        }
    };
}
