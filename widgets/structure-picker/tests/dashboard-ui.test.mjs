import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Exercise the application with a deliberately small DOM fixture and Grist
// callback. This is not a real browser or a real permission test.
test("read-only application: filter, detail, refused, refresh and config loss", async () => {
  const html = await readFile(new URL("../dashboard.html", import.meta.url), "utf8");
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.dataset = {};
      this.events = {};
      this.hidden = false;
      this.value = "";
      this.textContent = "";
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = [...children]; }
    addEventListener(event, callback) { this.events[event] = callback; }
    querySelectorAll(tag) {
      return this.children.flatMap(child => [
        ...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag),
      ]);
    }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    focus() { globalThis.document.activeElement = this; }
    get childElementCount() { return this.children.length; }
  }
  const elements = new Map([...html.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, new Element(id)]));
  const get = id => elements.get(id);
  get("filter").value = "work";
  get("detail-view").hidden = true;
  let callback, opts, ready;
  globalThis.document = {
    getElementById: get,
    createElement: tag => new Element(tag),
    activeElement: null,
  };
  globalThis.grist = {
    ready: options => { ready = options; },
    onRecords: (handler, options) => { callback = handler; opts = options; },
  };
  try {
    await import("../dashboard-app.js");
    assert.equal(ready.requiredAccess, "read table");
    assert.deepEqual(opts, { format: "rows", includeColumns: "shown", expandRefs: false, keepEncoded: true });
    const mappings = { Nom_usuel: "name", Adresse: "address", Statut: "status", Latitude: "lat", Longitude: "lon", GPS_Confirme: "gps", Fusion_vers: "fusion" };
    const base = { name: "Atelier Boréal", address: "12 rue des Lilas 44000 Nantes", status: "à vérifier", lat: 47.2, lon: -1.55, gps: true, fusion: 0 };
    const records = [
      { ...base, id: 1 }, { ...base, id: 2 },
      { ...base, id: 3, name: "Ferme <script>fiction</script>", status: "refusé" },
      { ...base, id: 4, status: "doublon" },
    ];
    callback(records, mappings);
    const buttons = () => get("results").querySelectorAll("button");
    assert.equal(buttons().length, 2);
    assert.match(get("scope").textContent, /rattachements aux stages non établis/);
    get("query").value = "boreal";
    get("query").events.input();
    buttons()[0].events.click();
    assert.equal(get("list-view").hidden, true);
    assert.equal(get("detail-view").hidden, false);
    assert.equal(get("detail-name").textContent, "Atelier Boréal");
    assert.equal(document.activeElement, get("detail-name"));
    get("back").events.click();
    assert.equal(get("query").value, "boreal");
    assert.equal(get("list-view").hidden, false);
    get("query").value = "fiction";
    get("query").events.input();
    assert.equal(buttons().length, 1);
    buttons()[0].events.click();
    assert.equal(get("detail-name").textContent, "Ferme <script>fiction</script>");
    callback(records.filter(record => record.id !== 3), mappings);
    assert.equal(get("detail-view").hidden, true);
    assert.equal(get("detail-name").textContent, "");
    assert.equal(buttons().length, 0);
    callback(records, {});
    assert.equal(get("query").disabled, true);
    assert.equal(get("results").childElementCount, 0);
    assert.match(get("connection").textContent, /Configuration/);
  } finally {
    delete globalThis.document;
    delete globalThis.grist;
  }
});
