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
import {
  analysisGraphShouldShowMapPane,
  buildCloudMapAgentMapCollections,
  readCloudMapAircraftSnapshot,
} from "../src/cloudmap/cloudMapAgentMapGeo.ts";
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
    sourceTurnId: "local_1",
    content: "特朗普警告伊朗",
    contentType: "text",
  }), true);
  assert.equal(selectedContextBelongsToConversation([
    ...messages,
    { id: "a2", role: "assistant", content: "另一段回答" },
  ], {
    sourceTurnId: "a2",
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

test("云图知识库编号小节解析为 event-list 并上图事件节点", () => {
  const text = [
    "相关事件与态势如下：",
    "",
    "1. **演习总体规划**",
    "   - 演习分为三个阶段。",
    "   - 来源：云图台湾知识库，事件编号 TW-HG41-001，发布时间 2025-04-02，来源为台防务部门记者会。",
    "",
    "2. **后备动员与兵力验证**",
    "   - 来源：云图台湾知识库，事件编号 TW-HG41-005，发布时间 2025-07-05 至 2025-07-18。",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text);
  assert.equal(adapted.blocks[0]?.type, "event-list");
  if (adapted.blocks[0]?.type !== "event-list") {
    return;
  }
  assert.equal(adapted.blocks[0].events.length, 2);
  assert.equal(adapted.blocks[0].events[0]?.title, "演习总体规划");
  assert.equal(adapted.blocks[0].events[0]?.fields["事件编号"], "TW-HG41-001");
  const graph = buildCloudMapChatGraph([{
    turnId: "t1",
    userMessage: "台湾事件汉光41号",
    assistantMessage: text,
    status: "success",
  }]);
  assert.equal(graph.find((node) => node.id === "events")?.status, "SUCCEEDED");
});

test("异常分析轮次含来源但无事件编号时解析为 anomaly-item-list", () => {
  const text = [
    "1. **演习课目与实战脱节**",
    "   - 说明段落",
    "   - 来源：台媒报道",
    "2. **车辆事故频发**",
    "   - 来源：综合报道",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text, { userMessage: "分析当前事件有哪些异常？" });
  assert.equal(adapted.blocks[0]?.type, "anomaly-item-list");
  if (adapted.blocks[0]?.type !== "anomaly-item-list") {
    return;
  }
  assert.equal(adapted.blocks[0].items.length, 2);
});

test("编号异常列表拆成多条可上图的 anomaly-item-list", () => {
  const text = "1. **甲异常**：\n**异常点**：一点\n2. **乙异常**：";
  const adapted = adaptCloudMapAnswer(text);
  assert.equal(adapted.blocks[0]?.type, "anomaly-item-list");
  if (adapted.blocks[0]?.type !== "anomaly-item-list") {
    return;
  }
  assert.equal(adapted.blocks[0].items.length, 2);
  assert.equal(adapted.blocks[0].items[0]?.anomalyPoint, "一点");
});

test("异常分析拆出威胁判断供引用，其余章节进入侧栏", () => {
  const text = "## ⚡ 威胁判断\n威胁等级：高\n\n## 🔍 关键信号分析\n- 一条信号";
  const adapted = adaptCloudMapAnswer(text);
  assert.equal(adapted.blocks[0]?.type, "anomaly-analysis");
  if (adapted.blocks[0]?.type !== "anomaly-analysis") {
    return;
  }
  assert.match(adapted.blocks[0].threat.raw, /威胁判断/);
  assert.equal(adapted.blocks[0].sections.length, 1);
  assert.doesNotMatch(adapted.blocks[0].threat.raw, /关键信号分析/);
});

test("两步回答中第二个半截 item 从 --- item 2 --- 起裁掉", () => {
  const completeItem = [
    "--- item 1 ---",
    "sourceNodeId: n1",
    "summary: 红方梯次拦截",
    "confidence: 89.0",
    "details:",
    "任务目标：完整",
    "pruned: false",
    "weaponMismatch: false",
    "riskLevel: 高",
    "isRecommended: true",
  ].join("\n");
  const text = [
    "【第 1/2 步 · 制空防御参谋】",
    completeItem,
    "---",
    "【第 2/2 步 · COA方案生成Agent】",
    completeItem.replace("红方梯次拦截", "红方梯次拦截A"),
    "--- item 2 ---",
    "sourceNodeId: n1",
    "summary: 写到一半",
    "details:",
    "「海鹰-300",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text);
  const lists = adapted.blocks.filter((block) => block.type === "candidate-list");
  assert.equal(lists.length, 2);
  assert.equal(lists[0]?.type === "candidate-list" ? lists[0].items.length : 0, 1);
  assert.equal(lists[1]?.type === "candidate-list" ? lists[1].items.length : 0, 1);
  assert.equal(adapted.discardedCount, 1);
});

test("details 字段读到 pruned 前全文，不在首行被截断", () => {
  const text = [
    "--- item 1 ---",
    "summary: 评估",
    "confidence: 87",
    "details:",
    "时空冲突检测结果：",
    "- 兵力到位时间存在时间差；",
    "",
    "判据逻辑校验报告：",
    "- 判据一致；",
    "pruned: false",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text);
  const item = adapted.blocks.find((block) => block.type === "candidate-list")?.items[0];
  assert.match(item?.details ?? "", /判据逻辑校验报告/);
  assert.match(item?.details ?? "", /兵力到位/);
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

test("轨迹列表解析 position、航向并生成飞机点与示意线", () => {
  const row = [
    "1. **识别码(icao24)**: 300a9d",
    "   **呼号(callsign)**: ITY674",
    "   **位置经纬度(position)**: 13.834305, -18.110772",
    "   **航向(heading)**: 213.28",
    "   **速度(speed)**: 425.0",
    "   **高度(altitude)**: 36000.0",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(row);
  assert.equal(adapted.blocks[0]?.type, "event-list");
  if (adapted.blocks[0]?.type !== "event-list") {
    return;
  }
  const item = adapted.blocks[0].events[0];
  assert.equal(item?.title, "ITY674");
  const snap = readCloudMapAircraftSnapshot(item?.raw ?? "");
  assert.equal(snap?.latitude, -18.110772);
  assert.equal(snap?.longitude, 13.834305);
  assert.equal(snap?.heading, 213.28);
  assert.equal(snap?.speed, 425);
  const graphNodes = [{
    id: "t1|a1",
    turnId: "t1",
    blockId: "a1",
    kind: "trajectory" as const,
    title: item?.title ?? "",
    subtitle: "",
    citeContent: item?.raw ?? "",
    citeContentType: "markdown" as const,
    layer: 0,
    x: 0,
    y: 0,
    layoutHeight: 76,
    pruned: false,
    geoSource: item?.raw ?? "",
    panelSections: [],
    threatDetail: null,
  }];
  const geo = buildCloudMapAgentMapCollections(graphNodes);
  assert.equal(geo.points.features.length, 1);
  assert.equal(geo.points.features[0]?.properties?.marker, "aircraft");
  assert.equal(geo.tracks.features.length, 1);
});

test("基础设施列表 **坐标**：纬度,经度 可解析并在每条记录上取点", () => {
  const row = [
    "1. **名称**: Faslane Naval Base (HMNB Clyde)",
    "   **坐标**: 56.0833, -4.8167",
    "2. **名称**: Guam – Andersen Air Force Base",
    "   **坐标**: 13.5836, 144.931",
  ].join("\n");
  assert.equal(readCoordinatePairs(row).length, 2);
  assert.deepEqual(readCoordinatePairs(row)[0], { latitude: 56.0833, longitude: -4.8167 });
  const adapted = adaptCloudMapAnswer(row);
  assert.equal(adapted.blocks[0]?.type, "event-list");
  if (adapted.blocks[0]?.type !== "event-list") {
    return;
  }
  assert.equal(adapted.blocks[0].events[0]?.title, "Faslane Naval Base (HMNB Clyde)");
  assert.equal(readCoordinatePairs(adapted.blocks[0].events[0]?.raw ?? "").length, 1);
});

test("仅有基础设施/轨迹节点时展示地图；异常事件不触发地图", () => {
  const baseNode = {
    turnId: "t",
    blockId: "b",
    title: "",
    subtitle: "",
    citeContent: "",
    citeContentType: "markdown" as const,
    layer: 0,
    x: 0,
    y: 0,
    layoutHeight: 76,
    pruned: false,
    geoSource: "",
    panelSections: [],
    threatDetail: null,
  };
  assert.equal(
    analysisGraphShouldShowMapPane([{ ...baseNode, id: "a", kind: "anomaly" }]),
    false,
  );
  assert.equal(
    analysisGraphShouldShowMapPane([{ ...baseNode, id: "b", kind: "infrastructure" }]),
    true,
  );
});

test("云图事件库 ### 章节解析为多条异常节点", () => {
  const text = [
    "根据当前知识库中「云图事件」库的检索结果，以下为当前存在的异常事件分析：",
    "",
    "### **1. 美国与伊朗军事对峙持续升级，存在重大冲突风险**",
    "- **关键异常点**：",
    "  - 美国海军封锁威胁伊朗石油出口",
    "",
    "### **2. 伊朗经济遭受严重打击**",
    "- **关键异常点**：",
    "  - 里亚尔跌至历史低点",
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text, { userMessage: "分析当前事件有哪些异常？" });
  const list = adapted.blocks.find((block) => block.type === "anomaly-item-list");
  assert.equal(list?.type, "anomaly-item-list");
  if (list?.type !== "anomaly-item-list") {
    return;
  }
  assert.equal(list.items.length, 2);
  assert.match(list.items[0]?.title ?? "", /对峙持续升级/);
  assert.match(list.items[0]?.anomalyPoint ?? "", /封锁威胁/);
});

test("基础设施列表优先用中文名作标题", () => {
  const row = "1. **名称**: Faslane Naval Base\n   **中文名**: 法斯兰海军基地\n   **坐标**: 56.0833, -4.8167";
  const adapted = adaptCloudMapAnswer(row, { userMessage: "有哪些全部的基础设施" });
  assert.equal(adapted.blocks[0]?.type, "event-list");
  if (adapted.blocks[0]?.type !== "event-list") {
    return;
  }
  assert.equal(adapted.blocks[0].events[0]?.title, "法斯兰海军基地");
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
