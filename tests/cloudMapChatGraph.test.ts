/**
 * 云图六步问答图：步骤匹配与串行闸门。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCloudMapChatGraph,
  canExecuteCloudMapStage,
  dropCloudMapTurnsFromStage,
  matchesCloudMapChatStage,
} from "../src/cloudmap/cloudMapChatGraph.ts";

test("异常分析识别「分析当前事件有哪些异常」问法", () => {
  assert.equal(
    matchesCloudMapChatStage("anomaly", "分析当前事件有哪些异常？"),
    true,
  );
  const graph = buildCloudMapChatGraph([
    { turnId: "t1", userMessage: "有哪些事件", assistantMessage: "e", status: "success" },
    {
      turnId: "t2",
      userMessage: "分析当前事件有哪些异常？",
      assistantMessage: "a",
      status: "success",
    },
    { turnId: "t3", userMessage: "分析意图", assistantMessage: "i", status: "success" },
  ]);
  assert.equal(graph.find((node) => node.id === "anomaly")?.status, "SUCCEEDED");
  assert.equal(graph.find((node) => node.id === "intent")?.status, "SUCCEEDED");
});

test("上一步未完成时后续步骤显示 PENDING 且不可发送", () => {
  const graph = buildCloudMapChatGraph([
    { turnId: "t1", userMessage: "有哪些事件", assistantMessage: "e", status: "success" },
    { turnId: "t3", userMessage: "分析意图", assistantMessage: "i", status: "success" },
  ]);
  assert.equal(graph.find((node) => node.id === "anomaly")?.status, "PENDING");
  assert.equal(graph.find((node) => node.id === "intent")?.status, "PENDING");
  const gate = canExecuteCloudMapStage("intent", []);
  assert.equal(gate.ok, false);
});

test("重跑异常分析时去掉异常及之后各轮", () => {
  const turns = [
    { turnId: "t1", userMessage: "有哪些事件", assistantMessage: "e", status: "success" as const },
    { turnId: "t2", userMessage: "分析异常", assistantMessage: "a", status: "success" as const },
    { turnId: "t3", userMessage: "分析意图", assistantMessage: "i", status: "success" as const },
  ];
  const kept = dropCloudMapTurnsFromStage(turns, "anomaly");
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.turnId, "t1");
});

test("执行中步骤后一步不可进入", () => {
  const turns = [
    { turnId: "t1", userMessage: "有哪些事件", assistantMessage: "e", status: "success" as const },
    { turnId: "t2", userMessage: "分析异常", assistantMessage: "", status: "loading" as const },
  ];
  const gate = canExecuteCloudMapStage("intent", turns);
  assert.equal(gate.ok, false);
  assert.match(gate.reason ?? "", /异常分析/);
});