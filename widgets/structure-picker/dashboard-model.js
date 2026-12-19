import { identifierParts, normalize } from "./search.js";

export const STATUS = Object.freeze({
  PENDING: "à vérifier",
  VALIDATED: "validé",
  REFUSED: "refusé",
  DUPLICATE: "doublon",
});

const statuses = new Set(Object.values(STATUS));
const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

export function usableSiteCoordinates(latitude, longitude) {
  return typeof latitude === "number" && Number.isFinite(latitude) &&
    typeof longitude === "number" && Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0);
}

const asText = (value) => typeof value === "string" ? value.trim() : "";
const idIsValid = (id) => Number.isSafeInteger(id) && id > 0;
const addressKey = (value) => asText(value).normalize("NFC").toLocaleLowerCase("fr")
  .replace(/\s+/gu, " ");

// This is an intentionally conservative preliminary detector, not a proof of
// identity. Neither a shared registration number nor coordinates prove a site.
// Exact, sufficiently precise street addresses only in this first increment.
const genericNameTokens = new Set([
  "a", "au", "aux", "de", "des", "du", "d", "la", "le", "les", "l",
  "et", "sarl", "sas", "sa", "eurl", "earl", "gaec", "association",
  "entreprise", "societe", "structure", "magasin", "restaurant", "ferme",
  "ecole", "mairie", "centre", "service", "cabinet", "garage",
  "boulangerie", "hospital", "hopital", "ehpad", "creche", "exploitation",
]);

function specificName(name) {
  return normalize(name).split(" ").some(token =>
    token.length >= 4 && /[a-z]/.test(token) && !genericNameTokens.has(token));
}

function preciseAddress(address) {
  // At least a street number and a street/lieu descriptor, followed by postal
  // code and commune. Rural addresses not matching this shape remain clues.
  return /^\d{1,5}\s*(?:bis\b|ter\b|[a-z]\b)?\s+\S.*\b\d{5}\s+\p{L}/iu.test(address);
}

function siteKey(row) {
  const name = normalize(row.name);
  const address = addressKey(row.address);
  return specificName(name) && preciseAddress(address) ? JSON.stringify([name, address]) : null;
}

function isOrdinary(row) {
  return row.status !== STATUS.DUPLICATE && !isAbsorbing(row);
}

function isAbsorbing(row) {
  return idIsValid(row.fusionTarget) && row.fusionTarget !== row.id;
}

export function gpsState(row) {
  if (row.latitude === undefined || row.longitude === undefined) return "unknown";
  if (!usableSiteCoordinates(row.latitude, row.longitude)) return "missing";
  // Grist's native Bool is authoritative; never infer confirmation from
  // coordinates alone or coerce a missing/censored value to false.
  if (row.gpsConfirmed === true) return "confirmed";
  if (row.gpsConfirmed === false) return "unconfirmed";
  return "unknown";
}

export function preliminaryMatch(left, right) {
  if (left.id === right.id || !isOrdinary(left) || !isOrdinary(right)) return null;
  if (left.status === STATUS.VALIDATED && right.status === STATUS.VALIDATED) return null;
  if (left.status === STATUS.REFUSED && right.status === STATUS.REFUSED) return null;
  const name = normalize(left.name);
  const sameName = name !== "" && name === normalize(right.name);
  const address = addressKey(left.address);
  const sameAddress = address !== "" && address === addressKey(right.address);
  const identifier = identifierParts(left.identifier).identifier;
  const sameIdentifier = identifier !== "" && identifier === identifierParts(right.identifier).identifier;
  if (!sameName && !sameAddress && !sameIdentifier) return null;
  const differentConfirmedPositions = gpsState(left) === "confirmed" &&
    gpsState(right) === "confirmed" &&
    (left.latitude !== right.latitude || left.longitude !== right.longitude);
  const serious = !differentConfirmedPositions && siteKey(left) !== null && siteKey(left) === siteKey(right);
  if (left.status === STATUS.REFUSED || right.status === STATUS.REFUSED) {
    return { kind: "refused", reason: "Ressemblance avec une fiche refusée (non bloquante)" };
  }
  if (serious) return { kind: "serious", reason: "Même nom spécifique et même adresse précise" };
  return { kind: "uncertain", reason: sameIdentifier ? "Immatriculation commune : lieu à distinguer"
    : sameAddress ? "Adresse commune : lieu à distinguer" : "Nom identique : lieu à distinguer" };
}

function matchesFor(row, rows) {
  return rows.flatMap(candidate => {
    const match = preliminaryMatch(row, candidate);
    return match ? [{ id: candidate.id, ...match }] : [];
  }).sort((a, b) => a.id - b.id);
}

// Do not use partial/filtered Grist views to claim absence of stages.
// Positive, authorized scope evidence may be provided by a future reader.
// "none" is only accepted alongside qualified completeness.
function stageState(row, scope, personalMode) {
  const evidence = scope?.byStructure?.get(row.id);
  if (evidence === "own" || evidence === "other") return row.hasStages === false ? "unknown" : evidence;
  // Positive-only native signal: other values (including censorship) do not
  // establish a negative personal relation. Global presence must agree.
  if (personalMode === true && row.ownStage === true) return row.hasStages === true ? "own" : "unknown";
  // A native aggregate on this structure is independent of the filtered view.
  // It conveys presence, not the identity or class of a pupil or teacher.
  if (row.hasStages === true) return "associated";
  if (row.hasStages === false) return "none";
  return scope?.complete === true && (evidence === "none" || evidence === undefined)
    ? "none" : "unknown";
}

const priority = (entry) => entry.fusion ? 0
  : entry.stage === "own" ? 1
  : (entry.stage === "other" || entry.stage === "associated") ? 2
  : entry.alerts.includes("serious") ? 3 : 4;

const anomalyRank = (entry) => entry.alerts.includes("serious") ? 0
  : entry.alerts.includes("gps") ? 1 : entry.alerts.includes("status") ? 2 : 3;

const sortEntries = (a, b) => priority(a) - priority(b) ||
  anomalyRank(a) - anomalyRank(b) ||
  collator.compare(a.row.name, b.row.name) || a.row.id - b.row.id;

export function makeDashboard(rows, { stageScope = null, personalMode = false } = {}) {
  const byId = new Map();
  for (const row of rows) {
    if (!idIsValid(row.id) || byId.has(row.id)) throw new Error("Identifiants de structures invalides ou dupliqués.");
    byId.set(row.id, row);
  }
  const ordinary = rows.filter(isOrdinary);
  const bySite = new Map();
  for (const row of ordinary) {
    const key = siteKey(row);
    if (!key || row.status === STATUS.REFUSED) continue;
    if (!bySite.has(key)) bySite.set(key, []);
    bySite.get(key).push(row);
  }
  const groups = new Map();
  let unresolvedFusion = false;
  for (const row of rows) {
    if (row.fusionTarget == null || row.fusionTarget === 0) continue;
    const target = byId.get(row.fusionTarget);
    if (!target || target.fusionTarget !== target.id || target.status === STATUS.DUPLICATE) {
      unresolvedFusion = true;
      continue;
    }
    if (!groups.has(target.id)) groups.set(target.id, new Set());
    if (row.id !== target.id) groups.get(target.id).add(row.id);
  }

  const entries = ordinary.map(row => {
    const gps = gpsState(row);
    const stage = stageState(row, stageScope, personalMode);
    const peers = bySite.get(siteKey(row)) ?? [];
    const serious = peers.some(peer => preliminaryMatch(row, peer)?.kind === "serious");
    const alerts = [
      ...(serious ? ["serious"] : []),
      ...(gps !== "confirmed" ? ["gps"] : []),
      ...(!statuses.has(row.status) ? ["status"] : []),
      ...(row.status === STATUS.PENDING ? ["pending"] : []),
    ];
    const fusion = groups.has(row.id);
    return { row, stage, gps, alerts, fusion,
      fusionSources: [...(groups.get(row.id) ?? [])].sort((a, b) => a - b),
      work: fusion || (row.status !== STATUS.REFUSED &&
        (serious || gps !== "confirmed" || !statuses.has(row.status) || row.status === STATUS.PENDING)),
    };
  }).sort(sortEntries);

  return {
    entries,
    unresolvedFusion,
    // These flags describe visibility, not inferred permissions or counts.
    stageScopeKnown: stageScope?.complete === true,
    ownStageEvidenceAvailable: personalMode === true && rows.some(row => row.ownStage === true && row.hasStages === true),
    stageEvidenceAvailable: rows.length > 0 && rows.every(row => typeof row.hasStages === "boolean"),
    confirmationAvailable: rows.length > 0 && rows.every(row => typeof row.gpsConfirmed === "boolean"),
    fusionAvailable: rows.length > 0 && rows.every(row => row.fusionTarget === 0 || idIsValid(row.fusionTarget)),
    matches: (id) => byId.has(id) ? matchesFor(byId.get(id), ordinary) : [],
    matchesDraft: row => byId.has(row.id) ? matchesFor(row, ordinary) : [],
  };
}

export function filterDashboard(dashboard, { query = "", filter = "work" } = {}) {
  const term = normalize(query);
  const tokens = term.split(" ").filter(Boolean);
  return dashboard.entries.filter(entry => {
    const row = entry.row;
    const haystack = normalize([row.name, row.address, row.identifier, row.legalName].join(" "));
    if (tokens.length && !tokens.every(token => haystack.includes(token))) return false;
    switch (filter) {
      case "work": return tokens.length > 0 || entry.work;
      case "all": return true;
      case "pending": return row.status === STATUS.PENDING;
      case "own-stages": return entry.stage === "own";
      case "with-stages": return ["own", "other", "associated"].includes(entry.stage);
      case "without-stages": return entry.stage === "none";
      case "gps": return row.status !== STATUS.REFUSED && entry.alerts.includes("gps");
      case "serious": return entry.alerts.includes("serious");
      case "fusion": return entry.fusion;
      case "refused": return row.status === STATUS.REFUSED;
      default: return false;
    }
  });
}

