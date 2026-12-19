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
  let callback, opts, ready, allowDiscard = false, prompts = 0;
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    if (String(url).startsWith("https://data.geopf.fr/")) {
      return { ok: true, json: async () => ({ features: [
        { geometry: { coordinates: [-1.55, 47.2] }, properties: { label: "13 rue des Lilas 44000 Nantes", score: .9 } },
      ] }) };
    }
    return { ok: true, json: async () => ({ results: [] }) };
  };
  globalThis.confirm = () => { prompts++; return allowDiscard; };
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
    const mappings = { Nom_usuel: "name", Adresse: "address", Statut: "status", Latitude: "lat", Longitude: "lon", GPS_Confirme: "gps", Fusion_vers: "fusion", A_des_stages: "stage", Telephone: "phone" };
    const base = { name: "Atelier Boréal", address: "12 rue des Lilas 44000 Nantes", status: "à vérifier", lat: 47.2, lon: -1.55, gps: true, fusion: 0, stage: true, phone: "" };
    const records = [
      { ...base, id: 1 }, { ...base, id: 2 },
      { ...base, id: 3, name: "Ferme <script>fiction</script>", status: "refusé" },
      { ...base, id: 4, status: "doublon" },
    ];
    callback(records, mappings);
    assert.equal(requests.length, 0);
    const buttons = () => get("results").querySelectorAll("button");
    assert.equal(buttons().length, 2);
    assert.match(get("scope").textContent, /classe personnelle non déterminée/);
    get("query").value = "boreal";
    get("query").events.input();
    buttons()[0].events.click();
    assert.equal(get("list-view").hidden, true);
    assert.equal(get("detail-view").hidden, false);
    assert.equal(get("detail-name").textContent, "Atelier Boréal");
    assert.equal(document.activeElement, get("detail-name"));
    get("start-draft").events.click();
    assert.equal(get("draft-panel").hidden, false);
    // Investigation begins with the draft, not on the list or read-only detail.
    await new Promise(resolve => setImmediate(resolve));
    assert(requests.some(url => url.startsWith("https://data.geopf.fr/")));
    const choice = get("investigation-results").querySelectorAll("button")[0];
    assert(choice);
    choice.events.click();
    assert.match(get("draft-status").textContent, /1 champ modifié/);
    assert.equal(get("investigation-results").childElementCount, 0);
    const addr = get("draft-fields").querySelectorAll("input").find(field => field.dataset.field === "address");
    addr.value = "14 rue des Lilas 44000 Nantes";
    addr.events.input();
    assert.match(get("draft-status").textContent, /1 champ modifié/);
    assert.match(get("draft-status").textContent, /localisation devra être réexaminée/);
    // A refresh never overwrites the human's input.
    callback(records.map(r => r.id === 1 ? { ...r, address: "16 rue des Lilas 44000 Nantes" } : r), mappings);
    assert.equal(addr.value, "14 rue des Lilas 44000 Nantes");
    assert.equal(get("investigation-results").childElementCount, 0);
    assert.match(get("draft-status").textContent, /fiche a changé/);
    get("back").events.click();
    assert.equal(prompts, 1);
    assert.equal(get("detail-view").hidden, false);
    assert.equal(get("draft-panel").hidden, false);
    allowDiscard = true;
    get("back").events.click();
    assert.equal(prompts, 2);
    assert.equal(get("draft-panel").hidden, true);
    assert.equal(get("query").value, "boreal");
    assert.equal(get("list-view").hidden, false);
    buttons()[0].events.click();
    get("start-draft").events.click();
    const phone = get("draft-fields").querySelectorAll("input").find(field => field.dataset.field === "phone");
    phone.value = "02 00 00 00 00";
    phone.events.input();
    callback(records.map(r => r.id === 1 ? { ...r, phone: ["C"] } : r), mappings);
    assert.equal(get("draft-panel").hidden, true);
    assert.equal(get("draft-fields").childElementCount, 0);
    assert.match(get("connection").textContent, /champs ne sont plus accessibles/);
    get("back").events.click();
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
    // Owner keeps the mapping and sees all underlying Bool values, but
    // receives GLOBAL context; only a PP context may activate personal tags.
    get("query").value = "";
    get("filter").value = "own-stages";
    const ownMappings = { ...mappings, Stage_de_ma_classe: "Stage_de_ma_classe" };
    const ownRecords = records.map(record => ({ ...record, Stage_de_ma_classe: true }));
    let context = { id: [1, 2], Mode: ["GLOBAL", "PP"] };
    globalThis.grist.docApi = { fetchTable: async table => {
      assert.equal(table, "Verrou_assistant_structures");
      return context;
    } };
    callback(ownRecords, ownMappings);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(buttons().length, 0);
    assert.match(get("scope").textContent, /Vue globale/);
    context = { id: [2], Mode: ["PP"] };
    callback(ownRecords.slice(0, 2).map((record, i) => ({
      ...record, Stage_de_ma_classe: i === 0 ? true : ["C"],
    })), ownMappings);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(buttons().length, 1);
    assert.equal(buttons()[0].dataset.rowId, "1");
    assert.match(get("scope").textContent, /Priorité aux stages de ma classe/);
    // An obsolete PP response cannot reactivate personal scope after a
    // newer snapshot with missing mappings.
    let resolveMode;
    globalThis.grist.docApi.fetchTable = () => new Promise(resolve => { resolveMode = resolve; });
    callback(ownRecords, ownMappings);
    assert.equal(buttons().length, 0);
    await new Promise(resolve => setImmediate(resolve));
    callback(records, mappings);
    resolveMode({ id: [2], Mode: ["PP"] });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(buttons().length, 0);
    assert.match(get("scope").textContent, /classe personnelle non déterminée/);

    // Multiple plausible sites in distinct postal codes produce an optional
    // question; the answer refines only the search, not the Grist projection.
    globalThis.fetch = async url => {
      requests.push(String(url));
      const postal = new URL(url).searchParams.get("code_postal");
      const sites = [
        { siret: "12345678900012", adresse: "12 rue A 44000 Nantes", code_postal: "44000", libelle_commune: "Nantes", nom_commercial: "Atelier Boréal", etat_administratif: "A" },
        { siret: "12345678900013", adresse: "12 rue B 85000 La Roche-sur-Yon", code_postal: "85000", libelle_commune: "La Roche-sur-Yon", nom_commercial: "Atelier Boréal", etat_administratif: "A" },
      ].filter(site => !postal || site.code_postal === postal);
      return { ok: true, json: async () => ({ results: [{ siren: "123456789", nom_raison_sociale: "Société Boréal", matching_etablissements: sites }] }) };
    };
    const waitFor = async predicate => {
      const stop = Date.now() + 5000;
      while (!predicate() && Date.now() < stop) await new Promise(resolve => setTimeout(resolve, 20));
      assert(predicate());
    };
    const evidenceRecord = { ...base, id: 8, name: "Atelier Boréal", address: "", reg: "", legal: "" };
    const evidenceMappings = { ...mappings, Numero_d_immatriculation: "reg", Raison_sociale: "legal" };
    get("filter").value = "all";
    callback([evidenceRecord], evidenceMappings);
    buttons()[0].events.click();
    get("start-draft").events.click();
    await waitFor(() => !get("investigation-question").hidden);
    const choice85000 = get("investigation-question").querySelectorAll("button").find(button => button.textContent.startsWith("85000"));
    assert(choice85000);
    choice85000.events.click();
    await waitFor(() => requests.some(url => new URL(url).searchParams.get("code_postal") === "85000") && !get("investigate").disabled);
    assert.equal(get("investigation-question").hidden, true);
    assert.equal(get("draft-fields").querySelectorAll("input").find(field => field.dataset.field === "address").value, "");
    const legal = get("investigation-results").querySelectorAll("button").find(button => button.textContent.includes("raison sociale"));
    assert(legal);
    legal.events.click();
    assert.equal(get("draft-fields").querySelectorAll("input").find(field => field.dataset.field === "legalName").value, "Société Boréal");
    const siret = get("investigation-results").querySelectorAll("button").find(button => button.textContent.includes("ce SIRET"));
    assert(siret);
    siret.events.click();
    assert.equal(get("draft-fields").querySelectorAll("input").find(field => field.dataset.field === "identifier").value, "123 456 789 00013");
    assert.equal(evidenceRecord.reg, "");
    assert.equal(evidenceRecord.legal, "");
    assert.match(get("draft-status").textContent, /Annuaire des Entreprises/);
    get("back").events.click();
    buttons()[0].events.click();
    get("start-draft").events.click();
    await waitFor(() => !get("investigation-question").hidden);
    const beforeSkip = requests.length;
    get("investigation-question").querySelectorAll("button").find(button => button.textContent === "Je ne sais pas").events.click();
    assert.equal(get("investigation-question").hidden, true);
    assert.equal(requests.length, beforeSkip);
    get("investigate").events.click();
    await waitFor(() => !get("investigate").disabled);
    assert.equal(get("investigation-question").hidden, true);
    get("back").events.click();

  } finally {
    delete globalThis.document;
    delete globalThis.grist;
    delete globalThis.confirm;
    globalThis.fetch = previousFetch;
  }
});

