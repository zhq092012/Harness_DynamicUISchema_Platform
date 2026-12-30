import assert from "node:assert/strict";
import test from "node:test";
import {
  readStoredGenerationMode,
  writeStoredGenerationMode,
} from "../src/agent/generationMode.ts";
import {
  harnessGenerationModeTag,
  inferGenerationModeFromMessage,
  parseGenerationMode,
  resolvePreferBusinessReport,
} from "../shared/agent/generationMode.ts";
import {
  composeHarnessGoal,
  CURRENT_SCHEMA_DATA_BEGIN,
  CURRENT_SCHEMA_DATA_END,
  HARNESS_ARTIFACT_MODE_REPORT,
  REPORT_SESSION_CONTEXT_BEGIN,
  REPORT_SESSION_CONTEXT_END,
} from "../server/composeAgentGoal.ts";
import { classifyArtifactRoot } from "../src/agent/artifacts.ts";
import { GENERATION_MODES } from "../shared/agent/generationMode.ts";

test("统一大屏与静态 HTML 模式可选择，旧模式仍可读取并迁移", () => {
  assert.ok(GENERATION_MODES.includes("dashboard"));
  assert.ok(GENERATION_MODES.includes("static-html"));
  assert.ok(!GENERATION_MODES.includes("data-dashboard"));
  assert.ok(!GENERATION_MODES.includes("situation-dashboard"));
  assert.ok(!GENERATION_MODES.includes("cloudmap"));
  assert.equal(readStoredGenerationMode({ getItem: () => "data-dashboard" }), "dashboard");
  assert.equal(readStoredGenerationMode({ getItem: () => "situation-dashboard" }), "dashboard");
  assert.equal(parseGenerationMode("data-dashboard"), "data-dashboard");
});

test("静态 HTML 目标不会混入 UI Schema 协议", () => {
  const goal = composeHarnessGoal("用内嵌数据做页面", { version: "1.0", title: "旧页", components: [] }, { generationMode: "static-html" });
  assert.match(goal, /<!doctype html>/i);
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
  assert.doesNotMatch(goal, /只输出修改后的完整 UI Schema/);
  assert.match(composeHarnessGoal("地图监控", null, { generationMode: "dashboard" }), /统一监控大屏/);
});

test("生成模式可以写入并在刷新后读回", () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem(key: string) {
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      memory.set(key, value);
    },
  };
  assert.equal(readStoredGenerationMode(storage), undefined);
  writeStoredGenerationMode(storage, "cloudmap");
  assert.equal(readStoredGenerationMode(storage), "dashboard");
  memory.set("harness.generationMode", "not-a-mode");
  assert.equal(readStoredGenerationMode(storage), undefined);
});

test("parseGenerationMode 接受合法值含 assistant-chat", () => {
  assert.equal(parseGenerationMode("report"), "report");
  assert.equal(parseGenerationMode(" data-dashboard "), "data-dashboard");
  assert.equal(parseGenerationMode("situation-dashboard"), "situation-dashboard");
  assert.equal(parseGenerationMode("assistant-chat"), "assistant-chat");
  assert.equal(parseGenerationMode("cloudmap"), "cloudmap");
  assert.equal(parseGenerationMode("invalid"), undefined);
});

test("inferGenerationModeFromMessage 区分大屏与报告", () => {
  assert.equal(inferGenerationModeFromMessage("生成监控大屏"), "data-dashboard");
  assert.equal(inferGenerationModeFromMessage("写一份卫星态势报告"), "report");
  assert.equal(inferGenerationModeFromMessage("地图上显示轨迹并播放"), "situation-dashboard");
  assert.equal(inferGenerationModeFromMessage("进入云图分析异常"), undefined);
});

test("resolvePreferBusinessReport 显式 report 覆盖普通建站文案", () => {
  assert.equal(
    resolvePreferBusinessReport({ generationMode: "report", message: "生成页面" }),
    true,
  );
  assert.equal(
    resolvePreferBusinessReport({
      generationMode: "data-dashboard",
      message: "生成卫星运行分析报告",
    }),
    false,
  );
});

test("显式 data-dashboard 写入 goal 标记与 Skill 约束", () => {
  const tag = harnessGenerationModeTag("data-dashboard");
  const goal = composeHarnessGoal("指标总览与趋势", null, { generationMode: "data-dashboard" });
  assert.ok(goal.includes(tag));
  assert.match(goal, /data-dashboard-design/);
  assert.ok(!goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
});

test("显式 report 强制 ReportDocument 约束", () => {
  const goal = composeHarnessGoal("建站", null, { generationMode: "report" });
  assert.ok(goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
  assert.match(goal, /get_business_report_definition/);
});

test("显式 situation-dashboard 禁止默认报告分支", () => {
  const goal = composeHarnessGoal("卫星态势运行情况分析", null, {
    generationMode: "situation-dashboard",
  });
  assert.match(goal, /satellite-situation-design/);
  assert.ok(!goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
});

test("mode 缺失时从措辞推断 data-dashboard 并写入标记", () => {
  const goal = composeHarnessGoal("做一个运营监控指标大盘", null);
  assert.match(goal, /<<<HARNESS_GENERATION_MODE:data-dashboard>>>/);
  assert.match(goal, /data-dashboard-design/);
});

test("mode 缺失时报告意图仍走 ReportDocument 分支", () => {
  const goal = composeHarnessGoal("整理一份卫星运行分析报告", null);
  assert.ok(goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
  assert.doesNotMatch(goal, /<<<HARNESS_GENERATION_MODE:data-dashboard>>>/);
});

test("报告模式与 CURRENT_UI_SCHEMA 增量协议隔离", () => {
  const goal = composeHarnessGoal(
    "生成报告",
    { version: "1.0", title: "页", components: [] },
    { generationMode: "report" },
  );
  assert.ok(goal.includes(REPORT_SESSION_CONTEXT_BEGIN));
  assert.ok(!goal.includes(CURRENT_SCHEMA_DATA_BEGIN));
  assert.match(goal, /不得按页面模式增量修改/);
});

test("页面增量修改在显式 data-dashboard 下仍使用 CURRENT_UI_SCHEMA 数据块", () => {
  const goal = composeHarnessGoal(
    "增加折线图",
    { version: "1.0", title: "大屏", components: [] },
    { generationMode: "data-dashboard" },
  );
  assert.ok(goal.includes(CURRENT_SCHEMA_DATA_BEGIN));
  assert.ok(goal.includes(CURRENT_SCHEMA_DATA_END));
  assert.ok(!goal.includes(REPORT_SESSION_CONTEXT_BEGIN));
  assert.ok(!goal.includes(REPORT_SESSION_CONTEXT_END));
});

test("显式 cloudmap 不走态势大屏或报告", () => {
  assert.equal(
    resolvePreferBusinessReport({ generationMode: "cloudmap", message: "生成卫星态势报告" }),
    false,
  );
  const goal = composeHarnessGoal("查询云图异常", null, { generationMode: "cloudmap" });
  assert.match(goal, /<<<HARNESS_GENERATION_MODE:cloudmap>>>/);
  assert.doesNotMatch(goal, /satellite-situation-design/);
  assert.ok(!goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
});

test("产物类型：UI Schema 根为 ui-schema，ReportDocument 为 business-report", () => {
  assert.equal(
    classifyArtifactRoot({ version: "1.0", title: "t", components: [] }),
    "ui-schema",
  );
  assert.equal(
    classifyArtifactRoot({
      version: "1.0",
      type: "business-report",
      metadata: { id: "r1", title: "报告" },
      sections: [{ id: "s1", title: "章", blocks: [] }],
    }),
    "business-report",
  );
});
