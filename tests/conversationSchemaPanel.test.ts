import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { resolveConversationSchemaPanel } from "../src/agent/conversationSchemaPanel.ts";

describe("resolveConversationSchemaPanel", () => {
  test("优先 lastSchemaPanelText 并附带持久化错误", () => {
    const snapshot = resolveConversationSchemaPanel({
      bucket: {
        conversationId: "c1",
        title: "t",
        currentSchemaText: null,
        lastSchemaPanelText: '{"version":"1.0","layout":{"type":"grid","columns":12,"gap":8},"components":[]}',
        lastSchemaRenderErrors: ["语义错误：示例"],
        schemaHistory: [],
        createdAt: "",
        updatedAt: "",
      },
      messages: [],
    });
    assert.ok(snapshot);
    assert.equal(snapshot.persistedRenderErrors[0], "语义错误：示例");
    assert.equal(snapshot.parseResult.success, false);
  });
});