import type { HarnessArtifactType } from "@/agent/artifacts";
import { listCurrentTurnAssistantContentsFromRecord } from "@/agent/harnessChatEnvelope";
import { isLikelyToolManifestPayload } from "@/agent/harnessMessageTurn";
import { isolateSchemaJson } from "@/agent/schemaText";
import { tryExtractReportTextFromContent } from "@/agent/tryExtractReportFromMessage";
import { tryExtractSchemaTextFromContent } from "@/agent/tryExtractSchemaFromMessage";
import { classifyArtifactRoot } from "@/agent/artifacts";
import { parseReportDocumentStructure } from "@/schema/reportSchema";

/**
 * 判断 JSON 文本是否为可通过结构校验的 ReportDocument。
 *
 * @param jsonText - 已隔离的 JSON 字符串
 */
function isStructurallyValidBusinessReportText(jsonText: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return false;
  }
  if (classifyArtifactRoot(parsed) !== "business-report") {
    return false;
  }
  return parseReportDocumentStructure(jsonText).success;
}
/**
 * JSON 文本来源（用于诊断）。
 */
export type HarnessArtifactTextSource =
  | "final_answer"
  | "final_answer_object"
  | "messages"
  | "turns";

/**
 * 从 final_answer 或本轮 messages 解析可识别产物 JSON 文本。
 *
 * @param record - Harness chat 响应体
 * @param prefer - 优先报告或 UI；未指定时先 UI 后报告（与历史 UI 路径兼容）
 */
export function resolveHarnessArtifactJsonText(
  record: Record<string, unknown>,
  prefer?: HarnessArtifactType,
): {
  ok: true;
  jsonText: string;
  source: HarnessArtifactTextSource;
} | {
  ok: false;
  error: string;
  isolateError?: string;
} {
  if (prefer === "business-report" && typeof record.final_answer === "string") {
    const reportFromFinal = tryExtractReportTextFromContent(record.final_answer);
    if (reportFromFinal) {
      return { ok: true, jsonText: reportFromFinal, source: "final_answer" };
    }
  }

  const tryFinalAnswer = (): string | undefined => {
    const fa = record.final_answer;
    if (typeof fa === "string" && fa.trim()) {
      const isolated = isolateSchemaJson(fa, "final_answer");
      if (isolated.ok) {
        try {
          const parsed = JSON.parse(isolated.jsonText) as Record<string, unknown>;
          if (isLikelyToolManifestPayload(parsed)) {
            return undefined;
          }
        } catch {
          return undefined;
        }
        return isolated.jsonText;
      }
      return undefined;
    }
    if (fa && typeof fa === "object" && !Array.isArray(fa)) {
      const obj = fa as Record<string, unknown>;
      if (isLikelyToolManifestPayload(obj)) {
        return undefined;
      }
      try {
        return JSON.stringify(obj);
      } catch {
        return undefined;
      }
    }
    return undefined;
  };

  const fromFinal = tryFinalAnswer();
  if (fromFinal) {
    if (prefer === "business-report") {
      const fa = record.final_answer;
      if (typeof fa === "string") {
        const strict = tryExtractReportTextFromContent(fa);
        if (strict) {
          return { ok: true, jsonText: strict, source: "final_answer" };
        }
      } else if (isStructurallyValidBusinessReportText(fromFinal)) {
        return { ok: true, jsonText: fromFinal, source: "final_answer_object" };
      }
    } else {
      return {
        ok: true,
        jsonText: fromFinal,
        source:
          typeof record.final_answer === "string" ? "final_answer" : "final_answer_object",
      };
    }
  }

  let isolateError: string | undefined;
  if (typeof record.final_answer === "string") {
    const isolated = isolateSchemaJson(record.final_answer, "final_answer");
    if (!isolated.ok) {
      isolateError = isolated.error;
    }
  }

  const turnContents = listCurrentTurnAssistantContentsFromRecord(record);
  if (turnContents.length === 0) {
    const hasTurns = Array.isArray(record.turns) && record.turns.length > 0;
    const hasMessages = Array.isArray(record.messages) && record.messages.length > 0;
    if (!hasTurns && !hasMessages) {
      return {
        ok: false,
        error: isolateError ?? "Harness 响应缺少可解析的 final_answer、messages 或 turns",
        isolateError,
      };
    }
    return {
      ok: false,
      error: isolateError ?? "本轮无已完成 assistant 产物可恢复（messages/turns）",
      isolateError,
    };
  }

  const source: HarnessArtifactTextSource = Array.isArray(record.messages)
    ? "messages"
    : "turns";

  const tryContent = (content: string, artifact: HarnessArtifactType): string | undefined => {
    if (artifact === "business-report") {
      return tryExtractReportTextFromContent(content);
    }
    return tryExtractSchemaTextFromContent(content);
  };

  const order: HarnessArtifactType[] =
    prefer === "business-report"
      ? ["business-report", "ui-schema"]
      : prefer === "ui-schema"
        ? ["ui-schema", "business-report"]
        : ["ui-schema", "business-report"];

  for (let index = turnContents.length - 1; index >= 0; index -= 1) {
    const content = turnContents[index]!;
    for (const artifactType of order) {
      const text = tryContent(content, artifactType);
      if (text) {
        return { ok: true, jsonText: text, source };
      }
    }
  }

  const truncatedHint =
    prefer === "business-report" &&
    typeof record.final_answer === "string" &&
    record.final_answer.includes("```json") &&
    !record.final_answer.trimEnd().endsWith("```")
      ? "；检测到 final_answer 中 ```json 代码块可能未闭合（输出被截断），请缩短报告或减少嵌入 component 后重试"
      : "";

  return {
    ok: false,
    error:
      (isolateError ?? "final_answer 与本轮 assistant 消息均未解析出可识别产物") + truncatedHint,
    isolateError,
  };
}

/**
 * 上游 status 是否表示本轮已完成。
 * 当前代码库与联调记录仅确认 `done`；其它取值不视为成功。
 *
 * @param status - 上游 status 字段
 */
export function isHarnessChatTurnComplete(status: string | undefined): boolean {
  return status === "done";
}