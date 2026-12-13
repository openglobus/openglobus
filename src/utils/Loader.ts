import { createEvents } from "../Events";
import type { EventsHandler } from "../Events";
import { Planet } from "../scene/Planet";
import { Segment } from "../segment/Segment";
import { NetworkMonitor } from "./NetworkMonitor";

type LoaderEventsList = ["loadend", "layerloadend"];

const LOADER_EVENTS: LoaderEventsList = ["loadend", "layerloadend"];

const MAX_TIMEOUT = 2147483647;

/**
 * Loader response. status: "ready", "error", "abort", or "offline" - the request failed because
 * the connection is lost, it should be retried when the connection is restored, see NetworkMonitor.
 */
export interface IResponse {
    status: string;
    data?: any;
    msg?: string;
    statusCode?: number;
}

type IResponseCallback = (response: IResponse) => void;

export type FetchCache = "default" | "no-store" | "no-cache" | "reload" | "force-cache" | "only-if-cached";

// interface IResponseHandler {
//     json: (r: Response) => Promise<any>;
//     blob: (r: Response) => Promise<Blob>;
//     arrayBuffer: (r: Response) => Promise<ArrayBuffer>;
//     imageBitmap: (r: Response) => Promise<ImageBitmap>;
//     text: (r: Response) => Promise<string>;
// }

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
 */
export class Loader<T extends Obj<T>> {
    public MAX_REQUESTS: number;

    public timeout: number;

    public events: EventsHandler<LoaderEventsList>;

    protected _loading: number;

    protected _queue: QueueData<T>[]; //new QueueArray();

    protected _held: Set<QueueData<T>>;

    protected _networkMonitor: NetworkMonitor;

    protected _senderRequestCounter: RequestCounter<T>[];

    protected _promises: { [key: string]: (r: Response) => Promise<any> }; //IResponseHandler;

    constructor(maxRequests: number = 24, timeout: number = 30000) {
        this.MAX_REQUESTS = maxRequests;

        this.timeout = timeout;

        this.events = createEvents(LOADER_EVENTS);

        this._loading = 0;

        this._queue = []; //new QueueArray();

        this._held = new Set();

        this._networkMonitor = NetworkMonitor.getDefault();

        this._senderRequestCounter = [];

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
        if (params.sender) {
            if (!this._senderRequestCounter[params.sender.__id]) {
                this._senderRequestCounter[params.sender.__id] = {
                    sender: params.sender,
                    counter: 0,
                    __requestCounterFrame__: 0
                };
            }
            this._senderRequestCounter[params.sender.__id].counter++;
        }
        this._queue.push({ params, callback });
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
        let statusCode: number | undefined,
            timeoutId: ReturnType<typeof setTimeout> | undefined,
            options = params.options || {};

        // the request with its own signal has no timeout, setTimeout fires at once over 2^31 - 1 ms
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
                return this._promises[params.type || "blob"](response);
            })

            .then((data: any) => {
                clearTimeout(timeoutId);
                return { status: "ready", data: data };
            })

            .catch((err: Error) => {
                clearTimeout(timeoutId);
                const network =
                    statusCode === undefined &&
                    !(params.options && params.options.signal && params.options.signal.aborted) &&
                    (err instanceof TypeError || err.name === "AbortError");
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

    protected _checkLoadend(request: RequestCounter<T>, sender: T) {
        if (request.counter === 0 && (!sender._planet || sender._planet.quadTreeStrategy?._terrainCompletedActivated)) {
            sender.events.dispatch(sender.events.loadend, sender);
            this.events.dispatch(this.events.layerloadend, sender);
            request.__requestCounterFrame__ = 0;
        } else {
            request.__requestCounterFrame__ = requestAnimationFrame(() => {
                this._checkLoadend(request, sender);
            });
        }
    }

    protected _handleResponse(q: QueueData<T>, response: IResponse) {
        q.callback(response);
        let sender = q.params.sender;
        let request = sender && this._senderRequestCounter[sender.__id];
        if (request && request.counter > 0) {
            request.counter--;
            if (sender!.events.loadend!.handlers.length || this.events.layerloadend!.handlers.length) {
                cancelAnimationFrame(request.__requestCounterFrame__!);
                request.__requestCounterFrame__ = requestAnimationFrame(() => {
                    this._checkLoadend(request!, sender!);
                });
            }
        }
        this._exec();
    }

    protected _exec() {
        if (this._queue.length > 0 && this._loading < this.MAX_REQUESTS) {
            let q = this._queue.pop()!;

            if (!q) return;

            let p = q.params;

            if (!p.filter || p.filter(p)) {
                this._loading++;

                return this._request(p).then((response: IResponse) => {
                    this._loading--;
                    if (response.status === "network") {
                        this._hold(q, response);
                        this._exec();
                    } else {
                        this._handleResponse(q, response);
                    }
                });
            } else {
                this._handleResponse(q, { status: "abort" });
            }
        } else if (this._loading === 0 && this._held.size === 0) {
            this.events.dispatch(this.events.loadend);
        }
    }

    /**
     * Holds a request failed with no server answer until the network monitor tells whether the connection is lost.
     * @protected
     */
    protected _hold(q: QueueData<T>, response: IResponse) {
        this._held.add(q);
        this._networkMonitor.reportNetworkError().then((lost: boolean) => {
            if (!this._held.delete(q)) {
                // aborted meanwhile
                return;
            }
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
        if (this._senderRequestCounter[sender.__id]) {
            this._senderRequestCounter[sender.__id].counter = 0;
            cancelAnimationFrame(this._senderRequestCounter[sender.__id].__requestCounterFrame__);
            this._senderRequestCounter[sender.__id].__requestCounterFrame__ = 0;
        }

        for (let i = 0, len = this._queue.length; i < len; i++) {
            let qi = this._queue[i];
            if (qi && qi.params.sender && sender.isEqual(qi.params.sender)) {
                qi.callback({ status: "abort" });
                //@ts-ignore
                this._queue[i] = null;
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
        for (let i = 0, len = this._queue.length; i < len; i++) {
            let qi = this._queue[i];
            if (qi) {
                let sender = qi.params.sender;
                if (sender && this._senderRequestCounter[sender.__id]) {
                    this._senderRequestCounter[sender.__id].counter = 0;
                    cancelAnimationFrame(this._senderRequestCounter[sender.__id].__requestCounterFrame__);
                    this._senderRequestCounter[sender.__id].__requestCounterFrame__ = 0;
                }
                qi.callback({ status: "abort" });
                //@ts-ignore
                this._queue[i] = null;
            }
        }
        this._queue = [];

        for (const q of this._held) {
            let sender = q.params.sender;
            if (sender && this._senderRequestCounter[sender.__id]) {
                this._senderRequestCounter[sender.__id].counter = 0;
                cancelAnimationFrame(this._senderRequestCounter[sender.__id].__requestCounterFrame__);
                this._senderRequestCounter[sender.__id].__requestCounterFrame__ = 0;
            }
            this._held.delete(q);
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
