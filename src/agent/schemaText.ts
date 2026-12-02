/** 从文本中切出的一个 Markdown 围栏。 */
interface MarkdownFence {
  /** 围栏语言，空字符串表示未标注 */
  lang: string;
  /** 围栏内部文本 */
  body: string;
}

/**
 * 找出成对的 Markdown 围栏。奇数个反引号视为不完整。
 *
 * @param text - 原始文本
 * @returns 围栏列表，或不完整标记
 */
function readFences(text: string): MarkdownFence[] | "incomplete" {
  const token = /```/g;
  const marks = [...text.matchAll(token)];
  if (marks.length === 0) return [];
  if (marks.length % 2 !== 0) return "incomplete";

  const fences: MarkdownFence[] = [];
  for (let index = 0; index < marks.length; index += 2) {
    const open = marks[index].index ?? 0;
    const close = marks[index + 1].index ?? 0;
    const inner = text.slice(open + 3, close);
    const lineBreak = inner.indexOf("\n");
    const lang = (lineBreak === -1 ? inner : inner.slice(0, lineBreak)).trim();
    const body = lineBreak === -1 ? "" : inner.slice(lineBreak + 1);
    fences.push({ lang, body: body.trim() });
  }
  return fences;
}

/**
 * 未标注语言或 json 语言的围栏视为 Schema 候选。
 *
 * @param lang - 围栏语言
 */
function isJsonFence(lang: string): boolean {
  return lang === "" || lang.toLowerCase() === "json";
}

/**
 * 从 Agent 文本中提取唯一的 UI Schema JSON 字符串。
 * 不使用“第一个 { 到最后一个 }”截取。
 *
 * @param raw - final_answer 或 message.content
 * @param emptyLabel - 空文本时的字段名
 * @returns 可 JSON.parse 的文本或明确错误
 */
export function isolateSchemaJson(
  raw: string,
  emptyLabel = "内容",
): { ok: true; jsonText: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: `${emptyLabel}为空，无法解析 UI Schema` };
  }

  const fences = readFences(trimmed);
  if (fences === "incomplete") {
    return { ok: false, error: `${emptyLabel}的 Markdown 代码块不完整` };
  }

  const jsonFences = fences.filter((fence) => isJsonFence(fence.lang));
  const otherFences = fences.filter((fence) => !isJsonFence(fence.lang));

  if (jsonFences.length > 1) {
    return { ok: false, error: `${emptyLabel}包含多个 JSON，不能确定唯一 UI Schema` };
  }
  if (jsonFences.length === 1 && otherFences.length > 0) {
    return { ok: false, error: `${emptyLabel}包含多个不同类型的代码块，不能确定唯一 UI Schema` };
  }
  if (jsonFences.length === 0 && otherFences.length > 0) {
    return { ok: false, error: `${emptyLabel}没有找到 JSON` };
  }

  const jsonText = (jsonFences[0]?.body ?? trimmed).trim();
  if (!jsonText.startsWith("{") || !jsonText.endsWith("}")) {
    return { ok: false, error: `${emptyLabel}没有找到完整的 JSON 对象` };
  }
  if (jsonFences.length === 0 && jsonText !== trimmed) {
    return { ok: false, error: `${emptyLabel}没有找到 JSON` };
  }

  return { ok: true, jsonText };
}
