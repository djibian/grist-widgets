import { filterDashboard, makeDashboard } from "./dashboard-model.js";
import { readAssistantContext } from "./dashboard-context.js";
import { createInvestigator } from "./dashboard-investigation.js";
import { DASHBOARD_COLUMNS, projectDashboardRecords } from "./dashboard-reader.js";
import { TEXT_FIELDS, mayDraft, createDraft, editDraft, draftDirty, draftChanges,
  draftVisibilityLost, draftConflict, draftCandidate } from "./dashboard-draft.js";

const el = id => document.getElementById(id);
const ui = Object.fromEntries([
  "connection", "scope", "query", "filter", "count", "results", "list-view",
  "detail-view", "back", "detail-name", "detail-address", "detail-fields", "matches",
  "start-draft", "draft-panel", "draft-fields", "draft-status", "discard-draft",
  "investigate", "investigation-status", "investigation-results",
].map(id => [id, el(id)]));

const gpsLabels = {
  missing: "Coordonnées inexploitables ou absentes",
  unconfirmed: "GPS non confirmé / caduc",
  unknown: "Confirmation GPS indéterminée",
  confirmed: "GPS confirmé",
};
const stageLabels = { own: "Stage de ma classe", other: "Autre stage",
  associated: "Stage associé", none: "Aucun stage associé" };
let dashboard = null;
let opened = null;
let draft = null;
const investigator = createInvestigator();
let investigations = new Map();

function clearInvestigations(message = "", clearCache = false) {
  investigator.cancel({ clearCache });
  investigations = new Map();
  ui["investigation-results"].replaceChildren();
  ui["investigation-status"].textContent = message;
  ui.investigate.disabled = false;
}

function changeDraft(field, value, origin = "human") {
  if (!draft || draft.values[field] === value) return;
  draft = editDraft(draft, field, value, origin);
  if (["name", "address", "identifier"].includes(field)) {
    clearInvestigations("Données de recherche modifiées. Relancez la recherche si nécessaire.");
  }
  for (const input of ui["draft-fields"].querySelectorAll("input")) {
    if (input.dataset.field !== field) continue;
    input.value = draft.values[field];
    input.dataset.changed = String(draft.values[field] !== draft.base[field]);
  }
  const latest = currentEntry();
  if (latest) {
    renderDraftState(latest);
    renderMatches(latest);
  }
}

function renderInvestigations() {
  const sources = [...investigations.entries()];
  const panels = sources.map(([source, result]) => {
    const section = node("section", "", "investigation-source");
    section.append(node("h4", source === "geocode" ? "Géoplateforme · adresses" : "Annuaire des Entreprises · établissements"));
    if (result.state === "pending") section.append(node("p", "Recherche en cours…"));
    else if (result.state !== "ok") section.append(node("p", result.state === "timeout" ?
      "Délai dépassé. La correction manuelle reste disponible." : "Source momentanément indisponible."));
    else {
      if (!result.items.length) section.append(node("p", "Aucun résultat dans cette recherche limitée."));
      for (const item of result.items) {
        const card = node("div", "", "observation");
        if (source === "geocode") {
          card.append(node("strong", item.address), node("p", "Position proposée : " + item.latitude.toFixed(6) + ", " + item.longitude.toFixed(6)));
          if (draft?.fields.includes("address") && item.address !== draft.values.address) {
            const button = node("button", "Retenir cette adresse dans le brouillon", "gw-button gw-button--secondary");
            button.type = "button";
            button.addEventListener("click", () => {
              if (investigations.get(source) !== result || !draft) return;
              changeDraft("address", item.address, "geoplateforme");
              [...ui["draft-fields"].querySelectorAll("input")].find(input => input.dataset.field === "address")?.focus();
            });
            card.append(button);
          }
        } else {
          card.append(node("strong", item.name || item.legalName || "Établissement"),
            node("p", item.address || "Adresse non publiée"), node("p", "SIRET : " + item.siret),
            node("p", "Raison sociale : " + (item.legalName || "Non publiée")));
        }
        section.append(card);
      }
    }
    return section;
  });
  ui["investigation-results"].replaceChildren(...panels);
}

function investigate(refresh = false) {
  const entry = currentEntry();
  if (!draft || !entry || draftConflict(draft, entry)) {
    clearInvestigations("La fiche a changé : réexaminez le brouillon avant une nouvelle recherche.");
    return;
  }
  investigator.run(draft, event => {
    if (event.type === "start") {
      investigations = new Map(event.sources.map(source => [source, { state: "pending" }]));
      ui.investigate.disabled = event.sources.length > 0;
      ui["investigation-status"].textContent = event.sources.length ?
        "Recherche en cours ; vous pouvez continuer les corrections." : "Renseignez un nom ou une adresse exploitable.";
      renderInvestigations();
    } else if (event.type === "result") {
      investigations.set(event.source, event);
      renderInvestigations();
    } else {
      ui.investigate.disabled = false;
      if (investigations.size) ui["investigation-status"].textContent = "Recherche terminée. Vérifiez le lieu avant de retenir une information.";
    }
  }, { refresh });
}


function node(tag, value, className = "") {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function tagsFor(entry) {
  const tags = [{ text: entry.row.status || "Statut indéterminé" }];
  if (entry.fusion) tags.push({ text: "Fusion à examiner", warning: true });
  if (stageLabels[entry.stage] && entry.stage !== "none") tags.push({ text: stageLabels[entry.stage] });
  if (entry.alerts.includes("serious")) tags.push({ text: "Rapprochement sérieux préliminaire", warning: true });
  if (entry.gps !== "confirmed") tags.push({ text: gpsLabels[entry.gps], warning: true });
  return tags;
}

function card(entry, tags, click) {
  const li = document.createElement("li");
  const button = node("button", "", "structure-card");
  button.type = "button";
  button.dataset.rowId = String(entry.row.id);
  button.append(node("span", entry.row.name || "Nom non renseigné", "structure-name"),
    node("span", entry.row.address || "Adresse non renseignée", "structure-address"));
  const badges = node("span", "", "tags");
  for (const tag of tags) badges.append(node("span", tag.text, tag.warning ? "tag warning" : "tag"));
  button.append(badges);
  button.addEventListener("click", click);
  li.append(button);
  return li;
}

function renderList() {
  const active = ui.results.contains(document.activeElement) ? document.activeElement.dataset.rowId : null;
  const entries = dashboard ? filterDashboard(dashboard, { query: ui.query.value, filter: ui.filter.value }) : [];
  ui.results.replaceChildren(...entries.map(entry =>
    card(entry, tagsFor(entry), () => open(entry.row.id))));
  ui.count.textContent = dashboard
    ? entries.length ? entries.length + (entries.length === 1 ? " fiche visible" : " fiches visibles")
      : "Aucune fiche correspondante dans la vue accessible."
    : "";
  if (active && !ui["list-view"].hidden) {
    const button = [...ui.results.querySelectorAll("button")].find(b => b.dataset.rowId === active);
    (button || ui.query).focus();
  }
}

function renderDetail(entry) {
  const row = entry.row;
  ui["detail-name"].textContent = row.name || "Nom non renseigné";
  ui["detail-address"].textContent = row.address || "Adresse non renseignée";
  const values = [
    ["Statut", row.status || "Indéterminé"],
    ["GPS", gpsLabels[entry.gps]],
    ["Latitude", row.latitude ?? "Non disponible"],
    ["Longitude", row.longitude ?? "Non disponible"],
    ["Immatriculation", row.identifier || "Non renseignée / indisponible"],
    ["Raison sociale", row.legalName || "Non renseignée / indisponible"],
    ["Stages", stageLabels[entry.stage] || "Rattachement non déterminé dans cette prévisualisation"],
  ];
  if (entry.fusion) values.push(["Fusion", "Marqueur visible ; reprise non disponible"]);
  ui["detail-fields"].replaceChildren(...values.flatMap(([label, value]) =>
    [node("dt", label), node("dd", String(value))]));
  ui["start-draft"].hidden = !!draft || !mayDraft(entry);
  renderDraftState(entry);
  renderMatches(entry);
}

function renderMatches(entry) {
  const proposed = draftCandidate(draft, entry);
  const matches = proposed ? dashboard.matchesDraft(proposed) : dashboard.matches(entry.row.id);
  const related = new Map(dashboard.entries.map(candidate => [candidate.row.id, candidate]));
  ui.matches.replaceChildren(...matches.flatMap(match => {
    const candidate = related.get(match.id);
    return candidate ? [card(candidate, [{ text: match.reason, warning: match.kind === "serious" }],
      () => open(match.id))] : [];
  }));
  if (!ui.matches.childElementCount) ui.matches.append(node("li", "Aucun rapprochement détecté dans ces fiches."));
}

function currentEntry() {
  return dashboard?.entries.find(candidate => candidate.row.id === opened) ?? null;
}

function mayDiscard() {
  return !draftDirty(draft) || globalThis.confirm?.("Abandonner les corrections préparées ? Elles ne sont pas enregistrées.") === true;
}

function clearDraft() {
  draft = null;
  clearInvestigations("", true);
  ui["draft-panel"].hidden = true;
  ui["draft-fields"].replaceChildren();
  ui["draft-status"].textContent = "";
}

function renderDraftState(entry) {
  if (!draft) return;
  const changes = draftChanges(draft);
  const parts = [changes.length ? changes.length + (changes.length === 1 ? " champ modifié" : " champs modifiés") : "Aucune modification."];
  if (changes.some(change => change.field === "address")) parts.push("Adresse modifiée : la localisation devra être réexaminée.");
  if (changes.some(change => change.origin === "geoplateforme")) parts.push("Adresse retenue d’après la Géoplateforme.");
  if (draftConflict(draft, entry)) parts.push("La fiche a changé depuis l’ouverture. Brouillon conservé, à réexaminer avant toute opération.");
  ui["draft-status"].textContent = parts.join(" ");
}

function startDraft() {
  const entry = currentEntry();
  if (draft || !mayDraft(entry)) return;
  draft = createDraft(entry);
  if (!draft) return;
  const fields = [];
  for (const [field, label] of TEXT_FIELDS) {
    if (!draft.fields.includes(field)) continue;
    const wrapper = node("label", label);
    const input = document.createElement("input");
    input.type = "text";
    input.value = draft.values[field];
    input.dataset.field = field;
    input.addEventListener("input", () => {
      changeDraft(field, input.value);
    });
    wrapper.append(input);
    fields.push(wrapper);
  }
  ui["draft-fields"].replaceChildren(...fields);
  ui["draft-panel"].hidden = false;
  ui["start-draft"].hidden = true;
  renderDraftState(entry);
  ui["draft-fields"].querySelectorAll("input")[0]?.focus();
  investigate();
}

function discardDraft() {
  if (!mayDiscard()) return;
  clearDraft();
  const entry = currentEntry();
  if (entry) {
    renderDetail(entry);
    if (!ui["start-draft"].hidden) ui["start-draft"].focus();
  }
}

function open(id) {
  const entry = dashboard?.entries.find(candidate => candidate.row.id === id);
  if (!entry || !mayDiscard()) return;
  clearDraft();
  opened = id;
  ui["list-view"].hidden = true;
  ui["detail-view"].hidden = false;
  renderDetail(entry);
  ui["detail-name"].focus();
}

function goBack(force = false) {
  if (force !== true && !mayDiscard()) return;
  clearDraft();
  const previous = opened;
  opened = null;
  ui["detail-view"].hidden = true;
  ui["detail-fields"].replaceChildren();
  ui.matches.replaceChildren();
  ui["detail-name"].textContent = ui["detail-address"].textContent = "";
  ui["list-view"].hidden = false;
  renderList();
  const button = [...ui.results.querySelectorAll("button")].find(b => b.dataset.rowId === String(previous));
  (button || ui.query).focus();
}

function renderSnapshot(records, mappings, context = "unknown") {
  try {
    dashboard = makeDashboard(projectDashboardRecords(records, mappings), { personalMode: context === "pp" });
  } catch (error) {
    dashboard = null;
    clearDraft();
    opened = null;
    ui.connection.textContent = "Configuration ou données indisponibles. " + error.message;
    ui.scope.hidden = true;
    ui.query.disabled = ui.filter.disabled = true;
    ui["detail-view"].hidden = true;
    ui["detail-fields"].replaceChildren();
    ui.matches.replaceChildren();
    ui["detail-name"].textContent = ui["detail-address"].textContent = "";
    ui["list-view"].hidden = false;
    renderList();
    return;
  }
  ui.connection.textContent = "";
  ui.query.disabled = ui.filter.disabled = false;
  const limits = ["Vue accessible uniquement : complétude du répertoire non établie."];
  if (!dashboard.stageEvidenceAvailable) limits.push("Rattachements aux stages non établis pour une partie des fiches ou colonne non associée.");
  else if (dashboard.ownStageEvidenceAvailable) limits.push("Priorité aux stages de ma classe signalés par Grist, puis aux autres stages associés.");
  else if (context === "global") limits.push("Vue globale : priorité aux structures avec stage.");
  else limits.push("Priorité aux structures avec stage ; classe personnelle non déterminée.");
  if (!dashboard.confirmationAvailable) limits.push("La confirmation GPS native n’est pas intégralement disponible.");
  if (!dashboard.fusionAvailable || dashboard.unresolvedFusion) limits.push("L’état des fusions n’est pas intégralement observable.");
  ui.scope.textContent = limits.join(" ");
  ui.scope.hidden = false;
  renderList();
  if (opened !== null) {
    const entry = dashboard.entries.find(candidate => candidate.row.id === opened);
    if (entry) {
      if (draftVisibilityLost(draft, entry)) {
        clearDraft();
        ui.connection.textContent = "Des champs ne sont plus accessibles ; le brouillon a été abandonné.";
      }
      if (draft && draftConflict(draft, entry)) clearInvestigations("La fiche a changé : propositions précédentes écartées.", true);
      renderDetail(entry);
    } else {
      ui.connection.textContent = "Cette fiche n’est plus disponible dans la vue accessible.";
      goBack(true);
    }
  }
}

let snapshotGeneration = 0;
function receiveSnapshot(records, mappings) {
  const generation = ++snapshotGeneration;
  // Always render conservatively first; the previous context is not reused
  // across a new native snapshot. No full-access requirement for global mode.
  renderSnapshot(records, mappings);
  if (!dashboard || mappings?.Stage_de_ma_classe !== "Stage_de_ma_classe") return;
  readAssistantContext(grist.docApi).then(context => {
    if (generation === snapshotGeneration && context !== "unknown") {
      renderSnapshot(records, mappings, context);
    }
  });
}

ui.query.addEventListener("input", renderList);
ui.filter.addEventListener("change", renderList);
ui.back.addEventListener("click", () => goBack());
ui["start-draft"].addEventListener("click", startDraft);
ui["discard-draft"].addEventListener("click", discardDraft);
ui.investigate.addEventListener("click", () => investigate(true));

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", event => {
    if (draftDirty(draft)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

if (typeof grist === "undefined") {
  ui.connection.textContent = "Ouvrez cette prévisualisation dans un widget Grist et associez les colonnes.";
} else {
  grist.ready({ requiredAccess: "read table", columns: DASHBOARD_COLUMNS });
  grist.onRecords(receiveSnapshot, { format: "rows", includeColumns: "shown", expandRefs: false, keepEncoded: true });
}

