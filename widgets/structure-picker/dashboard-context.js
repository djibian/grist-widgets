import { boundedSource } from "./bounded-source.js";

export const ASSISTANT_CONTEXT_TABLE = "Verrou_assistant_structures";

// Only a native, ACL-filtered technical table with a fixed schema is consulted.
// Owner sees both rows (GLOBAL wins), a PP only PP, direction only GLOBAL.
// Missing/invalid/censored/duplicated data never enables personal priority.
// This is a presentation signal, not authorization for writing data.
export function assistantContext(table) {
  const values = table?.Mode;
  const ids = table?.id;
  if (!Array.isArray(values) || !Array.isArray(ids) ||
      values.length !== ids.length || values.length < 1 || values.length > 2 ||
      new Set(ids).size !== ids.length ||
      ids.some(id => !Number.isSafeInteger(id) || id <= 0) ||
      new Set(values).size !== values.length ||
      values.some(value => value !== "GLOBAL" && value !== "PP")) return "unknown";
  return values.includes("GLOBAL") ? "global" : "pp";
}

export async function readAssistantContext(docApi, { timeoutMs = 4000 } = {}) {
  if (typeof docApi?.fetchTable !== "function") return "unknown";
  try {
    const table = await boundedSource("assistant-context",
      () => docApi.fetchTable(ASSISTANT_CONTEXT_TABLE), { timeoutMs });
    return assistantContext(table);
  } catch {
    return "unknown";
  }
}
