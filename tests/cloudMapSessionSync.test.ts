/**
 * 云图问答写入 Schema 版本与从 Harness 消息回填。
 */
import assert from "node:assert/strict";
import test from "node:test";
import type { SessionSchemaStore } from "../src/agent/sessionSchemaStore.ts";
import {
  persistCloudMapTurn,
  rebuildCloudMapSessionStoreFromTurns,
  syncCloudMapQaFromHarnessMessages,
} from "../src/cloudmap/cloudMapSessionSync.ts";

test("云图轮次写入后出现在 schemaHistory 与 turnLog", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  persistCloudMapTurn(store, "conv_test", "云图分析", {
    turnId: "local_1",
    userMessage: "有哪些事件",
    selectedContext: null,
    assistantMessage: "1. **事件标题**：甲",
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  });
  const bucket = store.conversations.conv_test;
  assert.equal(bucket?.schemaHistory.length, 1);
  assert.equal(bucket?.turnLog?.length, 1);
  assert.equal(bucket?.schemaHistory[0]?.generationMode, "cloudmap");
  persistCloudMapTurn(store, "conv_test", "云图分析", {
    turnId: "local_1",
    userMessage: "有哪些事件",
    selectedContext: null,
    assistantMessage: "重复",
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  });
  assert.equal(bucket?.schemaHistory.length, 1);
});

test("知识库问法（有哪些全部的基础设施）与中间 system 消息仍可同步", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  const count = syncCloudMapQaFromHarnessMessages(store, "conv_kb", "有哪些全部的基础设施", [
    { id: "u1", role: "user", content: "用户问题：\n有哪些全部的基础设施" },
    { id: "sys", role: "system", content: "internal" },
    {
      id: "a1",
      role: "assistant",
      content: "",
      meta: {
        trace: [{ type: "model", answer: "1. **名称**: Base\n   **坐标**: 1.0, 2.0" }],
      },
    },
    { id: "u2", role: "user", content: "用户问题：\n有哪些全部的轨迹" },
    { id: "a2", role: "assistant", content: "2. **呼号**: XX\n   **位置经纬度(position)**: 3.0, 4.0" },
  ]);
  assert.equal(count, 2);
  assert.equal(store.conversations.conv_kb?.schemaHistory.length, 2);
});

test("Harness 无识别问答时不覆盖已有云图 schemaHistory", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  persistCloudMapTurn(store, "conv_keep", "云图", {
    turnId: "local_1",
    userMessage: "有哪些全部的基础设施",
    selectedContext: null,
    assistantMessage: "本地保留",
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  });
  const count = syncCloudMapQaFromHarnessMessages(store, "conv_keep", "云图", [
    { id: "u1", role: "user", content: "无法识别的普通聊天" },
    { id: "a1", role: "assistant", content: "回复" },
  ]);
  assert.equal(count, 0);
  assert.equal(store.conversations.conv_keep?.schemaHistory.length, 1);
  assert.equal(store.conversations.conv_keep?.schemaHistory[0]?.uiSchemaText, "本地保留");
});

test("点会话时从 Harness messages 全量同步两轮云图问答", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  persistCloudMapTurn(store, "conv_h", "云图分析", {
    turnId: "stale_local",
    userMessage: "旧数据",
    selectedContext: null,
    assistantMessage: "应被覆盖",
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  });
  const count = syncCloudMapQaFromHarnessMessages(store, "conv_h", "云图分析", [
    { id: "u1", role: "user", content: "用户问题：\n有哪些事件" },
    { id: "a1", role: "assistant", content: "事件 A" },
    { id: "u2", role: "user", content: "用户问题：\n分析异常" },
    { id: "a2", role: "assistant", content: "分析 B" },
  ]);
  assert.equal(count, 2);
  const bucket = store.conversations.conv_h;
  assert.equal(bucket?.schemaHistory.length, 2);
  assert.equal(bucket?.turnLog?.length, 2);
  assert.equal(bucket?.turnLog?.[0]?.question, "有哪些事件");
});

test("同步带引用的异常轮次会还原 selectedContext", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  syncCloudMapQaFromHarnessMessages(store, "conv_cite", "云图分析", [
    { id: "u1", role: "user", content: "用户问题：\n有哪些事件" },
    {
      id: "a1",
      role: "assistant",
      content: "1. **事件标题**：甲\n2. **事件标题**：乙\n3. **事件标题**：霍尔木兹",
    },
    {
      id: "u2",
      role: "user",
      content:
        "用户问题：\n分析当前事件有哪些异常？\n\n用户选中的上一轮内容：\n3. **事件标题**：霍尔木兹\n   - **摘要**：test",
    },
    { id: "a2", role: "assistant", content: "异常分析正文" },
  ]);
  const bucket = store.conversations.conv_cite;
  const v2 = bucket?.schemaHistory[1];
  assert.equal(v2?.componentTypes[0], "异常分析");
  assert.equal(v2?.metadata?.cloudMapSelectedContext?.sourceTurnId, "harness_a1");
  assert.equal(v2?.metadata?.cloudMapSelectedContext?.sourceBlockId, "event_3");
});

test("rebuildCloudMapSessionStoreFromTurns 按截断后轮次重写 v1/v2", () => {
  const store: SessionSchemaStore = { activeConversationId: null, conversations: {} };
  rebuildCloudMapSessionStoreFromTurns(store, "conv_r", "云图分析", [
    {
      turnId: "t1",
      userMessage: "有哪些事件",
      selectedContext: null,
      assistantMessage: "事件",
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: "",
    },
  ]);
  assert.equal(store.conversations.conv_r?.schemaHistory.length, 1);
  rebuildCloudMapSessionStoreFromTurns(store, "conv_r", "云图分析", [
    {
      turnId: "t1",
      userMessage: "有哪些事件",
      selectedContext: null,
      assistantMessage: "事件",
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: "",
    },
    {
      turnId: "t2",
      userMessage: "分析异常",
      selectedContext: null,
      assistantMessage: "异常",
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: "",
    },
  ]);
  assert.equal(store.conversations.conv_r?.schemaHistory.length, 2);
});