/**
 * Harness 已完成但本地缺步时，应触发从 Harness 覆盖同步。
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { SessionSchemaStore } from "../src/agent/sessionSchemaStore.ts";
import {
  formatCloudMapTextFromContractJson,
  readCloudMapHarnessAssistantAnswer,
} from "../src/cloudmap/cloudMapHarnessAnswerExtract.ts";
import { parseCloudMapUserQuestion } from "../src/cloudmap/cloudMapHarnessMessages.ts";
import { matchesCloudMapChatStage } from "../src/cloudmap/cloudMapChatGraph.ts";
import {
  shouldResyncCloudMapFromHarness,
  syncCloudMapQaFromHarnessMessages,
} from "../src/cloudmap/cloudMapSessionSync.ts";

test("生成红方1方案 识别为红方步骤", () => {
  assert.equal(matchesCloudMapChatStage("red", "生成红方1方案"), true);
  const parsed = parseCloudMapUserQuestion("用户问题：\n生成红方1方案\n\n用户选中的上一轮内容：\n蓝方");
  assert.equal(parsed?.question, "生成红方1方案");
});

test("assistant 无 content 时从 trace.contract_json 还原 item 正文", () => {
  const contract = JSON.stringify({
    data: {
      artifacts: [{
        sourceNodeIds: ["n1"],
        summary: "红方梯次拦截",
        confidence: 89,
        details: "任务目标：防御",
      }],
    },
  });
  const answer = readCloudMapHarnessAssistantAnswer({
    role: "assistant",
    content: "",
    meta: { trace: [{ type: "ui_step", contract_json: contract }] },
  });
  assert.ok(answer);
  assert.match(answer ?? "", /红方梯次拦截/);
  assert.match(formatCloudMapTextFromContractJson(contract) ?? "", /sourceNodeId: n1/);
});

test("Harness 红方轮次存在而本地未成功时 shouldResync 为 true", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  syncCloudMapQaFromHarnessMessages(store, "conv_x", "云图", [
    { id: "u1", role: "user", content: "用户问题：\n有哪些事件" },
    { id: "a1", role: "assistant", content: "1. **事件标题**：甲" },
    { id: "u2", role: "user", content: "用户问题：\n生成红方1方案" },
    {
      id: "a2",
      role: "assistant",
      content: "",
      meta: {
        trace: [{
          type: "ui_step",
          contract_json: JSON.stringify({
            data: { artifacts: [{ summary: "红方方案A", details: "细节" }] },
          }),
        }],
      },
    },
  ]);
  const bucket = store.conversations.conv_x;
  assert.equal(bucket?.schemaHistory.length, 2);
  bucket!.schemaHistory = bucket!.schemaHistory.filter((r) => r.userMessage !== "生成红方1方案");
  assert.equal(shouldResyncCloudMapFromHarness(bucket, [
    { id: "u1", role: "user", content: "用户问题：\n有哪些事件" },
    { id: "a1", role: "assistant", content: "1. **事件标题**：甲" },
    { id: "u2", role: "user", content: "用户问题：\n生成红方1方案" },
    {
      id: "a2",
      role: "assistant",
      content: "",
      meta: {
        trace: [{
          type: "ui_step",
          contract_json: JSON.stringify({
            data: { artifacts: [{ summary: "红方方案A", details: "细节" }] },
          }),
        }],
      },
    },
  ]), true);
});