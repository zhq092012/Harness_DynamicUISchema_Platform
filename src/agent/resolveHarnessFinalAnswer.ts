/**
 * 统一读取 Harness 本轮最终回答。
 * 兼容 final、final_answer，以及当前轮 messages/turns 的 content/fullContent。
 */
import { listCurrentTurnAssistantContentsFromRecord } from "@/agent/harnessChatEnvelope";
import { resolveHarnessChatStatus } from "@/agent/harnessChatEnvelope";

/** 最终回答来源 */
export type HarnessFinalAnswerSource = "final" | "final_answer" | "turn_assistant";

/**
 * 成功读到本轮最终回答。
 */
export interface HarnessFinalAnswerSuccess {
  ok: true;
  /** 去空白后的正文 */
  content: string;
  /** 采用的字段 */
  source: HarnessFinalAnswerSource;
  /**
   * final 与 final_answer 都非空且不一致时，采用 final，并留下该标记。
   * 两者相同或只有一个字段时不设置。
   */
  conflict?: "final-preferred";
}

/**
 * 没有可用的本轮最终回答。
 */
export interface HarnessFinalAnswerFailure {
  ok: false;
  /** 失败原因，供诊断，不作为 Markdown 正文 */
  reason: string;
}

export type HarnessFinalAnswerResult = HarnessFinalAnswerSuccess | HarnessFinalAnswerFailure;

/**
 * 把 final / content 的字符串、文本片段数组或 {text|content} 对象收成一段文本。
 * 报告/页面 JSON 对象不在这里展开，留给结构化提取。
 *
 * @param value - 上游字段
 */
export function readHarnessTextCandidate(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const item of value) {
      const text = readHarnessTextCandidate(item);
      if (text) {
        parts.push(text);
      }
    }
    const joined = parts.join("\n").trim();
    return joined ? joined : undefined;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.type === "business-report" || Array.isArray(record.components) || Array.isArray(record.sections)) {
      return undefined;
    }
    for (const key of ["text", "content", "fullContent", "message"]) {
      const nested = readHarnessTextCandidate(record[key]);
      if (nested) {
        return nested;
      }
    }
  }
  return undefined;
}

/**
 * 读取有业务含义的 Harness error。
 * null、空串、空对象不当作失败，避免 status=done 时挡住 final。
 *
 * @param value - 上游 error
 */
export function readMeaningfulHarnessError(value: unknown): string | undefined {
  if (value == null) {
    return undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "null" || trimmed === "none") {
      return undefined;
    }
    return trimmed;
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 0) {
      return undefined;
    }
    const message = record.message ?? record.detail ?? record.error;
    if (typeof message === "string" && message.trim()) {
      return message.trim();
    }
    if (keys.every((key) => record[key] == null)) {
      return undefined;
    }
    if (typeof record.code === "string" || typeof record.type === "string") {
      try {
        return JSON.stringify(value).slice(0, 300);
      } catch {
        return "Harness 返回了无法序列化的 error";
      }
    }
    return undefined;
  }
  return undefined;
}

/**
 * 解析本轮最终回答。
 * status=error 或有明确 error 时失败，不把错误 JSON 当成正文。
 * 根级 status 为 active 时，只要 final / final_answer 有正文，或当前轮 assistant 已 done，仍可读正文。
 * final 与 final_answer 同时非空时采用 final。
 *
 * @param record - Harness chat 或会话 JSON
 */
export function resolveHarnessFinalAnswer(
  record: Record<string, unknown>,
): HarnessFinalAnswerResult {
  const status = resolveHarnessChatStatus(record);
  const meaningfulError = readMeaningfulHarnessError(record.error);
  if (status === "error" || meaningfulError) {
    return {
      ok: false,
      reason: meaningfulError
        ? `Harness error: ${meaningfulError}`
        : "Harness status 为 error",
    };
  }
  if (status && status !== "done" && status !== "active") {
    return { ok: false, reason: `Harness status 为 ${status}；当前仅支持已完成回答` };
  }

  const finalText = readHarnessTextCandidate(record.final);
  const finalAnswerText = readHarnessTextCandidate(record.final_answer);
  const turnTexts = listCurrentTurnAssistantContentsFromRecord(record);
  const turnText = turnTexts.length > 0 ? turnTexts[turnTexts.length - 1]?.trim() : undefined;

  if (finalText && finalAnswerText && finalText !== finalAnswerText) {
    return { ok: true, content: finalText, source: "final", conflict: "final-preferred" };
  }
  if (finalText) {
    return { ok: true, content: finalText, source: "final" };
  }
  if (finalAnswerText) {
    return { ok: true, content: finalAnswerText, source: "final_answer" };
  }
  if (turnText && (status === "done" || status === "active" || status === undefined)) {
    return { ok: true, content: turnText, source: "turn_assistant" };
  }
  return { ok: false, reason: "未找到非空的 final / final_answer / 本轮 assistant 正文" };
}
