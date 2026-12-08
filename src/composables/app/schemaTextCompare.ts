/**
 * 规范化 Schema JSON 文本，用于比较编辑区内容与内置示例或历史版本是否一致。
 * Schema 文本规范化（示例/版本对比）
 * @param text - 原始 Schema JSON 字符串
 * @returns 规范化后的字符串；非 JSON 时返回 trim 后的原文
 */
export function normalizeSchemaTextForCompare(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }
  try {
    return JSON.stringify(JSON.parse(trimmed));
  } catch {
    return trimmed;
  }
}