/**
 * 云图 Harness goal 解析与步骤标签。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  cloudMapStepLabel,
  parseCloudMapUserGoal,
  buildSyncedSelectedContext,
  inferCloudMapEventBlockId,
  inferCitationSourceBlockId,
  readHarnessAssistantAnswer,
} from "../src/cloudmap/cloudMapHarnessMessages.ts";

test("cloudMapStepLabel 区分事件、异常与意图", () => {
  assert.equal(cloudMapStepLabel("有哪些事件"), "事件");
  assert.equal(cloudMapStepLabel("分析当前事件有哪些异常？"), "异常分析");
  assert.equal(cloudMapStepLabel("分析意图"), "意图");
});

test("parseCloudMapUserGoal 拆出问题与引用", () => {
  const parsed = parseCloudMapUserGoal(
    "用户问题：\n分析异常\n\n用户选中的上一轮内容：\n3. **事件标题**：甲",
  );
  assert.ok(parsed);
  assert.equal(parsed?.question, "分析异常");
  assert.match(parsed?.citation ?? "", /事件标题/);
});

test("readHarnessAssistantAnswer 在 fullContent 更长时取完整正文", () => {
  const preview = "【第 1/2 步 · 制空防御参谋】 --- item 1 --- summary: 预览截断";
  const full = `${preview}\n\n【第 2/2 步 · COA】\n--- item 1 ---\nsummary: 方案完整\npruned: false`;
  const answer = readHarnessAssistantAnswer({
    role: "assistant",
    content: preview,
    fullContent: full,
  });
  assert.match(answer ?? "", /【第 2\/2 步/);
  assert.match(answer ?? "", /方案完整/);
});

test("buildSyncedSelectedContext 带 event 块 id", () => {
  const ctx = buildSyncedSelectedContext("3. **事件标题**：霍尔木兹", "a1");
  assert.equal(ctx.sourceTurnId, "harness_a1");
  assert.equal(ctx.sourceBlockId, "event_3");
  assert.equal(inferCloudMapEventBlockId("2. **事件标题**：x"), "event_2");
});

test("inferCitationSourceBlockId 识别威胁与 item 块", () => {
  const anomaly = [
    "## ⚡ 威胁判断",
    "威胁等级：高",
    "摘要正文",
  ].join("\n");
  assert.equal(inferCitationSourceBlockId("威胁等级：高", anomaly, "分析异常"), "threat");
  const intentItem = [
    "--- item 1 ---",
    "summary: 意图甲",
    "confidence: 80",
    "details:",
    "研判",
    "pruned: false",
  ].join("\n");
  assert.equal(inferCitationSourceBlockId("意图甲", intentItem, "分析意图"), "1_1");
});