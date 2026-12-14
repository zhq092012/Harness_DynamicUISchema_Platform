import test from "node:test";
import assert from "node:assert/strict";
import { parseCloudMapNodeInspectorContent } from "@/cloudmap/cloudMapNodeInspectorParse";

test("事件列表解析发布时间等加粗键值", () => {
  const text = [
    "1. **事件标题**：甲事件",
    "   - **发布时间**：2026-04-20 00:00:00.0",
    "   - **国家**：Iran",
  ].join("\n");
  const parsed = parseCloudMapNodeInspectorContent(text);
  assert.equal(parsed.fields.find((row) => row.key === "发布时间")?.value, "2026-04-20 00:00:00");
  assert.equal(parsed.fields.find((row) => row.key === "国家")?.value, "Iran");
});

test("item 块解析顶栏与 details 章节", () => {
  const text = [
    "--- item 1 ---",
    "sourceNodeId: n1",
    "summary: 方案甲",
    "confidence: 88.5",
    "details:",
    "时空冲突检测结果：",
    "无冲突",
    "风险评估报告：",
    "- 风险一：高",
    "pruned: false",
    "riskLevel: 中",
  ].join("\n");
  const parsed = parseCloudMapNodeInspectorContent(text);
  assert.equal(parsed.fields.find((row) => row.key === "summary")?.value, "方案甲");
  assert.equal(parsed.fields.find((row) => row.key === "riskLevel")?.value, "中");
  assert.ok(parsed.sections.some((section) => section.title.includes("时空冲突")));
});

test("## 标题拆成侧栏章节", () => {
  const text = "## 威胁判断\n威胁等级：高\n\n## 信号\n- 一条";
  const parsed = parseCloudMapNodeInspectorContent(text);
  assert.equal(parsed.sections.length, 2);
  assert.equal(parsed.sections[0]?.title, "威胁判断");
  assert.match(parsed.sections[0]?.content ?? "", /威胁等级/);
});