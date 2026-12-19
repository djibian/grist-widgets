import { STATUS } from "./dashboard-model.js";

export const TEXT_FIELDS = Object.freeze([
  ["name", "Nom usuel"],
  ["address", "Adresse"],
  ["identifier", "Immatriculation"],
  ["legalName", "Raison sociale"],
  ["phone", "Téléphone"],
  ["email", "Courriel"],
  ["website", "Site web"],
]);

const knownFields = new Set(TEXT_FIELDS.map(([key]) => key));
const comparisonKeys = ["status", "latitude", "longitude", "gpsConfirmed", "fusionTarget"];

export function mayDraft(entry) {
  return !!entry && !entry.fusion &&
    (entry.row.status === STATUS.PENDING || entry.row.status === STATUS.VALIDATED) &&
    Array.isArray(entry.row.draftFields) && entry.row.draftFields.length > 0;
}

export function createDraft(entry) {
  if (!mayDraft(entry)) return null;
  const row = entry.row;
  const keys = row.draftFields.filter(key => knownFields.has(key) && typeof row[key] === "string");
  return {
    id: row.id,
    fields: keys,
    base: Object.fromEntries([...keys, ...comparisonKeys].map(key => [key, row[key]])),
    values: Object.fromEntries(keys.map(key => [key, row[key]])),
    origins: {},
  };
}

export function editDraft(draft, field, value, origin = "human") {
  if (!draft || !draft.fields.includes(field) || typeof value !== "string") return draft;
  if (!["human", "geoplateforme", "annuaire"].includes(origin)) return draft;
  return { ...draft, values: { ...draft.values, [field]: value }, origins: { ...draft.origins, [field]: origin } };
}

export function draftChanges(draft) {
  if (!draft) return [];
  return draft.fields.filter(key => draft.values[key] !== draft.base[key]).map(key => ({
    field: key, previous: draft.base[key], value: draft.values[key], origin: draft.origins?.[key] ?? "human",
  }));
}

export function draftDirty(draft) { return draftChanges(draft).length > 0; }

// Only compare values from the original visible projection, never treat state
// from a new/censored projection as a valid replacement for the user's work.
export function draftVisibilityLost(draft, entry) {
  return !!draft && (!entry || entry.row.id !== draft.id ||
    !Array.isArray(entry.row.draftFields) ||
    draft.fields.some(field => !entry.row.draftFields.includes(field)));
}

export function draftConflict(draft, entry) {
  if (!draft || !entry || draftVisibilityLost(draft, entry)) return true;
  return !mayDraft(entry) || [...draft.fields, ...comparisonKeys]
    .some(field => entry.row[field] !== draft.base[field]);
}

export function draftCandidate(draft, entry) {
  if (!draft || !entry || draftVisibilityLost(draft, entry)) return null;
  // Re-evaluate the *proposed* identity. A changed address does not inherit
  // the existing GPS confirmation. This does not change the native Bool.
  return {
    ...entry.row,
    ...draft.values,
    ...(draft.fields.includes("address") && draft.values.address !== draft.base.address
      ? { gpsConfirmed: null } : {}),
  };
}
