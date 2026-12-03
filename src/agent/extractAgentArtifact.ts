import { normalizeArtifactRootForExtract } from "@/agent/artifactNormalize";
import { classifyArtifactRoot, type HarnessArtifactType } from "@/agent/artifacts";
import {
  readHarnessDiagnostics,
  type AgentTurnMetadata,
} from "@/agent/extractUiSchemaText";
import { listCurrentTurnAssistantContents } from "@/agent/harnessMessageTurn";
import {
  formatToolCallDiagnostic,
  readToolNamesFromHarnessTrace,
  summarizeHarnessResponseBody,
} from "@/agent/harnessResponseDiagnostics";
import {
  isHarnessChatTurnComplete,
  resolveHarnessArtifactJsonText,
} from "@/agent/resolveHarnessArtifactText";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";

/**
 * 从 Harness 响应中成功取出产物时的结果。
 */
export interface ExtractAgentArtifactSuccess {
  ok: true;
  artifactType: HarnessArtifactType;
  /** 格式化 JSON 文本 */
  artifactText: string;
  /** 解析后的对象 */
  artifact: Record<string, unknown>;
  status: "done";
  metadata: AgentTurnMetadata;
  /** JSON 文本来源 */
  source: "final_answer" | "final_answer_object" | "messages";
}

/**
 * 提取失败结果。
 */
export interface ExtractAgentArtifactFailure {
  ok: false;
  error: string;
  status?: string;
  metadata?: AgentTurnMetadata;
  responseSummary?: string;
}

export type ExtractAgentArtifactResult =
  | ExtractAgentArtifactSuccess
  | ExtractAgentArtifactFailure;

/** extractAgentArtifact 选项 */
export interface ExtractAgentArtifactOptions {
  /** 报告意图时优先从本轮 messages 恢复 ReportDocument */
  preferBusinessReport?: boolean;
}

/**
 * 读取 Harness error 字段（与 extractUiSchemaText 一致）。
 */
function readHarnessError(value: unknown): string | undefined {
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
 * 从 Harness chat 响应读取产物，并按根协议分类为 UI Schema 或 ReportDocument。
 *
 * @param body - Harness 原始 JSON
 * @param options - 提取偏好
 */
export function extractAgentArtifact(
  body: unknown,
  options?: ExtractAgentArtifactOptions,
): ExtractAgentArtifactResult {
  const metadata = readHarnessDiagnostics(body);
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Harness 响应不是 JSON 对象", metadata };
  }

  const record = body as Record<string, unknown>;
  const status = typeof record.status === "string" ? record.status : undefined;
  const harnessError = readHarnessError(record.error);

  if (harnessError) {
    return {
      ok: false,
      error: `Harness error: ${harnessError}`,
      status,
      metadata,
    };
  }

  if (!isHarnessChatTurnComplete(status)) {
    return {
      ok: false,
      error: status
        ? `Harness status 为 ${status}；当前仅支持 status=done`
        : "Harness 响应缺少 status=done",
      status,
      metadata,
    };
  }

  const messages = Array.isArray(record.messages)
    ? (record.messages as HarnessConversationMessage[])
    : [];
  const turnAssistantCount = listCurrentTurnAssistantContents(messages).length;
  const responseSummary = summarizeHarnessResponseBody(record, turnAssistantCount);

  const artifactResolution = resolveHarnessArtifactJsonText(
    record,
    options?.preferBusinessReport ? "business-report" : undefined,
  );

  if (!artifactResolution.ok) {
    const traceTools = readToolNamesFromHarnessTrace(metadata?.trace);
    const toolDiag = formatToolCallDiagnostic(metadata);
    const summaryText = [
      `status=${responseSummary.status ?? "—"}`,
      `final_answer=${responseSummary.finalAnswerKind}`,
      `messages=${responseSummary.messageCount}`,
      `turnAssistants=${responseSummary.currentTurnAssistantCount}`,
      `keys=${responseSummary.topLevelKeys.join(",")}`,
      toolDiag,
      traceTools.length ? `traceTools=${traceTools.join(",")}` : "traceTools=—",
    ].join("；");
    return {
      ok: false,
      error: `${artifactResolution.error}（${summaryText}）`,
      status,
      metadata,
      responseSummary: summaryText,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(artifactResolution.jsonText);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON 解析失败";
    return {
      ok: false,
      error: `产物 JSON 解析失败: ${message}`,
      status,
      metadata,
    };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      error: "产物解析后不是 JSON 对象",
      status,
      metadata,
    };
  }

  const normalized = normalizeArtifactRootForExtract(parsed);
  const artifactType = normalized?.artifactType ?? classifyArtifactRoot(parsed);
  const artifactRoot = normalized?.root ?? (parsed as Record<string, unknown>);

  if (!artifactType) {
    const keys = Object.keys(artifactRoot).slice(0, 12).join(", ");
    return {
      ok: false,
      error: `无法识别产物类型（根字段：${keys}）`,
      status,
      metadata,
    };
  }

  return {
    ok: true,
    artifactType,
    artifactText: JSON.stringify(artifactRoot, null, 2),
    artifact: artifactRoot,
    status: "done",
    metadata: metadata ?? { usage: {}, trace: [], governance: {} },
    source: artifactResolution.source,
  };
}