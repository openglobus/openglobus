import { defineExtension, version } from "../../lib/og.es.js";

export default defineExtension({
    id: "demo.hello",
    version: "1.0.0",
    extensionApi: "^1",

    activate() {
        alert(`Hello, world! og ${version}`);
    },

    deactivate() {
        alert("Goodbye, world!");
    }
});
