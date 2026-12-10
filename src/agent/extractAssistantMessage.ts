/**
 * 从 Harness chat 响应提取最终 assistant 自然语言正文（非结构化产物路径）。
 */
import {
  readMeaningfulHarnessError,
  resolveHarnessFinalAnswer,
} from "@/agent/resolveHarnessFinalAnswer";

/** assistant 正文字段来源 */
export type AssistantFinalTextSource = "final" | "final_answer" | "turn_assistant";

/**
 * 读取 Harness error 字段。
 *
 * @param value - 上游 error
 */
export function readHarnessUpstreamError(value: unknown): string | undefined {
  return readMeaningfulHarnessError(value);
}

/**
 * 提取可信的最终 assistant 文本（仅 final / final_answer / 本轮 turns assistant）。
 *
 * @param record - Harness chat JSON
 */
export function extractHarnessAssistantFinalText(
  record: Record<string, unknown>,
): { ok: true; content: string; source: AssistantFinalTextSource } | { ok: false } {
  const resolved = resolveHarnessFinalAnswer(record);
  if (!resolved.ok) {
    return { ok: false };
  }
  return { ok: true, content: resolved.content, source: resolved.source };
}

/**
 * 判断正文是否按 Markdown 展示（启发式）。
 *
 * @param content - 正文
 */
export function classifyAssistantMessageFormat(content: string): "markdown" | "text" {
  if (
    /(^|\n)\s{0,3}#{1,6}\s/.test(content) ||
    /\*\*[^*]+\*\*/.test(content) ||
    /```[\s\S]*?```/.test(content) ||
    /(^|\n)\s*[-*+]\s+/.test(content) ||
    /(^|\n)\s*\d+\.\s+/.test(content) ||
    /\[.+\]\(.+\)/.test(content)
  ) {
    return "markdown";
  }
  return "text";
}