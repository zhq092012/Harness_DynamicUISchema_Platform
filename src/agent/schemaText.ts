/**
 * 从 Agent 文本中提取 JSON 对象字符串（支持 Markdown 围栏）。
 *
 * @param raw - final_answer 或 message.content
 * @param emptyLabel - 空文本时的字段名，用于错误文案
 * @returns 可 JSON.parse 的文本或错误
 */
export function isolateSchemaJson(
  raw: string,
  emptyLabel = "内容",
): { ok: true; jsonText: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: `${emptyLabel}为空，无法解析 UI Schema` };
  }

  const fenced = trimmed.match(/^```(?:json|JSON)?[ \t]*\r?\n?([\s\S]*?)\r?\n?```[ \t]*$/);
  if (!fenced && trimmed.includes("```")) {
    return {
      ok: false,
      error: `${emptyLabel}含有 Markdown 围栏以外的内容，不能当作 UI Schema`,
    };
  }

  const jsonText = (fenced?.[1] ?? trimmed).trim();
  if (!jsonText.startsWith("{") || !jsonText.endsWith("}")) {
    return {
      ok: false,
      error: `${emptyLabel}不是 UI Schema JSON 对象`,
    };
  }

  return { ok: true, jsonText };
}