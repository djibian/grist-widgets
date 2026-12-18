import { filterDashboard, makeDashboard } from "./dashboard-model.js";
import { DASHBOARD_COLUMNS, projectDashboardRecords } from "./dashboard-reader.js";

const el = id => document.getElementById(id);
const ui = Object.fromEntries([
  "connection", "scope", "query", "filter", "count", "results", "list-view",
  "detail-view", "back", "detail-name", "detail-address", "detail-fields", "matches",
].map(id => [id, el(id)]));

const gpsLabels = {
  missing: "Coordonnées inexploitables ou absentes",
  unconfirmed: "GPS non confirmé / caduc",
  unknown: "Confirmation GPS indéterminée",
  confirmed: "GPS confirmé",
};
const stageLabels = { own: "Stage de ma classe", other: "Autre stage" };
let dashboard = null;
let opened = null;

function node(tag, value, className = "") {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function tagsFor(entry) {
  const tags = [{ text: entry.row.status || "Statut indéterminé" }];
  if (entry.fusion) tags.push({ text: "Fusion à examiner", warning: true });
  if (stageLabels[entry.stage]) tags.push({ text: stageLabels[entry.stage] });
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
  const matches = dashboard.matches(row.id);
  const related = new Map(dashboard.entries.map(candidate => [candidate.row.id, candidate]));
  ui.matches.replaceChildren(...matches.flatMap(match => {
    const candidate = related.get(match.id);
    return candidate ? [card(candidate, [{ text: match.reason, warning: match.kind === "serious" }],
      () => open(match.id))] : [];
  }));
  if (!ui.matches.childElementCount) ui.matches.append(node("li", "Aucun rapprochement détecté dans ces fiches."));
}

function open(id) {
  const entry = dashboard?.entries.find(candidate => candidate.row.id === id);
  if (!entry) return;
  opened = id;
  ui["list-view"].hidden = true;
  ui["detail-view"].hidden = false;
  renderDetail(entry);
  ui["detail-name"].focus();
}

function goBack() {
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

function renderSnapshot(records, mappings) {
  try {
    dashboard = makeDashboard(projectDashboardRecords(records, mappings));
  } catch (error) {
    dashboard = null;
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
  const limits = ["Vue accessible uniquement : complétude du répertoire et rattachements aux stages non établis."];
  if (!dashboard.confirmationAvailable) limits.push("La confirmation GPS native n’est pas intégralement disponible.");
  if (!dashboard.fusionAvailable || dashboard.unresolvedFusion) limits.push("L’état des fusions n’est pas intégralement observable.");
  ui.scope.textContent = limits.join(" ");
  ui.scope.hidden = false;
  renderList();
  if (opened !== null) {
    const entry = dashboard.entries.find(candidate => candidate.row.id === opened);
    if (entry) renderDetail(entry);
    else {
      ui.connection.textContent = "Cette fiche n’est plus disponible dans la vue accessible.";
      goBack();
    }
  }
}

ui.query.addEventListener("input", renderList);
ui.filter.addEventListener("change", renderList);
ui.back.addEventListener("click", goBack);

if (typeof grist === "undefined") {
  ui.connection.textContent = "Ouvrez cette prévisualisation dans un widget Grist et associez les colonnes.";
} else {
  grist.ready({ requiredAccess: "read table", columns: DASHBOARD_COLUMNS });
  grist.onRecords(renderSnapshot, { format: "rows", includeColumns: "shown", expandRefs: false, keepEncoded: true });
}
