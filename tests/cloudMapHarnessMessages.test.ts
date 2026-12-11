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

test("buildSyncedSelectedContext 带 event 块 id", () => {
  const ctx = buildSyncedSelectedContext("3. **事件标题**：霍尔木兹", "a1");
  assert.equal(ctx.sourceTurnId, "harness_a1");
  assert.equal(ctx.sourceBlockId, "event_3");
  assert.equal(inferCloudMapEventBlockId("2. **事件标题**：x"), "event_2");
});