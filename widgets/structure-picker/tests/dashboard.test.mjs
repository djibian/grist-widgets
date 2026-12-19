import test from "node:test";
import assert from "node:assert/strict";
import { STATUS, filterDashboard, gpsState, makeDashboard, preliminaryMatch, usableSiteCoordinates } from "../dashboard-model.js";
import { projectDashboardRecords } from "../dashboard-reader.js";

const row = (id, patch = {}) => ({
  id, name: "Atelier Boréal", address: "12 rue des Lilas 44000 Nantes",
  status: STATUS.PENDING, identifier: "", legalName: "",
  latitude: 47.2, longitude: -1.55, gpsConfirmed: true, fusionTarget: 0,
  ...patch,
});
const ids = entries => entries.map(entry => entry.row.id);

test("GPS coordinates are finite numbers, bounded, and not the null island", () => {
  for (const [lat, lon] of [[0, 0], [null, 1], [true, 1], ["47", 1], [Infinity, 2], [91, 2], [1, -181]]) {
    assert.equal(usableSiteCoordinates(lat, lon), false);
  }
  assert.equal(usableSiteCoordinates(0, 2), true);
  assert.equal(usableSiteCoordinates(90, -180), true);
  assert.equal(gpsState(row(1)), "confirmed");
  assert.equal(gpsState(row(1, { gpsConfirmed: false })), "unconfirmed");
  assert.equal(gpsState(row(1, { gpsConfirmed: null })), "unknown");
  assert.equal(gpsState(row(1, { latitude: undefined })), "unknown");
  assert.equal(gpsState(row(1, { latitude: 0, longitude: 0 })), "missing");
});

test("serious preliminary match requires a specific name and precise common address", () => {
  assert.equal(preliminaryMatch(row(1), row(2)).kind, "serious");
  assert.equal(preliminaryMatch(row(1), row(2, { name: "Atelier Boreal", address: "12 RUE DES LILAS 44000 NANTES" })).kind, "serious");
  assert.equal(preliminaryMatch(row(1, { name: "Ferme" }), row(2, { name: "Ferme" })).kind, "uncertain");
  assert.equal(preliminaryMatch(row(1, { address: "44000 Nantes" }), row(2, { address: "44000 Nantes" })).kind, "uncertain");
  assert.equal(preliminaryMatch(row(1), row(2, { latitude: 44.1 })).kind, "uncertain");
  assert.equal(preliminaryMatch(row(1), row(2, { address: "14 rue des Lilas 44000 Nantes" })).kind, "uncertain");
});

test("common SIRET and co-location cannot decide physical identity; refusal is nonblocking", () => {
  const a = row(1, { identifier: "123 456 789 00012" });
  const b = row(2, { name: "Entreprise différente", address: "3 rue Bleue 85000 La Roche-sur-Yon", identifier: "12345678900012" });
  assert.equal(preliminaryMatch(a, b).kind, "uncertain");
  assert.equal(preliminaryMatch(a, row(3, { name: "Entreprise différente" })).kind, "uncertain");
  assert.equal(preliminaryMatch(a, row(4, { status: STATUS.REFUSED })).kind, "refused");
  assert.equal(preliminaryMatch(a, row(5, { status: STATUS.DUPLICATE })), null);
  assert.equal(preliminaryMatch(a, row(6, { fusionTarget: 7 })), null);
  assert.equal(preliminaryMatch(row(1, { status: STATUS.VALIDATED }), row(2, { status: STATUS.VALIDATED })), null);
});

test("priority: one fusion group, own stage, other stage, preliminary serious, other", () => {
  const rows = [
    row(1, { name: "Fusion cible", fusionTarget: 1, status: STATUS.VALIDATED }),
    row(2, { name: "Fusion source", fusionTarget: 1 }),
    row(3, { name: "Zèbre" }),
    row(4, { name: "Abeille" }),
    row(5),
    row(6),
    row(7, { name: "Autre" }),
    row(8, { status: STATUS.DUPLICATE }),
    row(9, { status: STATUS.REFUSED }),
    row(10, { name: "Ruche", status: STATUS.VALIDATED, gpsConfirmed: false }),
    row(11, { name: "Chêne", status: STATUS.VALIDATED }),
  ];
  const d = makeDashboard(rows, { stageScope: { complete: true, byStructure: new Map([[3, "own"], [4, "other"]]) } });
  assert.deepEqual(ids(filterDashboard(d)), [1, 3, 4, 5, 6, 10, 7]);
  assert.deepEqual(d.entries.find(entry => entry.row.id === 1).fusionSources, [2]);
  assert(!ids(d.entries).includes(2));
  assert(!ids(d.entries).includes(8));
  assert(d.entries.find(entry => entry.row.id === 10).alerts.includes("gps"));
  assert.equal(d.entries.find(entry => entry.row.id === 11).work, false);
});

test("partial visibility is never interpreted as no stage or no fusion", () => {
  const d = makeDashboard([row(1, { fusionTarget: 999 }), row(2, { fusionTarget: null, gpsConfirmed: null })]);
  assert.equal(d.unresolvedFusion, true);
  assert.equal(d.stageScopeKnown, false);
  assert.equal(d.fusionAvailable, false);
  assert.equal(d.confirmationAvailable, false);
  assert.equal(d.entries[0].stage, "unknown");
  assert.deepEqual(ids(d.entries), [2]);
  const partial = makeDashboard([row(3)], { stageScope: { complete: false, byStructure: new Map([[3, "none"]]) } });
  assert.equal(partial.entries[0].stage, "unknown");
});

test("search is independent from ordinary work; refusal accessible and duplicate excluded", () => {
  const d = makeDashboard([
    row(1, { status: STATUS.REFUSED }),
    row(2, { status: STATUS.DUPLICATE }),
    row(3, { name: "École des Tilleuls", status: STATUS.VALIDATED }),
    row(4, { name: "École des Tilleuls", status: STATUS.VALIDATED }),
  ]);
  assert.deepEqual(ids(filterDashboard(d)), []);
  assert.deepEqual(ids(filterDashboard(d, { query: "boreal nantes" })), [1]);
  assert.deepEqual(ids(filterDashboard(d, { query: "ecole" })), [3, 4]);
  assert.deepEqual(ids(filterDashboard(d, { filter: "refused" })), [1]);
  assert.deepEqual(d.matches(3).filter(match => match.id === 4), []);
});

test("projection does not carry unauthorized or irrelevant data and preserves unknowns", () => {
  const mappings = { Nom_usuel: "N", Adresse: "A", Statut: "S", Latitude: "Lat", GPS_Confirme: "G" };
  const [projected] = projectDashboardRecords([{
    id: 5, N: "Lieu", A: ["C"], S: "validé", Lat: 47, G: ["C"], secret: "never retain", Longitude: 2,
  }], mappings);
  assert.deepEqual(projected, {
    id: 5, name: "Lieu", address: "", status: STATUS.VALIDATED, identifier: "", legalName: "",
    latitude: 47, longitude: undefined, gpsConfirmed: null, fusionTarget: null,
    hasStages: null, ownStage: null, phone: "", email: "", website: "", draftFields: ["name"],
  });
  assert.equal(gpsState(projected), "unknown");
  assert.equal(Object.hasOwn(projected, "secret"), false);
  assert.throws(() => projectDashboardRecords([], {}), /Associez/);
  assert.throws(() => projectDashboardRecords([], { ...mappings, Adresse: "N" }), /distincte/);
  assert.throws(() => makeDashboard([row(1), row(1)]), /dupliqués/);
});

test("sorting is deterministic independent of input order and list has unique ids", () => {
  const rows = [row(3), row(1), row(2)];
  const actual = ids(filterDashboard(makeDashboard(rows)));
  assert.deepEqual(actual, [1, 2, 3]);
  assert.deepEqual(ids(filterDashboard(makeDashboard([...rows].reverse()))), actual);
});


test("native aggregate sorts associated structures first without inventing personal class", () => {
  const d = makeDashboard([
    row(1, { name: "Abeille", hasStages: false }),
    row(2, { name: "Zèbre", hasStages: true }),
    row(3, { name: "Bambou", hasStages: null }),
  ]);
  assert.deepEqual(ids(filterDashboard(d)), [2, 1, 3]);
  assert.equal(d.entries[0].stage, "associated");
  assert.deepEqual(ids(filterDashboard(d, { filter: "with-stages" })), [2]);
  assert.deepEqual(ids(filterDashboard(d, { filter: "without-stages" })), [1]);
  assert.equal(d.stageEvidenceAvailable, false);
  assert.equal(d.stageScopeKnown, false);
});

test("mapped native aggregate is strictly boolean; only expected typed fusion refs are used", () => {
  const mappings = { Nom_usuel: "N", Adresse: "A", Statut: "S", A_des_stages: "H", Fusion_vers: "F", Telephone: "T" };
  const common = { N: "Lieu", A: "", S: "à vérifier" };
  const [yes, no, unknown] = projectDashboardRecords([
    { ...common, id: 1, H: true, F: ["R", "Structures_de_stage", 0], T: "" },
    { ...common, id: 2, H: false, F: ["R", "Structures_de_stage", 2], T: ["C"] },
    { ...common, id: 3, H: 1, F: ["R", "Enseignants", 2] },
  ], mappings);
  assert.equal(yes.hasStages, true);
  assert.equal(no.hasStages, false);
  assert.equal(unknown.hasStages, null);
  assert.equal(yes.fusionTarget, 0);
  assert.equal(no.fusionTarget, 2);
  assert.equal(unknown.fusionTarget, null);
  assert(yes.draftFields.includes("phone"));
  assert(!no.draftFields.includes("phone"));
  assert(!unknown.draftFields.includes("phone"));
});

test("personal stage evidence is positive-only with global presence and survives partial visibility safely", () => {
  const mappings = { Nom_usuel: "N", Adresse: "A", Statut: "S", A_des_stages: "H", Stage_de_ma_classe: "Stage_de_ma_classe" };
  const names = ["Zèbre", "Abeille", "Bambou", "Chêne", "Dahlia", "Érable"];
  const records = [[true, true], [true, ["C"]], [true, false], [false, true], [null, true], [true, 1]]
    .map(([H, M], i) => ({ id: i + 1, N: names[i], A: "", S: "à vérifier", H, Stage_de_ma_classe: M }));
  const rows = projectDashboardRecords(records, mappings);
  assert.deepEqual(rows.map(row => row.ownStage), [true, null, null, true, true, null]);
  const d = makeDashboard(rows, { personalMode: true });
  assert.equal(d.entries[0].row.id, 1);
  assert.deepEqual(ids(filterDashboard(d, { filter: "own-stages" })), [1]);
  assert.equal(d.entries.find(entry => entry.row.id === 2).stage, "associated");
  assert.equal(d.entries.find(entry => entry.row.id === 4).stage, "unknown");
  assert.equal(d.entries.find(entry => entry.row.id === 5).stage, "unknown");
  assert.equal(d.ownStageEvidenceAvailable, true);
  const global = makeDashboard(rows);
  assert.equal(global.ownStageEvidenceAvailable, false);
  assert.deepEqual(ids(filterDashboard(global, { filter: "own-stages" })), []);
  assert.equal(global.entries.find(entry => entry.row.id === 1).stage, "associated");
  assert.equal(makeDashboard(projectDashboardRecords(records, { ...mappings, Stage_de_ma_classe: undefined })).ownStageEvidenceAvailable, false);
  assert.equal(makeDashboard(projectDashboardRecords(records.map(record => ({ ...record, Wrong: true })), { ...mappings, Stage_de_ma_classe: "Wrong" })).ownStageEvidenceAvailable, false);
});
