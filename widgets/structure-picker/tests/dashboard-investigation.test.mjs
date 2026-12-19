import test from "node:test";
import assert from "node:assert/strict";
import { createInvestigator, executeInvestigation, investigationActions, nextInvestigationAction, investigationQuestion, mergeSiteObservations } from "../dashboard-investigation.js";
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

const site = (siret, postal, address, name = "Atelier Boréal") => ({
  siret, name, legalName: name, address, codePostal: postal,
  commune: postal === "44000" ? "Nantes" : "La Roche-sur-Yon",
});

test("successful insufficient searches widen postal → department → national but never exact identifiers", () => {
  const first = investigationActions(draft)[1];
  const department = nextInvestigationAction(draft, first, []);
  assert.equal(department.phase, "department");
  assert.equal(new URL(department.request.url).searchParams.get("departement"), "44");
  assert.equal(new URL(department.request.url).searchParams.get("code_postal"), null);
  const national = nextInvestigationAction(draft, department, []);
  assert.equal(national.phase, "national");
  assert.equal(new URL(national.request.url).searchParams.get("departement"), null);
  assert.equal(nextInvestigationAction(draft, national, []), null);
  const exact = investigationActions({ values: { ...draft.values, identifier: "12345678900012" } })[1];
  assert.equal(nextInvestigationAction(draft, exact, []), null);
  const match = site("12345678900012", "44000", "12 rue des Lilas 44000 Nantes");
  assert.equal(nextInvestigationAction(draft, first, [match]), null);
  assert.equal(nextInvestigationAction(draft, first, [match], { forceNational: true }).phase, "national");
  const wrongPostal = site("12345678900012", "85000", "12 rue des Lilas 85000 La Roche-sur-Yon");
  assert.equal(nextInvestigationAction(draft, first, [wrongPostal]).phase, "department");
});

test("progressive widening preserves first observations, max three distinct Annuaire requests, no identity decision", async () => {
  const seen = [], events = [];
  const firstSite = site("12345678900012", "85000", "1 chemin 85000 La Roche-sur-Yon");
  const sameRegistrationDifferentSite = site("12345678900012", "85000", "12 rue B 85000 La Roche-sur-Yon");
  const investigator = createInvestigator({ execute: async action => {
    if (action.source === "geocode") return [];
    seen.push(action.phase);
    return action.phase === "postal" ? [firstSite] : action.phase === "department" ? [sameRegistrationDifferentSite] : [firstSite];
  } });
  await investigator.run(draft, event => events.push(event));
  assert.deepEqual(seen, ["postal", "department", "national"]);
  const results = events.filter(event => event.source === "annuaire");
  assert.equal(results[0].expanding, true);
  assert.equal(results.at(-1).expanding, false);
  assert.equal(results.at(-1).items.length, 2);
  assert.deepEqual(results.at(-1).phases, seen);
  assert.equal(mergeSiteObservations([firstSite], [sameRegistrationDifferentSite, firstSite]).length, 2);
  assert.equal(events.at(-1).question.kind, "postal");
});

test("source failure during widening preserves prior results and does not trigger a misleading question or further request", async () => {
  const events = [], seen = [];
  const firstSite = site("12345678900012", "85000", "1 chemin 85000 La Roche-sur-Yon");
  const investigator = createInvestigator({ execute: async action => {
    if (action.source === "geocode") return [];
    seen.push(action.phase);
    if (action.phase !== "postal") throw Error("Source unavailable");
    return [firstSite];
  } });
  await investigator.run(draft, event => events.push(event));
  assert.deepEqual(seen, ["postal", "department"]);
  const result = events.filter(event => event.source === "annuaire").at(-1);
  assert.equal(result.state, "ok");
  assert.equal(result.partial, true);
  assert.deepEqual(result.items, [firstSite]);
  assert.equal(events.at(-1).question, null);
});

test("questions discriminate different postal codes, do not repeat after a human hint, and cannot rewrite the draft", () => {
  const original = { values: { name: "Atelier Boréal", address: "" } };
  const observations = [
    site("12345678900012", "44000", "3 rue 44000 Nantes"),
    site("98765432100012", "85000", "2 rue 85000 La Roche-sur-Yon"),
  ];
  const result = { state: "ok", items: observations, phases: ["local"] };
  const question = investigationQuestion(original, result);
  assert.equal(question.kind, "postal");
  assert.deepEqual(question.options.map(option => option.postal), ["44000", "85000"]);
  const hint = { postal: "85000" };
  assert.equal(investigationQuestion(original, result, hint), null);
  const action = investigationActions(original, { hint })[0];
  assert.equal(new URL(action.request.url).searchParams.get("code_postal"), "85000");
  assert.equal(original.values.address, "");
  const samePostal = { ...result, items: [observations[0], { ...observations[1], codePostal: "44000" }] };
  assert.equal(investigationQuestion(original, samePostal), null);
  const invalidHint = investigationActions(original, { hint: { postal: "PRIVATE" } })[0];
  assert(!invalidHint.request.url.includes("PRIVATE"));
});

test("exact identifier without result asks before changing search method, preserving typed identifier", () => {
  const original = { values: { name: "Atelier Boréal", identifier: "123 456 789 00012" } };
  const result = { state: "ok", items: [], phases: ["identifier"] };
  assert.equal(investigationQuestion(original, result).kind, "identifier");
  assert.equal(investigationQuestion(original, { ...result, state: "unavailable" }), null);
  const named = investigationActions(original, { hint: { ignoreIdentifier: true } })[0];
  assert.equal(new URL(named.request.url).searchParams.get("q"), "Atelier Boréal");
  assert.equal(original.values.identifier, "123 456 789 00012");
});

test("matching establishments with same SIRET at distinct published locations are not collapsed by the new adapter", async () => {
  const action = investigationActions(draft)[1];
  const result = await executeInvestigation(action, undefined, async () => ({
    ok: true, json: async () => ({ results: [{
      siren: "123456789", nom_raison_sociale: "Atelier Boréal",
      matching_etablissements: [
        { siret: "12345678900012", adresse: "12 rue A 44000 Nantes", code_postal: "44000", etat_administratif: "A" },
        { siret: "12345678900012", adresse: "14 rue B 44000 Nantes", code_postal: "44000", etat_administratif: "A" },
      ],
    }] }),
  }));
  assert.equal(result.length, 2);
});

test("retaining legal information keeps source provenance and does not copy other fields", () => {
  const entry = { fusion: false, row: { id: 2, status: "à vérifier", address: "old", name: "name", identifier: "", legalName: "old name", draftFields: ["address", "name", "identifier", "legalName"] } };
  const original = createDraft(entry);
  const updated = editDraft(original, "legalName", "new name", "annuaire");
  assert.equal(updated.values.identifier, "");
  assert.equal(updated.values.address, "old");
  assert.deepEqual(draftChanges(updated), [{ field: "legalName", previous: "old name", value: "new name", origin: "annuaire" }]);
});

test("a late expansion from an abandoned search cannot publish or start another action", async () => {
  const events = [], calls = [];
  let release;
  const investigator = createInvestigator({ execute: async action => {
    if (action.source === "geocode") return [];
    calls.push(action.phase);
    if (action.phase === "postal") return [];
    return new Promise(resolve => { release = resolve; });
  } });
  const running = investigator.run(draft, event => events.push(event));
  await tick();
  assert.deepEqual(calls, ["postal", "department"]);
  const count = events.length;
  investigator.cancel();
  await running;
  release([]);
  await tick();
  assert.equal(events.length, count);
  assert.deepEqual(calls, ["postal", "department"]);
});

test("when two department-level postal codes discriminate plausible sites, ask before searching nationally", async () => {
  const events = [], phases = [];
  const investigator = createInvestigator({ execute: async action => {
    if (action.source === "geocode") return [];
    phases.push(action.phase);
    return action.phase === "postal" ? [] : [
      site("12345678900012", "44100", "3 rue 44100 Nantes"),
      site("98765432100012", "44200", "4 rue 44200 Nantes"),
    ];
  } });
  await investigator.run(draft, event => events.push(event));
  assert.deepEqual(phases, ["postal", "department"]);
  assert.equal(events.at(-1).question.kind, "postal");
  assert.deepEqual(events.at(-1).question.options.map(option => option.postal), ["44100", "44200"]);
});

test("phase budget is cumulative: no new request starts after budget expiry", async () => {
  let clock = 0, calls = 0;
  const events = [];
  const investigator = createInvestigator({ now: () => clock, timeoutMs: 20, execute: async () => {
    calls++;
    clock += 25;
    return [];
  } });
  await investigator.run({ values: { name: "Atelier Boréal" } }, event => events.push(event));
  assert.equal(calls, 1);
  const last = events.filter(event => event.source === "annuaire").at(-1);
  assert.equal(last.partial, true);
  assert.equal(last.failure, "timeout");
});
