// The preview consumes only the authorized selected table/view. No
// docApi cross-table fetch, stage names, identities, or write calls.
// In particular an onRecords result is NOT an exhaustive directory snapshot.
export const DASHBOARD_COLUMNS = [
  { name: "Nom_usuel", title: "Nom usuel", type: "Text" },
  { name: "Adresse", title: "Adresse", type: "Text" },
  { name: "Statut", title: "Statut", type: "Choice,Text" },
  { name: "Numero_d_immatriculation", title: "Immatriculation", type: "Text", optional: true },
  { name: "Raison_sociale", title: "Raison sociale", type: "Text", optional: true },
  { name: "Latitude", title: "Latitude", type: "Numeric,Int", optional: true },
  { name: "Longitude", title: "Longitude", type: "Numeric,Int", optional: true },
  { name: "GPS_Confirme", title: "GPS confirmé (natif)", type: "Bool", optional: true },
  { name: "Fusion_vers", title: "Fusion vers", type: "Ref", optional: true },
  { name: "A_des_stages", title: "A des stages (natif)", type: "Bool", optional: true },
  { name: "Stage_de_ma_classe", title: "Stage de ma classe (signal ACL)", type: "Bool", optional: true },
  { name: "Telephone", title: "Téléphone", type: "Text", optional: true },
  { name: "Courriel", title: "Courriel", type: "Text", optional: true },
  { name: "Site_web", title: "Site web", type: "Text", optional: true },
];

const required = DASHBOARD_COLUMNS.filter(col => !col.optional).map(col => col.name);
const text = (value) => typeof value === "string" ? value : "";
const number = (value) => value === null || (typeof value === "number" && Number.isFinite(value)) ? value : undefined;
const ref = value => {
  if (Number.isSafeInteger(value) && value >= 0) return value;
  // Accept the native typed reference only for the expected target table.
  if (Array.isArray(value) && value.length === 3 && value[0] === "R" &&
      value[1] === "Structures_de_stage" && Number.isSafeInteger(value[2]) && value[2] >= 0) {
    return value[2];
  }
  return null;
};

const draftColumns = Object.freeze({
  name: "Nom_usuel", address: "Adresse", identifier: "Numero_d_immatriculation",
  legalName: "Raison_sociale", phone: "Telephone", email: "Courriel", website: "Site_web",
});

export function projectDashboardRecords(records, mappings) {
  if (!Array.isArray(records) || !mappings || required.some(key =>
    typeof mappings[key] !== "string" || mappings[key] === "")) {
    throw new Error("Associez Nom usuel, Adresse et Statut aux colonnes du répertoire.");
  }
  const selected = DASHBOARD_COLUMNS.map(col => mappings[col.name]).filter(key => typeof key === "string" && key);
  if (new Set(selected).size !== selected.length || selected.includes("id")) {
    throw new Error("Chaque champ doit être associé à une colonne distincte du répertoire.");
  }
  return records.map(record => {
    // Whitelist the fields, do not retain raw rows or unrecognized values.
    const get = key => typeof mappings[key] === "string" &&
      Object.hasOwn(record, mappings[key]) ? record[mappings[key]] : undefined;
    const confirmed = get("GPS_Confirme");
    const hasStages = get("A_des_stages");
    const draftFields = Object.keys(draftColumns).filter(field => {
      const value = get(draftColumns[field]);
      return typeof value === "string" || value === null;
    });
    return {
      id: record.id,
      name: text(get("Nom_usuel")),
      address: text(get("Adresse")),
      status: text(get("Statut")),
      identifier: text(get("Numero_d_immatriculation")),
      legalName: text(get("Raison_sociale")),
      latitude: number(get("Latitude")),
      longitude: number(get("Longitude")),
      gpsConfirmed: typeof confirmed === "boolean" ? confirmed : null,
      fusionTarget: ref(get("Fusion_vers")),
      hasStages: typeof hasStages === "boolean" ? hasStages : null,
      ownStage: mappings.Stage_de_ma_classe === "Stage_de_ma_classe" && get("Stage_de_ma_classe") === true ? true : null,
      phone: text(get("Telephone")),
      email: text(get("Courriel")),
      website: text(get("Site_web")),
      draftFields,
    };
  });
}

