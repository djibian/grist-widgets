import { boundedSource } from "./bounded-source.js";
import { geocodeAddress } from "./geocode.js";
import { fetchOfficialRequest } from "./enterprise-client.js";
import { DEPARTMENT_CATALOG, getActiveDepartments } from "./departments.js";
import { buildOfficialIdentifierSearchRequest, buildOfficialTextSearchRequest,
  extractLocationFromAddress, identifierParts, normalize } from "./search.js";
import { usableSiteCoordinates } from "./dashboard-model.js";

const ALL_DEPARTMENTS = DEPARTMENT_CATALOG.map(item => item.code);
const clean = value => typeof value === "string" ? value.trim() : "";
const MAX_TEXT = 250;

// Only query public structure identity/location; contact fields, Grist row IDs,
// pupil/teacher/class data and UI metadata never enter a request.
export function investigationActions(draft) {
  const values = draft?.values ?? {};
  const name = clean(values.name), address = clean(values.address), identifier = clean(values.identifier);
  const actions = [];
  if (address.length >= 5 && address.length <= MAX_TEXT) {
    actions.push({ source: "geocode", key: JSON.stringify(["geocode", address]), address });
  }
  const exact = /^[0-9\s-]+$/.test(identifier) ? identifierParts(identifier) : null;
  let request = null;
  if (exact?.siren) {
    request = buildOfficialIdentifierSearchRequest(exact.identifier, { departments: ALL_DEPARTMENTS, perPage: 5, matchingLimit: 5 });
  } else if (normalize(name).length >= 3 && name.length <= MAX_TEXT) {
    const { codePostal } = extractLocationFromAddress(address);
    request = buildOfficialTextSearchRequest(name, { codePostal, departments: codePostal ? ALL_DEPARTMENTS : getActiveDepartments(), perPage: 5, matchingLimit: 5 });
  }
  if (request) {
    const nationwide = !!exact?.siren || !!request.codePostal;
    const url = new URL(request.url);
    if (nationwide) url.searchParams.delete("departement");
    request = { ...request, url: url.toString(), cacheKey: url.toString() };
    actions.push({ source: "annuaire", request, departments: nationwide ? ALL_DEPARTMENTS : getActiveDepartments(),
      key: JSON.stringify(["annuaire", request.url]) });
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
    useSnapshot: false, allowSiegeFallback: false, limit: 12, timeoutMs: 10000,
  });
  return result.items.filter(item => /^\d{14}$/.test(item.siret) &&
    (!action.request.identifier || item.siret.startsWith(action.request.identifier)))
    .map(item => ({ name: item.nomCommercial, legalName: item.raisonSociale,
      address: item.adresse, siret: item.siret, siren: item.siren }));
}

// Two independent source actions at most. A new generation cancels the last;
// source failures never erase results from the other source or block editing.
// Bounded in-memory cache, no persistence, no cache of failed operations.
export function createInvestigator({ execute = executeInvestigation, now = Date.now, timeoutMs = 12000 } = {}) {
  const cache = new Map();
  let active = null;
  function cancel({ clearCache = false } = {}) {
    active?.abort();
    active = null;
    if (clearCache) cache.clear();
  }
  async function run(draft, publish, { refresh = false } = {}) {
    cancel();
    const controller = new AbortController();
    active = controller;
    const actions = investigationActions(draft);
    const isCurrent = () => active === controller && !controller.signal.aborted;
    const emit = state => { if (isCurrent()) publish(state); };
    emit({ type: "start", sources: actions.map(action => action.source) });
    await Promise.all(actions.map(async action => {
      let result;
      let cached = false;
      try {
        const previous = cache.get(action.key);
        if (!refresh && previous && now() - previous.at < 20 * 60 * 1000) {
          result = previous.items;
          cache.delete(action.key);
          cache.set(action.key, previous);
          cached = true;
        } else {
          result = await boundedSource(action.source, signal => execute(action, signal), { signal: controller.signal, timeoutMs });
          if (!isCurrent()) return;
          cache.delete(action.key);
          cache.set(action.key, { items: result, at: now() });
          while (cache.size > 100) cache.delete(cache.keys().next().value);
        }
      } catch (error) {
        emit({ type: "result", source: action.source, state: error?.name === "TimeoutError" ? "timeout" : "unavailable", items: [] });
        return;
      }
      emit({ type: "result", source: action.source, state: "ok", items: result, cached });
    }));
    emit({ type: "done" });
    if (active === controller) active = null;
  }
  return { run, cancel };
}
