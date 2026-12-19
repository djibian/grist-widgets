import test from "node:test";
import assert from "node:assert/strict";
import { createDraft, editDraft, draftDirty, draftChanges, draftVisibilityLost,
  draftConflict, draftCandidate, mayDraft } from "../dashboard-draft.js";
import { makeDashboard, STATUS } from "../dashboard-model.js";

const row = { id: 1, name: "Atelier Boréal", address: "12 rue des Lilas 44000 Nantes",
  identifier: "", legalName: "", phone: "", email: "", website: "",
  status: STATUS.PENDING, gpsConfirmed: true, latitude: 47.2, longitude: -1.55,
  fusionTarget: 0, draftFields: ["name", "address", "phone"] };
const entry = { row, fusion: false };

test("draft is isolated, blank fields editable if visible, and revert clears dirty", () => {
  const draft = createDraft(entry);
  assert.equal(draftDirty(draft), false);
  assert.equal(draft.values.phone, "");
  const changed = editDraft(draft, "name", "Nouveau nom");
  assert.equal(draft.values.name, row.name);
  assert.equal(row.name, "Atelier Boréal");
  assert.deepEqual(draftChanges(changed), [{ field: "name", previous: row.name, value: "Nouveau nom", origin: "human" }]);
  assert.equal(draftDirty(editDraft(changed, "name", row.name)), false);
  assert.equal(editDraft(changed, "email", "unknown"), changed);
  assert.equal(editDraft(changed, "status", STATUS.VALIDATED), changed);
});

test("draft cannot be opened on a refused, finalized, or locked structure", () => {
  for (const status of [STATUS.REFUSED, STATUS.DUPLICATE, ""]) {
    assert.equal(mayDraft({ ...entry, row: { ...row, status } }), false);
  }
  assert.equal(createDraft({ ...entry, fusion: true }), null);
});

test("external changes and lost visibility are distinct; draft remains unchanged", () => {
  const draft = editDraft(createDraft(entry), "address", "14 rue des Lilas 44000 Nantes");
  assert.equal(draftConflict(draft, entry), false);
  assert.equal(draftConflict(draft, { ...entry, row: { ...row, address: "16 rue des Lilas" } }), true);
  assert.equal(draftConflict(draft, { ...entry, fusion: true }), true);
  assert.equal(draftVisibilityLost(draft, { ...entry, row: { ...row, draftFields: ["name"] } }), true);
  assert.equal(draftVisibilityLost(draft, null), true);
  assert.equal(draft.values.address, "14 rue des Lilas 44000 Nantes");
});

test("local comparison reflects draft address, not a persisted change or GPS claim", () => {
  const other = { ...row, id: 2, address: "14 rue des Lilas 44000 Nantes" };
  const dashboard = makeDashboard([row, other]);
  assert.equal(dashboard.matches(1)[0].kind, "uncertain");
  const draft = editDraft(createDraft(entry), "address", other.address);
  const proposed = draftCandidate(draft, entry);
  assert.equal(proposed.gpsConfirmed, null);
  assert.equal(dashboard.matchesDraft(proposed)[0].kind, "serious");
  assert.equal(row.gpsConfirmed, true);
  assert.equal(dashboard.matches(1)[0].kind, "uncertain");
});
