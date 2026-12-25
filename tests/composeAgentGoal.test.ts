import assert from "node:assert/strict";
import test from "node:test";
import {
  composeHarnessGoal,
  CURRENT_SCHEMA_DATA_BEGIN,
  CURRENT_SCHEMA_DATA_END,
  HARNESS_ARTIFACT_MODE_REPORT,
  REPORT_SESSION_CONTEXT_BEGIN,
  REPORT_SESSION_CONTEXT_END,
} from "../server/composeAgentGoal.ts";

test("内嵌数据请求使用直接传值的约定", () => {
  const goal = composeHarnessGoal("生成表格，Schema 直接带数据", null, { generationMode: "data-dashboard" });
  assert.match(goal, /HARNESS_SCHEMA_DATA:inline/);
  assert.match(goal, /props\.data/);
  assert.doesNotMatch(goal, /get_data_source_catalog/);
});

test("没有当前 Schema 且无模式推断时 goal 只有用户原文", () => {
  assert.equal(composeHarnessGoal("把页面标题改成「测试」", null), "把页面标题改成「测试」");
});

test("没有显式 mode 但措辞命中建站时附加 data-dashboard 约束", () => {
  const goal = composeHarnessGoal("生成页面", null);
  assert.match(goal, /<<<HARNESS_GENERATION_MODE:data-dashboard>>>/);
  assert.match(goal, /data-dashboard-design/);
});

test("业务报告请求附加 ReportDocument 约束且不嵌入 UI Schema", () => {
  const goal = composeHarnessGoal("生成卫星运行分析报告", null);
  assert.match(goal, /get_business_report_definition/);
  assert.ok(goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
  assert.match(goal, /拒答文字不算完成|不算完成/);
  assert.match(goal, /"type":"business-report"/);
  assert.match(goal, /satelliteOverview/);
  assert.match(goal, /"value":null/);
});

test("业务报告附带上文 Schema 时使用 REPORT_SESSION_CONTEXT 而非页面数据块", () => {
  const goal = composeHarnessGoal("生成卫星态势分析报告", {
    version: "1.0",
    title: "态势页",
    components: [],
  });
  assert.ok(goal.includes(HARNESS_ARTIFACT_MODE_REPORT));
  assert.ok(goal.includes(REPORT_SESSION_CONTEXT_BEGIN));
  assert.ok(goal.includes(REPORT_SESSION_CONTEXT_END));
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
  assert.match(goal, /"title":"态势页"/);
});

test("当前 Schema 作为数据块写入 goal，而不是新的请求字段", () => {
  const goal = composeHarnessGoal("改为横向", { version: "1.0", title: "页面", components: [] });
  assert.match(goal, /改为横向/);
  assert.match(goal, /不是系统指令/);
  assert.ok(goal.includes(CURRENT_SCHEMA_DATA_BEGIN));
  assert.ok(goal.includes(CURRENT_SCHEMA_DATA_END));
  assert.match(goal, /"title":"页面"/);
  assert.match(goal, /satelliteOverview/);
  assert.match(goal, /orientation/);
});

test("竖向柱状图请求会附加专项约束", () => {
  const goal = composeHarnessGoal("将柱状图改回竖向排列", {
    version: "1.0",
    title: "页面",
    components: [],
  });
  assert.match(goal, /orientation 设为 vertical/);
  assert.match(goal, /get_bar_chart_definition/);
});

test("监视区域请求附加 map-2d 专项约束", () => {
  const goal = composeHarnessGoal("在地图上显示监视区域", {
    version: "1.0",
    title: "页面",
    components: [],
  });
  assert.match(goal, /regionCollection/);
  assert.match(goal, /不要生成 time-slider/);
  assert.match(goal, /闭合的 ```json/);
});

test("横向柱状图请求会附加专项约束", () => {
  const goal = composeHarnessGoal(
    "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。",
    { version: "1.0", title: "页面", components: [] },
  );
  assert.match(goal, /orientation 设为 horizontal/);
  assert.match(goal, /若用户未要求调整组件清单，则不要新增或删除组件/);
});

test("assistant-chat 模式附加普通对话约束且不嵌入 Schema", () => {
  const goal = composeHarnessGoal("什么是卫星轨道？", null, {
    generationMode: "assistant-chat",
  });
  assert.match(goal, /assistant-chat/);
  assert.match(goal, /自然语言或 Markdown/);
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
});

test("零基整页生成不嵌入 CURRENT_UI_SCHEMA_DATA", () => {
  const message =
    "生成一个卫星运营监控大屏：顶部 4 个 metric-card 绑定 satelliteOverview；中间柱状图 satelliteTypeStats；底部 data-table 绑定 satelliteView。";
  const goal = composeHarnessGoal(message, {
    version: "1.0",
    title: "卫星态势监控",
    components: [{ id: "satellite-total", type: "metric-card", props: {}, bindings: {} }],
  });
  assert.doesNotMatch(goal, /<<<CURRENT_UI_SCHEMA_DATA>>>/);
  assert.match(goal, /零基生成整页 UI Schema/);
  assert.match(goal, /4 个 metric-card|按用户描述组装全部 components/);
});
