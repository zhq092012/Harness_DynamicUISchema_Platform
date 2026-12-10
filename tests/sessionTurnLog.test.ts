import assert from "node:assert/strict";
import test from "node:test";
import {
  appendAgentTurnLog,
  appendSchemaVersion,
  type SessionSchemaStore,
} from "../src/agent/sessionSchemaStore.ts";

test("失败轮次也会写入问答记录", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  appendAgentTurnLog(store, "conv_1", "生成报告", "未生成有效 ReportDocument，当前展示 Agent 原始回答。");
  appendAgentTurnLog(store, "conv_1", "改成横向", "已生成页面 Schema。");
  const log = store.conversations.conv_1?.turnLog ?? [];
  assert.equal(log.length, 2);
  assert.equal(log[0]?.question, "生成报告");
  assert.match(log[0]?.answer ?? "", /ReportDocument/);
  assert.equal(log[1]?.question, "改成横向");
});

test("报告和问答进入版本列表，且不覆盖已有页面 Schema", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  appendSchemaVersion(store, {
    conversationId: "conv_1",
    userMessage: "生成页面",
    uiSchemaText: "{\"version\":\"1.0\",\"title\":\"页面\",\"components\":[]}",
    componentTypes: ["metric-card"],
  });
  appendSchemaVersion(store, {
    conversationId: "conv_1",
    userMessage: "生成报告",
    uiSchemaText: "{\"type\":\"business-report\"}",
    componentTypes: ["报告"],
    artifactKind: "business-report",
  });
  appendSchemaVersion(store, {
    conversationId: "conv_1",
    userMessage: "这是什么",
    uiSchemaText: "这是普通回答",
    componentTypes: ["问答"],
    artifactKind: "assistant-message",
  });
  const history = store.conversations.conv_1?.schemaHistory ?? [];
  assert.equal(history.length, 3);
  assert.equal(history[1]?.artifactKind, "business-report");
  assert.equal(history[2]?.artifactKind, "assistant-message");
  assert.match(store.conversations.conv_1?.currentSchemaText ?? "", /页面/);
});
