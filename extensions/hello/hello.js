import { Globe, OpenStreetMap } from "../../lib/og.es.js";
import hello from "./extension.js";

const globe = new Globe({
    target: "earth",
    layers: [new OpenStreetMap()],
    extensions: [hello]
});

const addBtn = document.getElementById("add");
const removeBtn = document.getElementById("remove");

const update = () => {
    const active = globe.extensions.has(hello.id);
    addBtn.disabled = active;
    removeBtn.disabled = !active;
};

addBtn.onclick = () => globe.extensions.add(hello).then(update);
removeBtn.onclick = () => globe.extensions.remove(hello.id).then(update);

update();

window.globe = globe;
