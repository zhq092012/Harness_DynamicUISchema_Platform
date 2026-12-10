/**
 * 从 Harness chat 响应提取最终 assistant 自然语言正文（非结构化产物路径）。
 */
import { listCurrentTurnAssistantContentsFromRecord } from "@/agent/harnessChatEnvelope";
import { resolveHarnessChatStatus } from "@/agent/harnessChatEnvelope";
import { isHarnessChatTurnComplete } from "@/agent/resolveHarnessArtifactText";

/** assistant 正文字段来源 */
export type AssistantFinalTextSource = "final" | "final_answer" | "turn_assistant";

/**
 * 读取 Harness error 字段。
 *
 * @param value - 上游 error
 */
export function readHarnessUpstreamError(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (value && typeof value === "object") {
    try {
      return JSON.stringify(value).slice(0, 300);
    } catch {
      return "Harness 返回了无法序列化的 error";
    }
  }
  return undefined;
}

/**
 * 提取可信的最终 assistant 文本（仅 final / final_answer / 本轮 turns assistant）。
 *
 * @param record - Harness chat JSON
 */
export function extractHarnessAssistantFinalText(
  record: Record<string, unknown>,
): { ok: true; content: string; source: AssistantFinalTextSource } | { ok: false } {
  const upstreamError = readHarnessUpstreamError(record.error);
  if (upstreamError) {
    return { ok: false };
  }

  const status = resolveHarnessChatStatus(record);
  if (!isHarnessChatTurnComplete(status)) {
    return { ok: false };
  }

  if (typeof record.final === "string" && record.final.trim()) {
    return { ok: true, content: record.final.trim(), source: "final" };
  }

  if (typeof record.final_answer === "string" && record.final_answer.trim()) {
    return { ok: true, content: record.final_answer.trim(), source: "final_answer" };
  }

  const assistantTexts = listCurrentTurnAssistantContentsFromRecord(record);
  const last = assistantTexts[assistantTexts.length - 1];
  if (typeof last === "string" && last.trim()) {
    return { ok: true, content: last.trim(), source: "turn_assistant" };
  }

  return { ok: false };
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