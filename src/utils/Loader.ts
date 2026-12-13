import { createEvents } from "../Events";
import type { EventsHandler } from "../Events";
import { Planet } from "../scene/Planet";
import { Segment } from "../segment/Segment";
import { NetworkMonitor } from "./NetworkMonitor";

type LoaderEventsList = ["loadend", "layerloadend"];

const LOADER_EVENTS: LoaderEventsList = ["loadend", "layerloadend"];

const MAX_TIMEOUT = 2147483647;

/**
 * Loader response.
 * status:
 *  - "ready",
 *  - "error",
 *  - "abort",
 *  - "offline" - the request failed because the connection is lost,
 *  it should be retried when the connection is restored, see NetworkMonitor.
 */
export interface IResponse {
    status: string;
    data?: any;
    msg?: string;
    statusCode?: number;
}

type IResponseCallback = (response: IResponse) => void;

export type FetchCache = "default" | "no-store" | "no-cache" | "reload" | "force-cache" | "only-if-cached";

interface Obj<T> {
    __id: number;
    isIdle: boolean;
    isEqual: (obj: T) => boolean;
    events: EventsHandler<any>;
    _planet?: Planet | null;
}

type QueryParams<T> = {
    sender?: T;
    src: string;
    type: string;
    filter?: (val: QueryParams<T>) => boolean;
    options?: any;
    segment?: Segment;
};

type QueueData<T> = {
    params: QueryParams<T>;
    callback: IResponseCallback;
    retried?: boolean;
    requestCounter?: RequestCounter<T>;
};

type RequestCounter<T> = {
    sender: T;
    counter: number;
    __requestCounterFrame__: number;
};

/**
 * Queued data loader.
 * A request failed with no server answer is held until the network monitor tells whether
 * the connection is lost: then it gets the "offline" status, otherwise it is retried once.
 * @class
 * @param {number} [maxRequests=24] - Maximum number of simultaneous requests.
 * @param {number} [timeout=30000] - Request timeout in milliseconds, 0 or Infinity disables it.
 * A request with its own options.signal has no timeout, its abort gives the "abort" status.
 */
export class Loader<T extends Obj<T>> {
    public MAX_REQUESTS: number;

    public timeout: number;

    public events: EventsHandler<LoaderEventsList>;

    protected _loading: number;

    protected _queue: QueueData<T>[];

    protected _held: Set<QueueData<T>>;

    protected _networkMonitor: NetworkMonitor;

    protected _senderRequestCounter: RequestCounter<T>[];

    protected _promises: { [key: string]: (r: Response) => Promise<any> };

    protected _loadendDispatched: boolean;

    constructor(maxRequests: number = 24, timeout: number = 30000) {
        this.MAX_REQUESTS = maxRequests;

        this.timeout = timeout;

        this.events = createEvents(LOADER_EVENTS);

        this._loading = 0;

        this._queue = [];

        this._held = new Set();

        this._networkMonitor = NetworkMonitor.getDefault();

        this._senderRequestCounter = [];

        this._loadendDispatched = true;

        this._promises = {
            json: (r) => r.json(),
            blob: (r) => r.blob(),
            arrayBuffer: (r) => r.arrayBuffer(),
            imageBitmap: (r) =>
                r.blob().then((r: Blob) =>
                    createImageBitmap(r, {
                        premultiplyAlpha: "premultiply"
                    })
                ),
            text: (r) => r.text()
        };
    }

    public load(params: QueryParams<T>, callback: IResponseCallback) {
        let sender = params.sender,
            requestCounter: RequestCounter<T> | undefined;

        if (sender) {
            requestCounter = this._senderRequestCounter[sender.__id];

            if (!requestCounter) {
                requestCounter = this._senderRequestCounter[sender.__id] = {
                    sender,
                    counter: 0,
                    __requestCounterFrame__: 0
                };
            }
            requestCounter.counter++;
        }

        this._loadendDispatched = false;
        this._queue.push({ params, callback, requestCounter });
        this._exec();
    }

    public fetch(params: QueryParams<T>): Promise<IResponse> {
        const attempt = (retried: boolean): Promise<IResponse> =>
            this._request(params).then((response: IResponse) => {
                if (response.status !== "network") {
                    return response;
                }

                return this._networkMonitor.reportNetworkError().then((lost: boolean) => {
                    if (lost) {
                        return { status: "offline", msg: response.msg };
                    }
                    return retried ? { status: "error", msg: response.msg } : attempt(true);
                });
            });

        return attempt(false);
    }

    /**
     * Makes the request. The "network" status means there was no server answer:
     * fetch or body reading failed, or the request timed out.
     * @protected
     */
    protected _request(params: QueryParams<T>): Promise<IResponse> {
        let parse = this._promises[params.type || "blob"];

        if (!parse) {
            return Promise.resolve({ status: "error", msg: `Unknown data type '${params.type}'` });
        }

        let statusCode: number | undefined,
            timeoutId: ReturnType<typeof setTimeout> | undefined,
            options = params.options || {};

        if (this.timeout > 0 && this.timeout <= MAX_TIMEOUT && !options.signal) {
            const controller = new AbortController();
            timeoutId = setTimeout(() => controller.abort(), this.timeout);
            options = { ...options, signal: controller.signal };
        }

        return fetch(params.src, options)
            .then((response: Response) => {
                if (!response.ok) {
                    statusCode = response.status;
                    throw Error(`Unable to load '${params.src}'`);
                }
                return parse(response);
            })

            .then((data: any) => {
                clearTimeout(timeoutId);
                return { status: "ready", data: data };
            })

            .catch((err: Error) => {
                clearTimeout(timeoutId);
                if (params.options?.signal?.aborted) {
                    return { status: "abort", msg: err.toString() };
                }

                const network = statusCode === undefined && (err instanceof TypeError || err.name === "AbortError");

                return { status: network ? "network" : "error", msg: err.toString(), statusCode };
            });
    }

    public getRequestCounter(sender: T): number {
        if (sender) {
            let r = this._senderRequestCounter[sender.__id];
            if (r) {
                return r.counter;
            }
        }
        return 0;
    }

    public isIdle(sender: T): boolean {
        return sender.isIdle;
    }

    protected _checkLoadend(request: RequestCounter<T>) {
        request.__requestCounterFrame__ = 0;

        if (request.counter !== 0) {
            return;
        }

        let sender = request.sender;

        if (sender._planet && !sender._planet.quadTreeStrategy?._terrainCompletedActivated) {
            this._scheduleLoadend(request);
            return;
        }

        sender.events.dispatch(sender.events.loadend, sender);
        this.events.dispatch(this.events.layerloadend, sender);
    }

    protected _scheduleLoadend(request: RequestCounter<T>) {
        cancelAnimationFrame(request.__requestCounterFrame__);
        request.__requestCounterFrame__ = requestAnimationFrame(() => {
            this._checkLoadend(request);
        });
    }

    protected _handleResponse(q: QueueData<T>, response: IResponse) {
        try {
            this._complete(q, response);
        } finally {
            this._exec();
        }
    }

    protected _complete(q: QueueData<T>, response: IResponse) {
        let request = q.requestCounter;
        if (request && !this._isStale(q) && request.counter > 0) {
            request.counter--;
            if (
                request.counter === 0 &&
                (request.sender.events.loadend!.handlers.length || this.events.layerloadend!.handlers.length)
            ) {
                this._scheduleLoadend(request);
            }
        }
        q.callback(response);
    }

    /**
     * True for a request aborted while it was loading: it does not count for the new requests of the sender.
     * @protected
     */
    protected _isStale(q: QueueData<T>): boolean {
        return !!q.requestCounter && q.requestCounter !== this._senderRequestCounter[q.params.sender!.__id];
    }

    protected _resetRequestCounter(sender: T) {
        let request = this._senderRequestCounter[sender.__id];
        if (request) {
            request.counter = 0;
            cancelAnimationFrame(request.__requestCounterFrame__);
            request.__requestCounterFrame__ = 0;
            delete this._senderRequestCounter[sender.__id];
        }
    }

    protected _exec() {
        let error: unknown;

        while (this._queue.length > 0 && this._loading < this.MAX_REQUESTS) {
            let q = this._queue.pop();

            if (!q) continue;

            let p = q.params;

            if (!p.filter || p.filter(p)) {
                this._loading++;

                this._request(p).then((response: IResponse) => {
                    this._loading--;
                    if (response.status !== "network") {
                        this._handleResponse(q, response);
                    } else if (this._isStale(q)) {
                        // aborted while it was loading, it is not checked and not retried
                        this._handleResponse(q, { status: "abort", msg: response.msg });
                    } else {
                        this._hold(q, response);
                        this._exec();
                    }
                });
            } else {
                try {
                    this._complete(q, { status: "abort" });
                } catch (e) {
                    error ??= e;
                }
            }
        }

        if (!this._loadendDispatched && this._loading === 0 && this._queue.length === 0 && this._held.size === 0) {
            this._loadendDispatched = true;
            this.events.dispatch(this.events.loadend);
        }

        if (error !== undefined) {
            throw error;
        }
    }

    /**
     * Holds a request failed with no server answer until the network monitor tells whether the connection is lost.
     * @protected
     */
    protected _hold(q: QueueData<T>, response: IResponse) {
        this._held.add(q);
        this._networkMonitor.reportNetworkError().then((lost: boolean) => {
            if (!this._held.delete(q)) return;

            if (lost) {
                this._handleResponse(q, { status: "offline", msg: response.msg });
            } else if (!q.retried) {
                q.retried = true;
                this._queue.push(q);
                this._exec();
            } else {
                this._handleResponse(q, { status: "error", msg: response.msg });
            }
        });
    }

    public abort(sender: T) {
        this._resetRequestCounter(sender);

        let queue = this._queue;

        for (let i = 0, len = queue.length; i < len; i++) {
            let qi = queue[i];
            if (qi && qi.params.sender && sender.isEqual(qi.params.sender)) {
                //@ts-ignore
                queue[i] = null;
                qi.callback({ status: "abort" });
            }
        }

        for (const q of this._held) {
            if (q.params.sender && sender.isEqual(q.params.sender)) {
                this._held.delete(q);
                q.callback({ status: "abort" });
            }
        }
    }

    public abortAll() {
        let aborted: QueueData<T>[] = [],
            queue = this._queue;

        for (let i = 0, len = queue.length; i < len; i++) {
            if (queue[i]) {
                aborted.push(queue[i]);
                //@ts-ignore
                queue[i] = null;
            }
        }

        aborted.push(...this._held);
        this._queue = [];
        this._held.clear();

        for (const q of aborted) {
            if (q.params.sender) {
                this._resetRequestCounter(q.params.sender);
            }
        }

        for (const q of aborted) {
            q.callback({ status: "abort" });
        }
    }

    public get loading(): number {
        return this._loading;
    }

    /**
     * Returns true when there is nothing being loaded and nothing left in the queue.
     * @public
     * @returns {boolean}
     */
    public get isFree(): boolean {
        return this._loading === 0 && this._queue.length === 0;
    }

    public get queue(): QueueData<T>[] {
        return this._queue;
    }
}
