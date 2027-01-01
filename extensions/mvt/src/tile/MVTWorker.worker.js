"use strict";
//
// Vector tiles decoding worker
//
import { decodeMVTFeatures, getMVTDecodedTransferables } from "./decodeMVTFeatures";

// A decoding task of MVTWorker: { id, data, request }
function isTask(message) {
    return (
        !!message &&
        typeof message.id === "number" &&
        (message.data instanceof ArrayBuffer || ArrayBuffer.isView(message.data)) &&
        !!message.request &&
        typeof message.request === "object"
    );
}

// A dedicated worker: only the page that created it posts to it, and a message to a worker has no origin
// to check. What isn't a decoding task is ignored.
self.onmessage = function (e) {
    if (!isTask(e.data)) {
        return;
    }

    let result = null,
        transfer = [];

    try {
        result = decodeMVTFeatures(e.data.data, e.data.request);
        transfer = getMVTDecodedTransferables(result);
    } catch (err) {
        console.error(err);
    }

    self.postMessage({ id: e.data.id, result: result }, transfer);
};
