import { boundedSource } from "./bounded-source.js";
import { geocodeAddress } from "./geocode.js";
import { fetchOfficialRequest } from "./enterprise-client.js";
import { DEPARTMENT_CATALOG, getActiveDepartments, departmentFromPostalCode } from "./departments.js";
import { buildOfficialIdentifierSearchRequest, buildOfficialTextSearchRequest,
  extractLocationFromAddress, identifierParts, normalize } from "./search.js";
import { usableSiteCoordinates } from "./dashboard-model.js";

const ALL_DEPARTMENTS = DEPARTMENT_CATALOG.map(item => item.code);
const clean = value => typeof value === "string" ? value.trim() : "";
const MAX_TEXT = 250;
const postalCode = value => /^\d{5}$/.test(clean(value)) ? clean(value) : "";
const queryName = draft => {
  const name = clean(draft?.values?.name);
  return normalize(name).length >= 3 && name.length <= MAX_TEXT ? name : "";
};
const exactIdentifier = draft => {
  const identifier = clean(draft?.values?.identifier);
  return /^[0-9\s-]+$/.test(identifier) ? identifierParts(identifier) : null;
};
const draftPostal = draft => extractLocationFromAddress(clean(draft?.values?.address)).codePostal;

function annuaireAction(request, { nationwide, departments, phase }) {
  if (!request) return null;
  const url = new URL(request.url);
  if (nationwide) url.searchParams.delete("departement");
  const actual = { ...request, url: url.toString(), cacheKey: url.toString() };
  return { source: "annuaire", request: actual, departments: nationwide ? ALL_DEPARTMENTS : departments,
    phase, key: JSON.stringify(["annuaire", actual.url]) };
}

function textAction(name, phase, { postal = "", departments = getActiveDepartments() } = {}) {
  const nationwide = phase === "postal" || phase === "national";
  return annuaireAction(buildOfficialTextSearchRequest(name, {
    codePostal: postal, departments: nationwide ? ALL_DEPARTMENTS : departments,
    perPage: phase === "national" ? 10 : 5, matchingLimit: phase === "national" ? 10 : 5,
  }), { nationwide, departments, phase });
}

// Only query public structure identity/location; contact fields, Grist row IDs,
// pupil/teacher/class data and UI metadata never enter a request.
// A human search hint is not a modification of the draft.
export function investigationActions(draft, { hint = {} } = {}) {
  const address = clean(draft?.values?.address), name = queryName(draft);
  const actions = [];
  if (address.length >= 5 && address.length <= MAX_TEXT) {
    actions.push({ source: "geocode", key: JSON.stringify(["geocode", address]), address });
  }
  const exact = hint.ignoreIdentifier === true ? null : exactIdentifier(draft);
  if (exact?.siren) {
    actions.push(annuaireAction(buildOfficialIdentifierSearchRequest(exact.identifier, {
      departments: ALL_DEPARTMENTS, perPage: 5, matchingLimit: 5,
    }), { nationwide: true, phase: "identifier" }));
  } else if (name) {
    const postal = postalCode(hint.postal) || draftPostal(draft);
    actions.push(textAction(name, postal ? "postal" : "local", { postal }));
  }
  return actions;
}

export async function executeInvestigation(action, signal, fetchImpl = fetch) {
  if (action.source === "geocode") {
    const matches = await boundedSource("geoplateforme", child =>
      geocodeAddress(action.address, { signal: child, limit: 5, fetchImpl }), { signal, timeoutMs: 6500 });
    return matches.filter(item => usableSiteCoordinates(item.latitude, item.longitude))
      .map(item => ({ address: item.adresse, latitude: item.latitude, longitude: item.longitude }));
  }
  const result = await fetchOfficialRequest(action.request, {
    signal, fetchImpl, departments: action.departments, cacheTtlMs: 0,
    useSnapshot: false, allowSiegeFallback: false, preserveSiteVariants: true, limit: 12, timeoutMs: 10000,
  });
  return result.items.filter(item => /^\d{14}$/.test(item.siret) &&
    (!action.request.identifier || item.siret.startsWith(action.request.identifier)))
    .map(item => ({ name: item.nomCommercial, legalName: item.raisonSociale,
      aliases: item.aliases, address: item.adresse, siret: item.siret, siren: item.siren,
      codePostal: item.codePostal, commune: item.commune }));
}

function sitePostal(item) {
  return postalCode(item.codePostal) || extractLocationFromAddress(item.address).codePostal;
}
function siteCommune(item) {
  return clean(item.commune) || extractLocationFromAddress(item.address).commune;
}

// A lexical match is an indication for search planning, not a proof of
// identity. No aggregate score is used to decide whether two sites are equal.
function relevantName(name, item) {
  const target = normalize(name);
  if (!target) return false;
  return [item.name, item.legalName, ...(Array.isArray(item.aliases) ? item.aliases : [])].some(value => {
    const candidate = normalize(value);
    return candidate === target || (target.length >= 5 && (" " + candidate + " ").includes(" " + target + " "));
  });
}
function usefulLeads(draft, items, hint = {}) {
  const name = queryName(draft), postal = postalCode(hint.postal) || draftPostal(draft);
  return items.filter(item => relevantName(name, item) && (!postal || sitePostal(item) === postal));
}

// Widen only a successful, insufficient *name* search, not an unavailable
// source or an exact identifier. Each successive scope is distinct.
export function nextInvestigationAction(draft, action, items, { hint = {}, forceNational = false } = {}) {
  if (action?.source !== "annuaire" || !queryName(draft) || action.phase === "identifier" || action.phase === "national") return null;
  if (!forceNational && usefulLeads(draft, items, hint).length) return null;
  // At department scope, two different plausible postal codes are already
  // a discriminating question; a wider query adds noise before that answer.
  if (!forceNational && action.phase === "department" &&
      new Set(items.filter(item => relevantName(queryName(draft), item)).map(sitePostal).filter(Boolean)).size > 1) return null;
  if (action.phase === "postal" && !forceNational) {
    const department = departmentFromPostalCode(action.request.codePostal);
    if (department) return textAction(queryName(draft), "department", { departments: [department] });
  }
  return textAction(queryName(draft), "national");
}

// Same SIRET alone never erases a different observed location.
export function mergeSiteObservations(previous, incoming) {
  const bySite = new Map();
  for (const item of [...previous, ...incoming]) {
    const key = JSON.stringify([item.siret, normalize(item.address), sitePostal(item), normalize(siteCommune(item))]);
    if (!bySite.has(key)) bySite.set(key, item);
  }
  return [...bySite.values()];
}

function orderedSites(draft, items, hint) {
  const postal = postalCode(hint.postal) || draftPostal(draft);
  return [...items].sort((a, b) =>
    Number(!!postal && sitePostal(b) === postal) - Number(!!postal && sitePostal(a) === postal) ||
    Number(relevantName(queryName(draft), b)) - Number(relevantName(queryName(draft), a)));
}

// Questions are proposed only when they would change a subsequent search.
// The postal code is an explicit human clue, not a certified address.
export function investigationQuestion(draft, result, hint = {}) {
  if (!result || result.state !== "ok" || result.partial) return null;
  const exact = exactIdentifier(draft);
  const name = queryName(draft);
  const key = JSON.stringify([normalize(name), draftPostal(draft), exact?.identifier || "", postalCode(hint.postal), hint.ignoreIdentifier === true]);
  if (result.phases.includes("identifier")) {
    if (!result.items.length && name && !hint.ignoreIdentifier)
      return { kind: "identifier", key: "identifier:" + key, text: "Aucun établissement actif ne ressort de cette recherche par immatriculation. Souhaitez-vous essayer le nom, sans modifier l’immatriculation saisie ?" };
    return null;
  }
  if (!name || hint.postal) return null;
  const postal = draftPostal(draft);
  const candidates = result.items.filter(item => relevantName(name, item));
  const options = new Map();
  for (const item of candidates) {
    const code = sitePostal(item), commune = siteCommune(item);
    if (code && !options.has(code)) options.set(code, { postal: code, label: [code, commune].filter(Boolean).join(" ") });
  }
  const choices = [...options.values()].slice(0, 6);
  // If the current postal code is already useful, further geographic
  // questions are redundant; for multiple sites in one code, inspect sites.
  if (postal && candidates.some(item => sitePostal(item) === postal)) return null;
  if (choices.length > 1 || !candidates.length || (postal && choices.some(choice => choice.postal !== postal))) {
    return { kind: "postal", key: "postal:" + key, text: postal ?
      "Le code postal indiqué est-il celui du lieu de stage ? Vous pouvez orienter la recherche vers un autre code postal." :
      "Connaissez-vous le code postal du lieu de stage ? Cette précision permet de mieux distinguer les établissements.",
      options: choices.filter(choice => choice.postal !== postal) };
  }
  return null;
}

// Two independent source chains at most; the Annuaire chain is sequential,
// never more than three distinct requests in one bounded generation.
export function createInvestigator({ execute = executeInvestigation, now = Date.now, timeoutMs = 12000 } = {}) {
  const cache = new Map();
  let active = null;
  function cancel({ clearCache = false } = {}) {
    active?.abort();
    active = null;
    if (clearCache) cache.clear();
  }
  async function run(draft, publish, { refresh = false, hint = {}, forceNational = false } = {}) {
    cancel();
    const controller = new AbortController();
    active = controller;
    const actions = investigationActions(draft, { hint });
    const isCurrent = () => active === controller && !controller.signal.aborted;
    const emit = state => { if (isCurrent()) publish(state); };
    const started = now();
    let annuaireResult = null;
    async function fetchAction(action) {
      const remaining = timeoutMs - (now() - started);
      if (remaining <= 0) throw new DOMException("Budget épuisé", "TimeoutError");
      const previous = cache.get(action.key);
      if (!refresh && previous && now() - previous.at < 20 * 60 * 1000) {
        cache.delete(action.key);
        cache.set(action.key, previous);
        return { items: previous.items, cached: true };
      }
      const items = await boundedSource(action.source, signal => execute(action, signal),
        { signal: controller.signal, timeoutMs: remaining });
      if (!isCurrent()) throw new DOMException("Recherche annulée", "AbortError");
      cache.delete(action.key);
      cache.set(action.key, { items, at: now() });
      while (cache.size > 100) cache.delete(cache.keys().next().value);
      return { items, cached: false };
    }
    emit({ type: "start", sources: actions.map(action => action.source) });
    await Promise.all(actions.map(async initial => {
      let action = initial, items = [], phases = [], attempted = new Set(), successful = false;
      while (action && isCurrent() && attempted.size < 3 && !attempted.has(action.key)) {
        attempted.add(action.key);
        try {
          const result = await fetchAction(action);
          if (!isCurrent()) return;
          successful = true;
          if (action.source === "geocode") {
            emit({ type: "result", source: action.source, state: "ok", items: result.items, cached: result.cached });
            return;
          }
          phases = [...phases, action.phase];
          items = orderedSites(draft, mergeSiteObservations(items, result.items), hint);
          const next = nextInvestigationAction(draft, action, items, { hint, forceNational });
          const expanding = !!next && attempted.size < 3 && !attempted.has(next.key);
          annuaireResult = { type: "result", source: "annuaire", state: "ok", phases, items,
            cached: result.cached, expanding, canExpand: !phases.includes("national") && !phases.includes("identifier") };
          emit(annuaireResult);
          action = expanding ? next : null;
        } catch (error) {
          if (!isCurrent()) return;
          const state = error?.name === "TimeoutError" ? "timeout" : "unavailable";
          const event = { type: "result", source: initial.source, state: successful ? "ok" : state,
            items, phases, partial: successful, expanding: false, failure: state };
          if (initial.source === "annuaire") annuaireResult = event;
          emit(event);
          return;
        }
      }
    }));
    emit({ type: "done", question: investigationQuestion(draft, annuaireResult, hint) });
    if (active === controller) active = null;
  }
  return { run, cancel };
}
