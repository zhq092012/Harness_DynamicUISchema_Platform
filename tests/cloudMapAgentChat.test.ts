/**
 * 云图 Agent 路由、引用归属和回答适配。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  agentIdForSessionKind,
  buildCloudMapGoal,
  readSessionKind,
  selectedContextBelongsToConversation,
} from "../server/cloudmapChatGoal.ts";
import { adaptCloudMapAnswer, readCoordinatePairs } from "../src/cloudmap/cloudMapTurnAdapter.ts";
import { buildCloudMapChatGraph } from "../src/cloudmap/cloudMapChatGraph.ts";

test("云图会话使用 CLOUDMAP_HARNESS_AGENT_ID，普通会话使用 HARNESS_AGENT_ID", () => {
  assert.deepEqual(agentIdForSessionKind("cloudmap", "agent_default", "agent_cloud"), { ok: true, agentId: "agent_cloud" });
  assert.deepEqual(agentIdForSessionKind("default", "agent_default", "agent_cloud"), { ok: true, agentId: "agent_default" });
  assert.equal(agentIdForSessionKind("cloudmap", "agent_default", undefined).ok, false);
});

test("客户端不能指定 agentId", () => {
  assert.equal(readSessionKind({ agent_id: "agent_other" }).ok, false);
  assert.deepEqual(readSessionKind({ sessionKind: "cloudmap" }), { ok: true, sessionKind: "cloudmap" });
});

test("云图 goal 把问题和引用分开，没有引用时不拼接历史", () => {
  assert.equal(buildCloudMapGoal("有哪些事件", null), "用户问题：\n有哪些事件");
  const goal = buildCloudMapGoal("分析异常", {
    sourceTurnId: "m1",
    content: "事件标题：特朗普",
    contentType: "markdown",
  });
  assert.match(goal, /用户问题：\n分析异常/);
  assert.match(goal, /用户选中的上一轮内容：\n事件标题：特朗普/);
  assert.doesNotMatch(goal, /UI Schema|ReportDocument|components/);
});

test("引用必须来自当前会话的助手消息", () => {
  const messages = [
    { id: "u1", role: "user", content: "有哪些事件" },
    { id: "a1", role: "assistant", content: "1. **事件标题**：特朗普警告伊朗" },
  ];
  assert.equal(selectedContextBelongsToConversation(messages, {
    sourceTurnId: "a1",
    content: "特朗普警告伊朗",
    contentType: "text",
  }), true);
  assert.equal(selectedContextBelongsToConversation(messages, {
    sourceTurnId: "other",
    content: "特朗普警告伊朗",
    contentType: "text",
  }), false);
  assert.equal(selectedContextBelongsToConversation(messages, {
    sourceTurnId: "u1",
    content: "有哪些事件",
    contentType: "text",
  }), false);
});

test("事件列表保留可选字段，没有坐标时不产生点", () => {
  const text = [
    "1. **事件标题**：甲事件",
    "   - **发布时间**：2026-04-01",
    "   - **国家**：Iran",
    "2. **事件标题**：乙事件",
    "   - **重要度**：10",
    "   - **是否突发**：True",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text);
  assert.equal(adapted.blocks[0]?.type, "event-list");
  if (adapted.blocks[0]?.type !== "event-list") {
    return;
  }
  assert.equal(adapted.blocks[0].events.length, 2);
  assert.equal(adapted.blocks[0].events[0]?.fields["重要度"], undefined);
  assert.equal(adapted.blocks[0].events[1]?.fields["重要度"], "10");
  assert.equal(readCoordinatePairs(text).length, 0);
});

test("异常分析保持 Markdown，不拆成 item", () => {
  const text = "## ⚡ 威胁判断\n威胁等级：高\n\n## 🔍 关键信号分析\n- 一条信号";
  const adapted = adaptCloudMapAnswer(text);
  assert.equal(adapted.blocks[0]?.type, "markdown");
});

test("完整 item 保留空字段和剪枝项，截断 item 被舍弃", () => {
  const text = [
    "【第 1/2 步 · 制空作战参谋】",
    "--- item 1 ---",
    "sourceNodeId: node_a",
    "summary: 完整方案",
    "confidence: 85",
    "details:",
    "任务目标：完整。",
    "pruned: false",
    "riskLevel: 高",
    "--- item 2 ---",
    "sourceNodeId: node_a",
    "summary: 写到一半",
    "details:",
    "舰",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text);
  const candidates = adapted.blocks.find((block) => block.type === "candidate-list");
  assert.equal(candidates?.type, "candidate-list");
  if (candidates?.type !== "candidate-list") {
    return;
  }
  assert.equal(candidates.items.length, 1);
  assert.equal(candidates.items[0]?.pruned, false);
  assert.equal(candidates.items[0]?.sourceNodeId, "node_a");
  assert.equal(adapted.discardedCount, 1);
  assert.equal(adapted.blocks.some((block) => block.type === "discarded"), true);
});

test("坐标成对时才生成轨迹点", () => {
  const text = 'lat: 25.291831\nlon: 55.026579';
  assert.deepEqual(readCoordinatePairs(text), [{ latitude: 25.291831, longitude: 55.026579 }]);
});

test("问答节点只把已返回的步骤标为成功", () => {
  const nodes = buildCloudMapChatGraph([
    { turnId: "t1", userMessage: "有哪些事件", assistantMessage: "事件", status: "success" },
    { turnId: "t2", userMessage: "分析异常", assistantMessage: "", status: "error" },
  ]);
  assert.equal(nodes.find((node) => node.id === "events")?.status, "SUCCEEDED");
  assert.equal(nodes.find((node) => node.id === "anomaly")?.status, "FAILED");
  assert.equal(nodes.find((node) => node.id === "intent")?.status, "PENDING");
  assert.equal(nodes.find((node) => node.id === "blue")?.paintStage, "BLUE_PLAN");
});
