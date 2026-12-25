/**
 * 把 deep-analysis SDK 返回的蓝方 / 红方方案逐章节拼接进提供的 Word 模板。
 *
 * 模板是 Word 可直接打开的 HTML 文书（27 章：第 0–18 章 + 附录 A–H，含表格）。
 * SDK 方案以 `## 第 N 章` / `## 附录 X` 分章；两者章号一一对应。
 * 这里只把 SDK 正文渲染后注入模板对应章节，保留模板骨架、小节与表格，
 * 最后以 UTF-8 BOM + HTML 输出为 `.doc` 供下载。
 */
import { markdown as md } from "@/services/markdown";

export type TemplateKind = "blue" | "red";

export interface TemplateDocumentMeta {
  /** 批次 id，写入生成标注与文件名。 */
  runId: string;
  /** 案例名，写入生成标注与文件名。 */
  caseName?: string;
}

const CHAPTER_COUNT = 19; // 第 0–18 章

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[ch] ?? ch);
}

/**
 * 从章节标题解析模板键：`第 N 章` → "0".."18"，`附录 X` → "A".."H"。
 */
export function chapterKeyOf(heading: string): string | null {
  const text = heading.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  const numbered = /第\s*(\d+)\s*章/.exec(text);
  if (numbered) {
    const value = Number(numbered[1]);
    return value >= 0 && value < CHAPTER_COUNT ? String(value) : null;
  }
  const appendix = /附录\s*([A-H])/i.exec(text);
  if (appendix) return appendix[1].toUpperCase();
  return null;
}

/**
 * 按二级标题把 SDK 方案拆成「章节键 → 渲染后的 HTML 块」。
 */
export function parsePlanSections(plan: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  let buffer: string[] = [];
  const flush = () => {
    if (!current || !buffer.length) return;
    const html = md.render(buffer.join("\n")).replace(/<table>[\s\S]*?<\/table>/g, (table) => {
      const header = /<thead>[\s\S]*?<\/thead>/.exec(table)?.[0] ?? "";
      const columnCount = (header.match(/<th(?:\s|>)/g) ?? []).length;
      if (!columnCount) return table;
      const width = `${(100 / columnCount).toFixed(2)}%`;
      return table.replace(/<(th|td)(?=[\s>])/g, `<$1 width="${width}"`);
    });
    const blocks = sections.get(current) ?? [];
    blocks.push(html);
    sections.set(current, blocks);
  };
  for (const raw of String(plan ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      current = chapterKeyOf(heading[1]);
      buffer = [];
      continue;
    }
    if (!current && !line) continue;
    if (!current) current = "0"; // 无标题的前置正文归入第 0 章
    buffer.push(raw);
  }
  flush();
  return sections;
}

const SDK_STYLE = [
  ".sdk-generated{margin:10pt 0 14pt;padding:8pt 10pt;border-left:3px solid #0b6b7a;background:#f5fafb}",
  ".sdk-generated__title{font-size:11pt;color:#0b6b7a;margin:0 0 6pt}",
  ".sdk-generated p{margin:3pt 0;color:#222}",
  ".sdk-generated h3,.sdk-generated h4{font-size:11pt;color:#0b6b7a;margin:6pt 0 3pt}",
  ".sdk-generated ul,.sdk-generated ol{margin:4pt 0 6pt;padding-left:20pt}",
  ".sdk-generated table{border-collapse:collapse;width:100%;table-layout:fixed;margin:6pt 0}",
  ".sdk-generated thead{display:table-header-group}",
  ".sdk-generated thead tr{mso-table-header:yes}",
  ".sdk-generated tr{page-break-inside:avoid}",
  ".sdk-generated th,.sdk-generated td{border:1px solid #999;padding:3pt 5pt;font-size:9pt;text-align:left}",
  ".sdk-batch{color:#0b6b7a;font-size:9pt;margin:2pt 0 8pt}",
].join("");

/**
 * 把 SDK 方案正文注入模板对应章节（紧跟该章 `<h2>` 之后），保留模板全部骨架与表格。
 */
export function injectPlanIntoTemplate(templateHtml: string, plan: string, meta: TemplateDocumentMeta): string {
  const sections = parsePlanSections(plan);
  let out = String(templateHtml ?? "").replace(/^\uFEFF/, "");

  // 注入生成块样式
  const styleTag = `<style type="text/css">${SDK_STYLE}</style>`;
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${styleTag}</head>`) : styleTag + out;

  // 批次标注
  const batchParts = [`来源：deep-analysis SDK`, `批次 ${meta.runId}`];
  if (meta.caseName) batchParts.push(`案例 ${meta.caseName}`);
  batchParts.push(new Date().toLocaleString("zh-CN"));
  const batchNote = `<p class="sdk-batch">${escapeHtml(batchParts.join(" · "))}</p>`;
  out = /<body\b[^>]*>/i.test(out)
    ? out.replace(/(<body\b[^>]*>)/i, `$1${batchNote}`)
    : batchNote + out;

  // 逐章注入：从后往前插入，避免索引偏移
  const headingPattern = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  const insertions: Array<{ pos: number; html: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = headingPattern.exec(out)) !== null) {
    const key = chapterKeyOf(match[1]);
    if (!key) continue;
    const blocks = sections.get(key);
    if (!blocks?.length) continue;
    const heading = match[1].replace(/<[^>]*>/g, "").trim() || key;
    insertions.push({
      pos: match.index + match[0].length,
      html: `<div class="sdk-generated" data-sdk-chapter="${escapeHtml(key)}">`
        + `<h3 class="sdk-generated__title">深度分析生成正文 · ${escapeHtml(heading)}</h3>`
        + blocks.join("\n")
        + "</div>",
    });
  }
  for (let index = insertions.length - 1; index >= 0; index -= 1) {
    const item = insertions[index];
    out = out.slice(0, item.pos) + item.html + out.slice(item.pos);
  }

  // 未匹配到模板章节的 SDK 正文（如总评）附到文末，避免内容丢失
  const matched = new Set(insertions.map((item) => item.html.match(/data-sdk-chapter="([^"]+)"/)?.[1]).filter(Boolean));
  const leftovers: string[] = [];
  for (const [key, blocks] of sections) {
    if (!matched.has(key)) {
      leftovers.push(`<div class="sdk-generated" data-sdk-chapter="${escapeHtml(key)}">`
        + `<h3 class="sdk-generated__title">深度分析生成正文 · ${escapeHtml(key)}</h3>`
        + blocks.join("\n") + "</div>");
    }
  }
  if (leftovers.length) {
    out = /<\/body>/i.test(out)
      ? out.replace(/<\/body>/i, `${leftovers.join("\n")}</body>`)
      : out + leftovers.join("\n");
  }

  return out;
}

function templateUrl(kind: TemplateKind): string {
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  const base = env?.BASE_URL ?? "/";
  const file = kind === "blue" ? "blue-plan.doc" : "red-plan.doc";
  return new URL(`${base}templates/${file}`, window.location.origin).href;
}

/** 读取项目内置的模板 HTML。 */
export async function loadPlanTemplate(kind: TemplateKind): Promise<string> {
  const response = await fetch(templateUrl(kind));
  if (!response.ok) throw new Error(`方案模板加载失败（${response.status}）`);
  return response.text();
}

/** 生成拼接后的完整 `.doc` 内容（UTF-8 BOM + HTML，Word 可打开）。 */
export async function buildTemplatedPlanDoc(
  kind: TemplateKind,
  plan: string,
  meta: TemplateDocumentMeta,
): Promise<string> {
  const template = await loadPlanTemplate(kind);
  return `\uFEFF${injectPlanIntoTemplate(template, plan, meta)}`;
}

function safeFileName(kind: TemplateKind, meta: TemplateDocumentMeta): string {
  const label = kind === "blue" ? "蓝方方案草案" : "红方应对方案草案";
  const clean = (value: string) => value.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40);
  const parts = [label];
  if (meta.caseName) parts.push(clean(meta.caseName));
  parts.push(meta.runId.slice(-8) || "sdk");
  return parts.join("_") + ".doc";
}

/** 下载拼接后的 `.doc` 文件。 */
export async function downloadTemplatedPlanDoc(
  kind: TemplateKind,
  plan: string,
  meta: TemplateDocumentMeta,
): Promise<void> {
  const html = await buildTemplatedPlanDoc(kind, plan, meta);
  const blob = new Blob([html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(kind, meta);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
