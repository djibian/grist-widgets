import test from "node:test";
import assert from "node:assert/strict";
import { createInvestigator, executeInvestigation, investigationActions } from "../dashboard-investigation.js";
import { createDraft, editDraft, draftChanges } from "../dashboard-draft.js";

const draft = { values: { name: "Atelier Boréal", address: "12 rue des Lilas 44000 Nantes", phone: "PRIVATE", email: "PRIVATE", website: "PRIVATE" }, id: 721 };
const tick = () => new Promise(resolve => setImmediate(resolve));

test("actions contain only structure name, address or public identifier; local context as a preference", () => {
  const actions = investigationActions(draft);
  assert.equal(actions.length, 2);
  assert(!JSON.stringify(actions).includes("PRIVATE"));
  assert(!JSON.stringify(actions).includes('"id":721'));
  const request = new URL(actions[1].request.url);
  assert.equal(request.searchParams.get("q"), "Atelier Boréal");
  assert.equal(request.searchParams.get("code_postal"), "44000");
  assert(!request.searchParams.has("departement"));
  const exact = investigationActions({ values: { identifier: "123 456 789 00012" } })[0];
  assert.equal(exact.request.requestedSiret, "12345678900012");
  assert(!new URL(exact.request.url).searchParams.has("departement"));
  const nameOnly = investigationActions({ values: { name: "Atelier Boréal" } })[0];
  assert.equal(new URL(nameOnly.request.url).searchParams.get("departement"), "44,85");
  assert.deepEqual(investigationActions({ values: { address: ["C"], name: ["C"], identifier: "ABC123456789" } }), []);
});

test("geocode is bounded to usable position observations; not a confirmation", async () => {
  const action = investigationActions(draft)[0];
  const result = await executeInvestigation(action, undefined, async url => {
    assert.equal(new URL(url).hostname, "data.geopf.fr");
    return { ok: true, json: async () => ({ features: [
      { geometry: { coordinates: [-1.5, 47] }, properties: { label: "12 rue des Lilas", score: .9 } },
      { geometry: { coordinates: [0, 0] }, properties: { label: "Invalid" } },
      { geometry: { coordinates: [1, 200] }, properties: { label: "Invalid" } },
    ] }) };
  });
  assert.deepEqual(result, [{ address: "12 rue des Lilas", latitude: 47, longitude: -1.5 }]);
});

test("Annuaire retains site observations from matching establishments, never unrelated headquarters", async () => {
  const action = investigationActions(draft)[1];
  const result = await executeInvestigation(action, undefined, async url => {
    assert.equal(new URL(url).hostname, "recherche-entreprises.api.gouv.fr");
    return { ok: true, json: async () => ({ results: [{
      siren: "123456789", nom_raison_sociale: "Société Boréal",
      matching_etablissements: [{ siret: "12345678900012", adresse: "12 rue des Lilas", code_postal: "44000", etat_administratif: "A" }],
      siege: { siret: "12345678900013", adresse: "Siège distinct", code_postal: "75000" },
    }] }) };
  });
  assert.deepEqual(result.map(item => item.siret), ["12345678900012"]);
  assert.equal(result[0].legalName, "Société Boréal");
});

test("two sources progressively publish; late generations never publish; canceled transport need not settle", async () => {
  let settle;
  const events = [];
  const investigator = createInvestigator({ execute: action => action.source === "geocode" ?
    new Promise(resolve => { settle = resolve; }) : Promise.resolve([{ name: "Observation" }]) });
  const first = investigator.run(draft, event => events.push(event));
  await tick();
  assert(events.some(e => e.source === "annuaire" && e.state === "ok"));
  const before = events.length;
  investigator.cancel();
  await first;
  settle([{ address: "STALE" }]);
  await tick();
  assert.equal(events.length, before);
});

test("timeout and source failures do not block the other source; only successful results cached, refresh bypasses cache", async () => {
  let calls = 0;
  const investigator = createInvestigator({ timeoutMs: 20, execute: action => {
    calls++;
    return action.source === "geocode" ? Promise.resolve([{ address: "Observation" }]) : new Promise(() => {});
  } });
  const events = [];
  const publish = e => events.push(e);
  await investigator.run(draft, publish);
  assert(events.some(e => e.source === "geocode" && e.state === "ok"));
  assert(events.some(e => e.source === "annuaire" && e.state === "timeout"));
  await investigator.run(draft, publish);
  assert.equal(calls, 3);
  assert(events.some(e => e.cached === true));
  await investigator.run(draft, publish, { refresh: true });
  assert.equal(calls, 5);
  investigator.cancel({ clearCache: true });
  await investigator.run(draft, publish);
  assert.equal(calls, 7);
});

test("accepted address changes only the draft with source origin", () => {
  const entry = { fusion: false, row: { id: 1, status: "à vérifier", address: "old", name: "name", draftFields: ["address", "name"] } };
  const original = createDraft(entry);
  const updated = editDraft(original, "address", "new", "geoplateforme");
  assert.equal(original.values.address, "old");
  assert.deepEqual(draftChanges(updated), [{ field: "address", previous: "old", value: "new", origin: "geoplateforme" }]);
  assert.equal(draftChanges(editDraft(updated, "address", "another"))[0].origin, "human");
});
