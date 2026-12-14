/**
 * 云图分析结果图：事件节点与引用边。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCloudMapAnalysisGraph,
  buildAnalysisEdgePath,
  collectAnalysisGraphHighlightToRoot,
  resolveAnalysisEdgeAnchors,
} from "../src/cloudmap/cloudMapAnalysisGraph.ts";

test("首轮事件列表只生成节点、不生成边", () => {
  const text = [
    "1. **事件标题**：甲",
    "2. **事件标题**：乙",
  ].join("\n");
  const { nodes, edges } = buildCloudMapAnalysisGraph([{
    turnId: "t1",
    userMessage: "有哪些事件",
    selectedContext: null,
    assistantMessage: text,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 2);
  assert.equal(edges.length, 0);
  assert.equal(nodes[0]?.layer, 0);
  assert.ok((nodes[0]?.layoutHeight ?? 0) >= 76);
  const gap = (nodes[1]?.y ?? 0) - (nodes[0]?.y ?? 0);
  assert.ok(gap >= (nodes[0]?.layoutHeight ?? 0) + 16);
});

test("长标题节点布局高度更大且纵向不共用固定步长", () => {
  const longTitle = "伊朗最高领袖莫塔巴·卡梅内称，霍尔木兹海峡的新管理团队将带来和平，并强调地区安全与合作";
  const { nodes } = buildCloudMapAnalysisGraph([{
    turnId: "t1",
    userMessage: "有哪些事件",
    selectedContext: null,
    assistantMessage: `1. **事件标题**：${longTitle}`,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 1);
  assert.ok((nodes[0]?.layoutHeight ?? 0) > 76);
});

test("异常分析只在图上挂威胁判断节点", () => {
  const analysis = [
    "## ⚡ 威胁判断",
    "威胁等级：高",
    "摘要",
    "",
    "## 🔍 关键信号分析",
    "- 信号 A",
  ].join("\n");
  const { nodes } = buildCloudMapAnalysisGraph([{
    turnId: "t2",
    userMessage: "分析异常",
    selectedContext: null,
    assistantMessage: analysis,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0]?.kind, "threat");
  assert.equal(nodes[0]?.panelSections.length, 1);
});

test("编号异常列表为每条生成一个异常节点", () => {
  const text = [
    "前言",
    "1. **伊朗最高领袖身份异常**：",
    "   - **异常点**：政治结构异常",
    "2. **美国对伊朗封锁与军事行动的持续升级**：",
    "   - **异常点**：冲突升级",
    "3. **美国国内政治压力与战争成本激增**：",
    "4. **伊朗经济严重恶化**：",
    "5. **外交渠道受阻，谈判陷入僵局**：",
  ].join("\n");
  const { nodes } = buildCloudMapAnalysisGraph([{
    turnId: "t2",
    userMessage: "分析异常",
    selectedContext: null,
    assistantMessage: text,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 5);
  assert.equal(nodes.every((node) => node.kind === "anomaly"), true);
  assert.equal(nodes[0]?.title, "伊朗最高领袖身份异常");
  assert.match(nodes[0]?.subtitle ?? "", /政治结构异常/);
});

test("item 节点角标随六步显示意图、蓝方、红方而非统一候选", () => {
  const item = [
    "--- item 1 ---",
    "summary: 意图 A",
    "confidence: 80",
    "details:",
    "内容",
    "pruned: false",
  ].join("\n");
  const baseTurn = {
    selectedContext: null,
    assistantMessage: item,
    rawResponse: null,
    status: "success" as const,
    error: null,
    createdAt: "",
  };
  const intent = buildCloudMapAnalysisGraph([{ ...baseTurn, turnId: "t_i", userMessage: "分析意图" }]);
  assert.equal(intent.nodes[0]?.kind, "intent");
  const blue = buildCloudMapAnalysisGraph([{ ...baseTurn, turnId: "t_b", userMessage: "生成蓝方方案" }]);
  assert.equal(blue.nodes[0]?.kind, "blue");
  const red = buildCloudMapAnalysisGraph([{ ...baseTurn, turnId: "t_r", userMessage: "生成红方1方案" }]);
  assert.equal(red.nodes[0]?.kind, "red");
});

test("知识库轨迹与基础设施列表节点分别标记为轨迹、基础设施", () => {
  const row = "1. **名称**: X\n   **坐标**: 1, 2";
  const infra = buildCloudMapAnalysisGraph([{
    turnId: "t1",
    userMessage: "有哪些全部的基础设施",
    selectedContext: null,
    assistantMessage: row,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(infra.nodes[0]?.kind, "infrastructure");
});

test("连线瞄点从源卡片右侧连到目标左侧", () => {
  const from = {
    id: "a",
    turnId: "t",
    blockId: "e1",
    kind: "event" as const,
    title: "A",
    subtitle: "",
    citeContent: "",
    citeContentType: "markdown" as const,
    layer: 0,
    x: 32,
    y: 40,
    layoutHeight: 80,
    pruned: false,
    geoSource: "",
    panelSections: [],
    threatDetail: null,
  };
  const to = { ...from, id: "b", blockId: "an1", kind: "anomaly" as const, layer: 1, x: 300, y: 120 };
  const anchors = resolveAnalysisEdgeAnchors(from, to);
  assert.equal(anchors.start.x, from.x + 172);
  assert.equal(anchors.end.x, to.x);
  assert.match(buildAnalysisEdgePath(from, to), /^M .+ C .+, .+, .+$/);
});

test("选中深层节点时高亮整条上游链至根", () => {
  const edges = [
    { from: "root", to: "mid" },
    { from: "mid", to: "leaf" },
    { from: "root", to: "other" },
  ];
  const { nodeIds, edgeKeys } = collectAnalysisGraphHighlightToRoot("leaf", edges);
  assert.equal(nodeIds.has("leaf"), true);
  assert.equal(nodeIds.has("mid"), true);
  assert.equal(nodeIds.has("root"), true);
  assert.equal(nodeIds.has("other"), false);
  assert.equal(edgeKeys.has("mid|leaf"), true);
  assert.equal(edgeKeys.has("root|mid"), true);
  assert.equal(edgeKeys.has("root|other"), false);
});

test("带引用的下一轮从选中事件连到分析结果", () => {
  const events = "1. **事件标题**：甲事件\n   - **国家**：IR";
  const analysis = [
    "## ⚡ 威胁判断",
    "威胁等级：中",
    "正文",
    "",
    "## 建议行动",
    "- 行动",
  ].join("\n");
  const { nodes, edges } = buildCloudMapAnalysisGraph([
    {
      turnId: "t1",
      userMessage: "有哪些事件",
      selectedContext: null,
      assistantMessage: events,
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: "",
    },
    {
      turnId: "t2",
      userMessage: "分析异常",
      selectedContext: {
        sourceTurnId: "t1",
        sourceBlockId: "event_1",
        content: "1. **事件标题**：甲事件",
        contentType: "markdown",
      },
      assistantMessage: analysis,
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: "",
    },
  ]);
  assert.equal(nodes.length, 2);
  assert.equal(edges.length, 1);
  assert.equal(edges[0]?.from, "t1|event_1");
  assert.equal(edges[0]?.to.startsWith("t2|"), true);
  assert.equal(nodes.find((node) => node.id === "t2|threat")?.layer, 1);
});

test("评估轮次 item 节点标记为 assessment", () => {
  const item = [
    "--- item 1 ---",
    "summary: 方案评估",
    "confidence: 80",
    "details:",
    "结论段落。",
    "pruned: false",
  ].join("\n");
  const { nodes } = buildCloudMapAnalysisGraph([{
    turnId: "t_eval",
    userMessage: "生成评估方案",
    selectedContext: null,
    assistantMessage: item,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0]?.kind, "assessment");
});