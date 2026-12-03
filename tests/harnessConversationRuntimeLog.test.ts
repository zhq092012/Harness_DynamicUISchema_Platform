import assert from "node:assert/strict";
import test from "node:test";
import {
  buildConversationRuntimeLogBundle,
  extractRuntimeTurnsFromMessages,
} from "../src/agent/harnessConversationRuntimeLog.ts";

test("extracts trace from assistant message meta", () => {
  const turns = extractRuntimeTurnsFromMessages([
    { role: "user", content: "生成页面" },
    {
      role: "assistant",
      id: "msg_1",
      meta: {
        status: "done",
        tool_calls: 4,
        trace: [{ seq: 1, type: "model_call" }, { seq: 2, type: "tool_call", tool: "get_map_2d_definition" }],
      },
      content: "{\"version\":\"1.0\"}",
    },
  ]);
  assert.equal(turns.length, 1);
  assert.equal(turns[0]?.trace.length, 2);
  assert.equal(turns[0]?.userGoalPreview, "生成页面");
  assert.equal(turns[0]?.toolCalls, 4);
  assert.equal(turns[0]?.fullContent.includes("1.0"), true);
});

test("buildConversationRuntimeLogBundle includes conversation id", () => {
  const bundle = buildConversationRuntimeLogBundle(
    "conv_test",
    "测试",
    [{ role: "assistant", meta: { trace: [] }, content: "ok" }],
  );
  assert.equal(bundle.conversationId, "conv_test");
  assert.equal(bundle.turns.length, 1);
});