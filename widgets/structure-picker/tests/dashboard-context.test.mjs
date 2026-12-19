import test from "node:test";
import assert from "node:assert/strict";
import { assistantContext, readAssistantContext, ASSISTANT_CONTEXT_TABLE } from "../dashboard-context.js";

test("context only identifies personal scope when the sole authorized mode is PP", () => {
  assert.equal(assistantContext({ id: [1, 2], Mode: ["GLOBAL", "PP"] }), "global");
  assert.equal(assistantContext({ id: [2, 1], Mode: ["PP", "GLOBAL"] }), "global");
  assert.equal(assistantContext({ id: [2], Mode: ["PP"] }), "pp");
  assert.equal(assistantContext({ id: [1], Mode: ["GLOBAL"] }), "global");
  for (const payload of [null, {}, { id: [], Mode: [] }, { id: [1, 2], Mode: ["PP", ["C"]] },
    { id: [1, 1], Mode: ["PP", "GLOBAL"] }, { id: [1], Mode: ["pp"] },
    { id: [1, 2], Mode: ["PP", "PP"] }, { id: [1], Mode: ["PP", "GLOBAL"] }]) {
    assert.equal(assistantContext(payload), "unknown");
  }
});

test("context reader accesses only the dedicated synthetic table and degrades safely", async () => {
  const tables = [];
  assert.equal(await readAssistantContext({ fetchTable: async table => {
    tables.push(table);
    return { id: [2], Mode: ["PP"] };
  } }), "pp");
  assert.deepEqual(tables, [ASSISTANT_CONTEXT_TABLE]);
  assert.equal(await readAssistantContext({}), "unknown");
  assert.equal(await readAssistantContext({ fetchTable: async () => { throw Error("not accessible"); } }), "unknown");
  assert.equal(await readAssistantContext({ fetchTable: () => new Promise(() => {}) }, { timeoutMs: 5 }), "unknown");
});
