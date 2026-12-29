import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseCloudMapPresentation } from "../shared/cloudMapPresentation.ts";
import { parseMapReplay } from "../shared/mapReplay.ts";
import { localAnomalies } from "../scripts/cloudmapLocalDemoData.ts";
import {
  blueChapterTitles, buildBluePlan, buildFlowStage, buildRedPlan, buildTaskPresentation,
  conflictsByTask, flowConclusions, flowTaskById, localFlowStages,
  type LocalRun,
} from "../scripts/cloudmapFlowDemoData.ts";
import { buildSdkPlanDocument } from "../src/cloudmap/cloudMapSdkPlanDocument.ts";
import {
  ASSESSMENT_ACCENT, BLUE_SIDE_ACCENT, LOCAL_FLOW_STAGE_ACCENTS,
  LOCAL_FLOW_STAGE_KINDS, RED_SIDE_ACCENT,
} from "../src/cloudmap/stepAccent.ts";
import { reportDocumentSchema } from "../src/schema/reportSchema.ts";

const baseRun: LocalRun = {
  id: "local_demo_report", caseName: "对抗推演与蓝方方案样例",
  anomalies: localAnomalies, revisions: new Map(), resolvedConflicts: {},
  selectedConclusions: [], chaptersWritten: false, createdAt: 0,
};

test("7310 异常列表与轨迹回放保持完整", () => {
  assert.ok(localAnomalies.length >= 30, `异常数 ${localAnomalies.length} 不足 30`);
  assert.equal(new Set(localAnomalies.map(item => item.id)).size, localAnomalies.length);
  for (const item of localAnomalies) {
    assert.equal("error" in parseMapReplay(item.mapReplay), false, `${item.id} 轨迹回放无效`);
  }
});

test("7310 流程为 5 个节点且任务块、输入与产出符合约定", () => {
  assert.deepEqual(localFlowStages.map(stage => stage.name), [
    "意图分析", "蓝方行动计划分析", "蓝方方案定型与成文", "红方方案分析", "综合评估分析",
  ]);
  assert.deepEqual(localFlowStages.map(stage => stage.tasks.length), [5, 7, 5, 3, 4]);
  assert.equal([...flowTaskById.values()].length, 24);
  assert.deepEqual(localFlowStages[0].tasks.map(task => task.name), [
    "敌方行动轨迹分析", "敌方打击要地分析", "敌方打击要地认知分类与组合",
    "打击要地组合与要地目标排序", "构想意图推断",
  ]);
  for (const task of localFlowStages[0].tasks.slice(0, 4)) {
    assert.deepEqual(task.outputs, ["敌方打击要地候选列表"]);
  }
  assert.deepEqual(localFlowStages[0].tasks[4].outputs, ["敌方意图推断结果列表"]);
  assert.equal(localFlowStages[1].tasks[1].name, "任务包计算-冲突消除");
  assert.ok(localFlowStages[1].tasks[1].outputs.includes("需要消解的冲突列表"));
  assert.equal(localFlowStages[2].tasks[2].name, "方案层冲突消除");
  assert.ok(localFlowStages[2].tasks[2].outputs.includes("需要消解的方案级别冲突列表"));
  assert.deepEqual(localFlowStages[2].tasks[4].outputs, ["蓝方方案doc"]);
  assert.deepEqual(localFlowStages[3].tasks[2].outputs, ["红方方案doc"]);
  assert.deepEqual(localFlowStages[4].tasks.map(task => task.name), [
    "多蓝×多红结构对照矩阵", "时空与态势对齐核查", "口径红线与证据缺口复核", "补证建议与结论汇总",
  ]);
  for (const task of flowTaskById.values()) {
    assert.ok(task.inputs.length > 0 && task.outputs.length > 0, `${task.name} 缺少输入或产出`);
    assert.ok(task.depends.every(id => flowTaskById.has(id)), `${task.name} 上游任务不存在`);
  }
});

test("7310 每个流程步骤产物均通过 presentation 校验且保留图表/图谱/markdown/表格", () => {
  const kinds = new Set<string>();
  for (const stage of localFlowStages) {
    const result = buildFlowStage(stage.step_id, baseRun);
    assert.equal(result.status, "done");
    assert.equal(Object.keys(result.outputs).length, stage.tasks.length);
    for (const [key, presentation] of Object.entries(result.presentations)) {
      const parsed = parseCloudMapPresentation(presentation);
      assert.ok(parsed, `${stage.step_id}.${key} 无法通过 presentation 校验`);
      assert.equal(parsed.rejected, 0, `${stage.step_id}.${key} 存在被拒绝的 block`);
      assert.ok(parsed.blocks.length > 0);
      for (const block of parsed.blocks) kinds.add(block.type);
    }
  }
  assert.deepEqual([...kinds].sort(), ["chart", "graph", "markdown", "table"]);
  const chartBlocks = localFlowStages.flatMap(stage => stage.tasks)
    .flatMap(task => buildTaskPresentation(task).blocks.filter(block => block.type === "chart"));
  assert.ok(chartBlocks.some(block => (block.data as { kind: string }).kind === "line"));
  assert.ok(chartBlocks.some(block => (block.data as { kind: string }).kind === "bar"));
});

test("冲突消解列表支持用户选择与自动消解标识", () => {
  assert.equal(conflictsByTask.get("blue-action.package")?.length, 5);
  assert.equal(conflictsByTask.get("blue-final.conflict")?.length, 4);
  const auto = conflictsByTask.get("blue-action.package")!.filter(item => item.auto).length;
  assert.ok(auto > 0 && auto < 5, "应同时包含可自动消解与需人工确认的冲突");
  const run: LocalRun = { ...baseRun, resolvedConflicts: { "blue-action.package": ["CF-PKG-01"] } };
  const stage = buildFlowStage("blue-action-plan", run);
  const conflictKey = localFlowStages[1].tasks[1].outputKey;
  const table = stage.presentations[conflictKey].blocks.find(block => block.id === "blue-action.package-conflicts");
  assert.equal(table?.type, "table");
  if (table?.type === "table") {
    const row = table.data.rows.find(item => item.conflictId === "CF-PKG-01");
    assert.equal(row?.auto, "已消解");
  }
});

test("客户勾选结论写入蓝方方案 18 章节并通过 ReportDocument 校验", () => {
  assert.equal(blueChapterTitles.length, 18);
  assert.equal(flowConclusions.length, 18);
  assert.deepEqual([...new Set(flowConclusions.map(item => item.chapter))].sort((a, b) => a - b),
    Array.from({ length: 18 }, (_, i) => i + 1));

  const initial = buildBluePlan([]);
  assert.ok(initial.includes("## 第 0 章"));
  assert.ok(initial.includes("## 第 18 章"));
  assert.ok(initial.includes("## 附录 H"));
  assert.ok(!initial.includes("【客户勾选结论 · CON-01】"));

  const selected = ["CON-01", "CON-05", "CON-18"];
  const blue = buildBluePlan(selected);
  for (const id of selected) {
    const conclusion = flowConclusions.find(item => item.id === id)!;
    assert.ok(blue.includes(`【客户勾选结论 · ${id}】 ${conclusion.text}`));
    const chapter = blue.split(`## 第 ${conclusion.chapter} 章`)[1].split("## 第 ")[0];
    assert.ok(chapter.includes(conclusion.id), `${id} 未写入第 ${conclusion.chapter} 章`);
  }

  const run: LocalRun = { ...baseRun, selectedConclusions: selected, chaptersWritten: true };
  const finalStage = buildFlowStage("comprehensive-assessment", run);
  assert.ok(finalStage.deliverables?.blue_plan.includes("【客户勾选结论 · CON-18】"));
  assert.equal(finalStage.deliverables.blue_plan, buildBluePlan(selected, run.resolvedConflicts));
  assert.ok(finalStage.deliverables.red_plan.includes("多套红方方案文书成文"));
  assert.ok(buildRedPlan().includes("## 第 0 章"));

  const document = buildSdkPlanDocument({
    kind: "blue", plan: finalStage.deliverables.blue_plan,
    runId: baseRun.id, caseName: baseRun.caseName, anomalyIds: localAnomalies.map(item => item.id),
  });
  assert.equal(reportDocumentSchema.safeParse(document).success, true);
  assert.ok(document.sections.length >= 19);
  assert.ok(document.sections[1].blocks.some(block =>
    block.type === "paragraph" && block.content.includes("【客户勾选结论 · CON-01】")));
});

test("7310 流程按蓝方 / 红方 / 评估报告三类业务色着色", () => {
  assert.equal(BLUE_SIDE_ACCENT, "#409eff");
  assert.equal(RED_SIDE_ACCENT, "#f56c6c");
  assert.equal(ASSESSMENT_ACCENT, "#67c23a");
  assert.equal(LOCAL_FLOW_STAGE_ACCENTS["blue-action-plan"], BLUE_SIDE_ACCENT);
  assert.equal(LOCAL_FLOW_STAGE_ACCENTS["blue-plan-finalize"], BLUE_SIDE_ACCENT);
  assert.equal(LOCAL_FLOW_STAGE_ACCENTS["red-plan-analysis"], RED_SIDE_ACCENT);
  assert.equal(LOCAL_FLOW_STAGE_ACCENTS["intent-analysis"], ASSESSMENT_ACCENT);
  assert.equal(LOCAL_FLOW_STAGE_ACCENTS["comprehensive-assessment"], ASSESSMENT_ACCENT);
  assert.equal(LOCAL_FLOW_STAGE_KINDS["blue-action-plan"], "blue");
  assert.equal(LOCAL_FLOW_STAGE_KINDS["red-plan-analysis"], "red");
  assert.equal(LOCAL_FLOW_STAGE_KINDS["comprehensive-assessment"], "assessment");
});

test("7310 右侧面板不渲染原始 Markdown 输出块", () => {
  const nodePanel = readFileSync(new URL("../src/cloudmap/CloudMapNodePropertyPanel.vue", import.meta.url), "utf8");
  const flowPanel = readFileSync(new URL("../src/cloudmap/CloudMapLocalFlowPanel.vue", import.meta.url), "utf8");
  assert.ok(!flowPanel.includes("原始 Markdown"));
  const matches = nodePanel.match(/<section[^>]*>[\s\S]{0,120}?原始 Markdown/g) ?? [];
  assert.equal(matches.length, 2);
  for (const section of matches) assert.ok(section.includes("!localFlowDemoEnabled"), section);
});

test("7310 关系图渲染子任务竖向箭头与跨阶段曲线箭头", () => {
  const workspace = readFileSync(new URL("../src/cloudmap/CloudMapWorkspace.vue", import.meta.url), "utf8");
  assert.ok(workspace.includes('class="flow-vertical"'));
  assert.ok(workspace.includes('class="flow-cross"'));
  assert.ok(workspace.includes("localFlowDemoEnabled && (flowArrows.vertical.length || flowArrows.cross.length)"));
  assert.ok(workspace.includes("C ${sx} ${c1y}, ${tx} ${c2y}, ${tx} ${ty}"));
});

test("7310 状态文字按状态着色，不随阶段业务色变化", () => {
  const workspace = readFileSync(new URL("../src/cloudmap/CloudMapWorkspace.vue", import.meta.url), "utf8");
  const flowPanel = readFileSync(new URL("../src/cloudmap/CloudMapLocalFlowPanel.vue", import.meta.url), "utf8");
  assert.ok(workspace.includes('.demo-steps button[data-status="done"] small { color: var(--el-color-success); }'));
  assert.ok(!workspace.includes('local-flow-theme .demo-steps button[data-status="done"] small'));
  assert.ok(flowPanel.includes('.lf-stages button[data-status="done"] small { color: var(--el-color-success); }'));
  assert.ok(!flowPanel.includes('[data-status="done"] small { color: var(--stage-color'));
});
