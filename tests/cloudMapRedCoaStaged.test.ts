/**
 * 多步红方 COA：研判 details 编号节与结果图分层。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildCloudMapAnalysisGraph } from "../src/cloudmap/cloudMapAnalysisGraph.ts";
import { parseItemDetailsNumberedSections } from "../src/cloudmap/cloudMapNodeInspectorParse.ts";
import {
  adaptCloudMapAnswer,
  sanitizeTruncatedCloudMapItemAnswer,
} from "../src/cloudmap/cloudMapTurnAdapter.ts";

test("details 内 1. **标题** 拆成研判章节", () => {
  const details = [
    "红方研判：",
    "1. **整体架构**：",
    "   - 远程：HQ-9",
    "2. **体系运转机制**：",
    "   - 预警发现",
  ].join("\n");
  const sections = parseItemDetailsNumberedSections(details);
  assert.equal(sections.length, 2);
  assert.equal(sections[0]?.title, "整体架构");
  assert.match(sections[0]?.content ?? "", /HQ-9/);
});

test("两步 COA 回答生成研判 markdown 节点与红方方案节点并连边", () => {
  const staffItem = [
    "--- item 1 ---",
    "sourceNodeId: n1",
    "summary: 红方制空防御体系研判",
    "confidence: 82.0",
    "details:",
    "1. **整体架构**：",
    "- 一层",
    "2. **体系运转**：",
    "- 机制",
    "pruned: false",
  ].join("\n");
  const coaItem = [
    "--- item 1 ---",
    "sourceNodeId: n1",
    "summary: 方案甲",
    "confidence: 85.0",
    "details:",
    "任务目标：完成防御",
    "pruned: false",
  ].join("\n");
  const text = [
    "【第 1/2 步 · 制空防御参谋】",
    staffItem,
    "【第 2/2 步 · COA方案生成Agent】",
    coaItem,
  ].join("\n");
  const adapted = adaptCloudMapAnswer(text, { userMessage: "生成红方方案" });
  assert.equal(adapted.blocks.filter((block) => block.type === "candidate-list").length, 2);
  const { nodes, edges } = buildCloudMapAnalysisGraph([{
    turnId: "t1",
    userMessage: "生成红方方案",
    selectedContext: { sourceTurnId: "p", content: "cite", contentType: "text" },
    assistantMessage: text,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0]?.kind, "red");
  assert.equal(nodes[0]?.panelSections.length, 2);
  assert.equal(nodes[1]?.kind, "red");
  assert.equal(edges.length, 0);
});

test("第一步 item 流式截断时保留第二步完整 COA，参谋步可解析编号研判", () => {
  const truncatedStaff = [
    "【第 1/2 步 · 制空防御参谋】",
    "--- item 1 ---",
    "sourceNodeId: TW-HG41-010",
    "summary: 依托台北港纵深防御演练，研判蓝方制空防御体系与反制布势",
    "confidence: 82.0",
    "details:",
    "红方制空防御体系研判如下：",
    "1. **整体架构**：",
    "   - 远程防御圈层：HQ-9",
    "2. **体系运转机制**：",
    "   - 预警发现",
    "3. **反隐身作战战术**：",
    "   - 组网",
    "4. **空中拦截作战方案**：",
    "   - 梯次拦截排布：由「空警-500」预警机引导至",
  ].join("\n");
  const coaBlock = [
    "【第 2/2 步 · COA方案生成Agent】",
    "--- item 1 ---",
    "sourceNodeId: TW-HG41-010",
    "summary: 方案一",
    "confidence: 85.0",
    "details:",
    "任务目标：完成防御",
    "pruned: false",
    "--- item 2 ---",
    "sourceNodeId: TW-HG41-010",
    "summary: 方案二",
    "confidence: 76.0",
    "details:",
    "任务目标：游击",
    "pruned: false",
    "--- item 3 ---",
    "sourceNodeId: TW-HG41-010",
    "summary: 方案三",
    "confidence: 81.0",
    "details:",
    "任务目标：诱饵",
  ].join("\n");
  const full = `${truncatedStaff}\n\n${coaBlock}`;
  const { text: sanitized, discardedTailItems } = sanitizeTruncatedCloudMapItemAnswer(full);
  assert.equal(discardedTailItems, 1);
  assert.match(sanitized, /整体架构/);
  assert.match(sanitized, /【第 2\/2 步 · COA方案生成Agent】/);
  assert.match(sanitized, /summary: 方案二/);
  assert.doesNotMatch(sanitized, /summary: 方案三/);
  const adapted = adaptCloudMapAnswer(sanitized, { userMessage: "生成红方方案 红方为中国大陆" });
  const lists = adapted.blocks.filter((block) => block.type === "candidate-list");
  assert.equal(lists.length, 2);
  assert.equal(lists[0]?.type === "candidate-list" ? lists[0].items.length : 0, 1);
  assert.equal(lists[1]?.type === "candidate-list" ? lists[1].items.length : 0, 2);
  const staffSections = parseItemDetailsNumberedSections(
    lists[0]?.type === "candidate-list" ? lists[0].items[0]?.details ?? "" : "",
  );
  assert.equal(staffSections.length, 4);
  const { nodes } = buildCloudMapAnalysisGraph([{
    turnId: "t_trunc",
    userMessage: "生成红方方案 红方为中国大陆",
    selectedContext: { sourceTurnId: "p", content: "cite", contentType: "text" },
    assistantMessage: sanitized,
    rawResponse: null,
    status: "success",
    error: null,
    createdAt: "",
  }]);
  const redNodes = nodes.filter((node) => node.kind === "red");
  assert.equal(redNodes.length, 3);
  assert.equal(new Set(redNodes.map((node) => node.layer)).size, 1);
});