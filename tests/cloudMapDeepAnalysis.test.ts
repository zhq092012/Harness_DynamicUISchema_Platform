/**
 * 云图 15 步 SDK 适配与红蓝文书模板嵌套。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  bindingOf,
  buildSdkGraphArtifacts,
  computeStepProgress,
  DEEP_ANALYSIS_STEP_BINDINGS,
  DEEP_ANALYSIS_STEP_ORDER,
  parseSdkOutputMarkdown,
  mergeStepResults,
  resultsFromServerResult,
  toSdkAnomalies,
  type DeepAnalysisStepResult,
} from "../src/cloudmap/cloudMapDeepAnalysis.ts";
import {
  buildSdkAssessmentDocument,
  buildSdkPlanDocument,
  parseSdkPlanChapters,
} from "../src/cloudmap/cloudMapSdkPlanDocument.ts";

function result(stepId: string, status: string, outputs: Record<string, string>): DeepAnalysisStepResult {
  return {
    stepId, name: stepId, status, outputs, failed: [], missing: [], calls: [],
    elapsed: 1, nextStep: "", progress: 0.1, at: 0,
  };
}

test("15 步绑定覆盖全部 step_id，并映射到现有七步与异常输入列", () => {
  assert.equal(DEEP_ANALYSIS_STEP_ORDER.length, 15);
  assert.equal(Object.keys(DEEP_ANALYSIS_STEP_BINDINGS).length, 15);
  assert.deepEqual(DEEP_ANALYSIS_STEP_ORDER.map((id) => bindingOf(id).localStage),
    [-1, 0, 1, 2, 2, 2, 3, 4, 4, 4, 5, 5, 5, 6, 6]);
  assert.match(bindingOf("blue_chapters").outputMapping, /BLUE\.ch/);
  assert.match(bindingOf("red_chapters").outputMapping, /RED\.ch/);
  assert.match(bindingOf("total").outputMapping, /deliverables/);
});

test("进度按 15 步计算而不是按 Agent 调用数", () => {
  const steps = DEEP_ANALYSIS_STEP_ORDER.map((stepId, index) => ({
    step_id: stepId,
    status: index < 5 ? "done" : index === 5 ? "running" : "pending",
  }));
  assert.deepEqual(computeStepProgress(steps, DEEP_ANALYSIS_STEP_ORDER[5], 15), {
    done: 6, total: 15, percent: 6 / 15,
  });
  assert.equal(computeStepProgress(steps, DEEP_ANALYSIS_STEP_ORDER[6], 15).done, 5);
  assert.equal(computeStepProgress([], "", 15).done, 0);
});

test("刷新后从服务端 result 还原每步结果与调用明细", () => {
  const restored = resultsFromServerResult({
    stages: [
      { stage: "S0 异常输入", step_id: "s0", outputs: { "S0.snapshot": "异常快照" } },
      { stage: "S1 目标判性", step_id: "s1", outputs: { "S1.rol_air": "空中目标" } },
    ],
    calls: [
      { stage: "s0", key: "S0.snapshot", status: "done", elapsed: 2, answer: "异常快照" },
      { stage: "s1", key: "S1.rol_air", status: "error", error: "超时", elapsed: 1 },
    ],
  });
  assert.equal(Object.keys(restored).length, 2);
  assert.equal(restored.s0?.status, "done");
  assert.equal(restored.s0?.outputs["S0.snapshot"], "异常快照");
  assert.equal(restored.s0?.calls[0]?.answer, "异常快照");
  assert.equal(restored.s1?.status, "error");
  assert.equal(restored.s1?.failed[0]?.key, "S1.rol_air");

  const merged = mergeStepResults({
    s0: { ...restored.s0!, status: "partial", outputs: { "S0.local": "本地中间结果" } },
  }, restored);
  assert.equal(merged.s0?.status, "partial");
  assert.equal(merged.s0?.outputs["S0.local"], "本地中间结果");
  assert.equal(merged.s0?.outputs["S0.snapshot"], "异常快照");
  assert.equal(merged.s1?.stepId, "s1");
});

test("云图异常映射为 SDK anomalies，不补造缺失字段", () => {
  const rows = toSdkAnomalies([{ id: "AN-1", name: "浮标", summary: "时间偏移", source: "", window: "", regionId: "" }]);
  assert.deepEqual(rows, [{ id: "AN-1", source: "云图内置案例", time: "", object: "未标注区域", desc: "浮标：时间偏移" }]);
});

test("结构化产物可独立成节点，恢复不会用旧版本覆盖新事件", () => {
  const data = { columns: [{ key: "status", label: "状态" }], rows: [{ id: "r1", status: "已归档" }] };
  const blocks = [
    { id: "table", type: "table", data },
    { id: "chart", type: "chart", data: { kind: "bar", categories: ["已归档"], series: [{ name: "记录数", values: [1] }] } },
    { id: "invalid", type: "graph", data: {
      nodes: [{ id: "r1", label: "记录 1", type: "record" }],
      edges: [{ id: "e1", source: "r1", target: "missing", type: "belongs_to" }],
    } },
    { id: "table", type: "markdown", data: { text: "重复 ID" } },
  ];
  const restored = (revision: number) => resultsFromServerResult({
    stages: [{ step_id: "s0", presentations: { records: { version: 1, revision, blocks } } }],
  });
  const current = mergeStepResults(restored(3), restored(2));
  const [node] = buildSdkGraphArtifacts(current, []);
  assert.equal(node.outputKey, "records");
  assert.deepEqual(node.outputs, {});
  assert.equal(node.presentation?.revision, 3);
  assert.deepEqual(node.presentation?.blocks.map(block => block.type), ["table", "chart"]);
  assert.deepEqual(node.presentation?.blocks[0].data, data);
  assert.equal(node.presentation?.rejected, 2);
  assert.equal(mergeStepResults(current, restored(4)).s0.presentations?.records.revision, 4);
});

test("每个输出 key 投影为独立关系图节点，相邻阶段产物左右连线", () => {
  const artifacts = buildSdkGraphArtifacts({
    s0: result("s0", "done", { "S0.snapshot": "异常快照" }),
    s1: result("s1", "done", {
      "S1.rol_air": "**空中装备类别判断**：候选—隐身战略轰炸机",
      "S1.rol_ground": "**地面装备类别判断**：候选—机动发射车",
      "S1.characterize": "目标判性",
    }),
    s2: result("s2", "done", { "S2.corridor": "通道摘要" }),
    blue_chapters: result("blue_chapters", "partial", { "S5.plan_doc": "蓝方方案" }),
  }, ["AN-1"]);
  assert.equal(artifacts.length, 6);
  assert.equal(artifacts[0]?.stage, -1);
  assert.deepEqual(artifacts[0]?.sourceRefs, ["AN-1"]);
  assert.equal(artifacts[1]?.stepId, "s1");
  assert.equal(artifacts[1]?.outputKey, "S1.rol_air");
  assert.equal(artifacts[1]?.name, "空中装备类别判断");
  assert.deepEqual(artifacts[1]?.sourceRefs, ["SDK.S0.S0.snapshot"]);
  const s1Refs = artifacts.filter((item) => item.stepId === "s1").map((item) => item.ref);
  assert.deepEqual(artifacts.find((item) => item.stepId === "s2")?.sourceRefs, s1Refs);
  assert.equal(artifacts.at(-1)?.stage, 4);
  assert.equal(artifacts.at(-1)?.status, "partial");
  assert.equal(artifacts.at(-1)?.outputs["S5.plan_doc"], "蓝方方案");
});

test("无异常 ID 时预览蓝红方案与综合评估不因版本链自引用而栈溢出", () => {
  const ctx = {
    runId: "dar_test",
    caseName: "铁穹-2026",
    query: undefined,
    artifacts: [],
    anomalyIds: [],
  };
  const plan = "## 第 0 章 · 文档总则\n生成正文。";
  for (const kind of ["blue", "red"] as const) {
    const doc = buildSdkPlanDocument({ ...ctx, kind, plan });
    assert.equal(doc.sections.length, 27);
    assert.ok(JSON.stringify(doc.sections).includes("生成正文"));
  }
  const assessment = buildSdkAssessmentDocument({ ...ctx, assessment: { summary: "评估正文" } });
  assert.equal(assessment.sections.length, 5);
});

test("SDK 案例的未知异常 ID 不会让预览因空证据表格报错", () => {
  // 铁穹 / 史诗怒吼的 SDK 异常 ID 不在内置演示数据里，evidence 为空时
  // 正文表格 rows 为空会触发 reportSchema「至少 1 行」校验失败。
  const plan = "## 第 0 章 · 总则\n生成正文。";
  for (const kind of ["blue", "red"] as const) {
    const doc = buildSdkPlanDocument({
      kind, plan, runId: "dar_unknown_ids", caseName: "铁穹-2026",
      anomalyIds: ["IRON-DOME-EVT-01", "EPIC-ROAR-EVT-02"],
    });
    assert.equal(doc.sections.length, 27);
    assert.ok(JSON.stringify(doc.sections).includes("生成正文"));
  }
});

test("SDK 输出按 Markdown 键值与标题解析成节点字段和正文分节", () => {
  const parsed = parseSdkOutputMarkdown("s1.rol_rocket",
    "**导弹类别判断**：候选—中远程弹道导弹\n## 依据\n观测到中远程弹道导弹与高超音速滑翔飞行器组合。");
  assert.equal(parsed.name, "导弹类别判断");
  assert.deepEqual(parsed.fields[0], ["输出 key", "s1.rol_rocket"]);
  assert.deepEqual(parsed.fields[1], ["导弹类别判断", "候选—中远程弹道导弹"]);
  assert.equal(parsed.sections.at(-1)?.title, "依据");
  assert.match(parsed.sections.at(-1)?.content ?? "", /高超音速滑翔飞行器/);
});

test("SDK 章节按第 0–18 章与附录 A–H 拆分成模板同号章节", () => {
  const chapters = parseSdkPlanChapters("## 第 0 章 · 总则\n正文一\n## 第 3 章 · 任务\n正文三\n## 附录 A · 术语\n术语表");
  assert.deepEqual(chapters.map((item) => item.key), ["0", "3", "A"]);
  assert.equal(chapters[0]?.body.join("\n"), "正文一");
  assert.equal(chapters[2]?.title, "附录 A · 术语");
});

test("SDK 报告保留 Markdown 表格前后的空行和正文标题", () => {
  const body = "### 1.1 时间窗口\n\n说明\n\n| 项目 | 状态 |\n| --- | --- |\n| 基准 | 已确认 |\n\n下一节";
  const document = buildSdkPlanDocument({ kind: "red", plan: `## 第 1 章 · 环境\n${body}`, runId: "markdown" });
  const block = document.sections[1]!.blocks.at(-1);
  assert.equal(block?.type, "paragraph");
  if (block?.type === "paragraph") assert.equal(block.content, body);
});

test("蓝方方案正文嵌套进现有 27 章模板，并保留模板表格与版本引用", () => {
  const plan = "## 第 0 章 · 总则\n## 第 3 章 · 任务\n蓝方正文\n## 附录 A · 术语\n蓝方术语";
  const document = buildSdkPlanDocument({ kind: "blue", plan, runId: "run-1", anomalyIds: ["AN-DEMO-01"] });
  assert.equal(document.sections.length, 27);
  assert.match(document.sections[0]!.title, /第 0 章/);
  assert.match(document.sections[0]!.description, /SDK：第 0 章/);
  assert.equal(document.sections[3]!.blocks.at(-1)?.type, "paragraph");
  assert.match(JSON.stringify(document.sections[3]!.blocks.at(-1)), /蓝方正文/);
  assert.match(JSON.stringify(document.sections[19]!.blocks.at(-1)), /蓝方术语/);
  assert.ok(document.sections.some((section) => section.blocks.some((block) => block.type === "table")));
  assert.match(document.metadata.reportNo ?? "", /run-1/);
});

test("红方方案与综合评估沿用同一模板并写入 SDK 返回正文", () => {
  const red = buildSdkPlanDocument({
    kind: "red", plan: "## 第 0 章 · 总则\n红方应对", runId: "run-2", anomalyIds: ["AN-DEMO-01"],
  });
  assert.equal(red.sections.length, 27);
  assert.match(JSON.stringify(red.sections[0]!.blocks.at(-1)), /红方应对/);

  const assessment = buildSdkAssessmentDocument({
    assessment: { consistency: "一致性结论", adversary: "对抗推演", summary: "总结果" },
    runId: "run-2", anomalyIds: ["AN-DEMO-01"],
  });
  assert.equal(assessment.sections.length, 5);
  assert.match(JSON.stringify(assessment.sections[0]!.blocks.at(-1)), /一致性结论/);
  assert.match(JSON.stringify(assessment.sections[2]!.blocks.at(-1)), /总结果/);
});
