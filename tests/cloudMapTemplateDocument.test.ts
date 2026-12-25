/**
 * 蓝方 / 红方方案按 Word 模板逐章拼接。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { buildPreviewDocHtml } from "../src/cloudmap/exportPreviewDoc.ts";
import { markdown } from "../src/services/markdown.ts";
import {
  chapterKeyOf,
  injectPlanIntoTemplate,
  parsePlanSections,
} from "../src/cloudmap/cloudMapTemplateDocument.ts";

const template = [
  "<html><head><meta charset=\"utf-8\"><style>body{}</style></head><body>",
  "<h1>蓝方方案草案</h1>",
  "<h2>第 0 章 · 总则</h2><p>模板总则正文</p><table><tr><td>模板表</td></tr></table>",
  "<h2>第 3 章 · 任务</h2><p>模板任务正文</p><table><tr><td>任务表</td></tr></table>",
  "<h2>附录 A · 术语</h2><p>模板术语正文</p>",
  "</body></html>",
].join("");

const plan = [
  "## 第 0 章 · 总则",
  "**文档属性**：演习虚构。",
  "",
  "- 要点一",
  "- 要点二",
  "",
  "## 第 3 章 · 任务",
  "生成任务正文。",
  "",
  "| 项 | 值 |",
  "| --- | --- |",
  "| A | 1 |",
  "",
  "## 附录 A · 术语",
  "术语生成正文。",
  "",
  "## 附录 H · 索引",
  "索引生成正文。",
].join("\n");

test("Word 导出保留预览中的章节和已渲染 Markdown 表格", () => {
  const rendered = markdown.render("## 时间窗口\n\n| 基准项 | 状态 |\n| --- | --- |\n| 时刻 | 待确认 |");
  const preview = `<article class="report-renderer"><h1>报告</h1>${rendered}</article>`;
  const result = buildPreviewDocHtml(preview);
  assert.ok(result.includes(preview));
  assert.match(result, /<th>基准项<\/th>/);
  assert.match(result, /<td>待确认<\/td>/);
  assert.doesNotMatch(result, /\| --- \|/);
});

test("章节标题解析章号与附录", () => {
  assert.equal(chapterKeyOf("第 0 章 · 总则"), "0");
  assert.equal(chapterKeyOf("第 18 章 · 系统实现规范"), "18");
  assert.equal(chapterKeyOf("附录 A · 术语"), "A");
  assert.equal(chapterKeyOf("附录 H · 索引"), "H");
  assert.equal(chapterKeyOf("第 19 章 · 越界"), null);
  assert.equal(chapterKeyOf("说明"), null);
});

test("SDK 方案按二级标题拆成章节 HTML", () => {
  const sections = parsePlanSections(plan);
  assert.ok(sections.get("0")?.[0]?.includes("演习虚构"));
  assert.ok(sections.get("3")?.[0]?.includes("生成任务正文"));
  assert.ok(sections.get("A")?.[0]?.includes("术语生成正文"));
  assert.ok(sections.get("H")?.[0]?.includes("索引生成正文"));
});

test("引用中的多个 Markdown 表格保留分隔并设置均匀列宽", () => {
  const source = [
    "## 第 0 章 · 总则", "> **文档属性**", ">", "> | 属性项 | 内容 |",
    "> | --- | --- |", "> | 编号 | R-01 |", ">", "> 其他说明", ">",
    "> | 基准项 | 蓝方定义 | 红方口径 | 三态 |", "> | --- | --- | --- | --- |",
    "> | 时刻 | 条件触发 | 响应 | 待确认 |",
  ].join("\n");
  const html = parsePlanSections(source).get("0")?.[0] ?? "";
  assert.equal((html.match(/<table>/g) ?? []).length, 2);
  assert.match(html, /<th width="50\.00%">属性项<\/th>/);
  assert.match(html, /<th width="25\.00%">基准项<\/th>/);
  assert.doesNotMatch(html, /\| --- \|/);
});

test("注入保留模板骨架与表格，并把正文放到对应章节", () => {
  const out = injectPlanIntoTemplate(template, plan, { runId: "run-abcdef123456", caseName: "铁穹-2026" });

  // 模板骨架、小节与表格仍在
  assert.match(out, /<h1>蓝方方案草案<\/h1>/);
  assert.match(out, /模板总则正文/);
  assert.match(out, /模板表/);
  assert.match(out, /任务表/);

  // SDK 正文注入到对应章
  assert.match(out, /data-sdk-chapter="0"/);
  assert.match(out, /data-sdk-chapter="3"/);
  assert.match(out, /data-sdk-chapter="A"/);
  assert.match(out, /演习虚构/);
  assert.match(out, /生成任务正文/);
  assert.match(out, /术语生成正文/);

  // 生成块紧跟 h2 之后（先于模板原正文）
  const chapter0 = out.indexOf("第 0 章");
  const injected = out.indexOf('data-sdk-chapter="0"');
  const original = out.indexOf("模板总则正文");
  assert.ok(chapter0 < injected && injected < original);

  // 批次标注
  assert.match(out, /批次 run-abcdef123456/);
  assert.match(out, /铁穹-2026/);

  // 未匹配模板的附录 H 附到文末，不丢内容
  assert.match(out, /data-sdk-chapter="H"/);
  assert.ok(out.indexOf("索引生成正文") > out.indexOf("模板术语正文"));
});

test("方案为空时不注入生成块，模板保持完整", () => {
  const out = injectPlanIntoTemplate(template, "", { runId: "r1" });
  assert.doesNotMatch(out, /data-sdk-chapter/);
  assert.match(out, /模板表/);
});

test("SDK 正文中的脚本标签被转义，不产生可执行 HTML", () => {
  const hostile = "## 第 0 章 · 总则\n<script>alert(1)</script>";
  const out = injectPlanIntoTemplate(template, hostile, { runId: "r1" });
  assert.doesNotMatch(out, /<script>/);
  assert.match(out, /&lt;script&gt;/);
});
