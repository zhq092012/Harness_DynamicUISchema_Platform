import { normalizeArtifactRootForExtract } from "@/agent/artifactNormalize";
import { classifyArtifactRoot, type HarnessArtifactType } from "@/agent/artifacts";
import {
  readHarnessDiagnostics,
  type AgentTurnMetadata,
} from "@/agent/extractUiSchemaText";
import { isolateSchemaJson } from "@/agent/schemaText";
import { findLatestReportInMessages } from "@/agent/tryExtractReportFromMessage";
import {
  findLatestSchemaInMessages,
  type HarnessConversationMessage,
} from "@/agent/tryExtractSchemaFromMessage";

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
}

/**
 * 提取失败结果。
 */
export interface ExtractAgentArtifactFailure {
  ok: false;
  error: string;
  status?: string;
  metadata?: AgentTurnMetadata;
}

export type ExtractAgentArtifactResult =
  | ExtractAgentArtifactSuccess
  | ExtractAgentArtifactFailure;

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
 * 从 Harness chat 响应读取 final_answer，并按根协议分类为 UI Schema 或 ReportDocument。
 *
 * @param body - Harness 原始 JSON
 */
export function extractAgentArtifact(body: unknown): ExtractAgentArtifactResult {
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

  if (status !== "done") {
    return {
      ok: false,
      error: status ? `Harness status 为 ${status}，需要 done` : "Harness 响应缺少 status",
      status,
      metadata,
    };
  }

  if (typeof record.final_answer !== "string") {
    return {
      ok: false,
      error: "Harness 响应缺少字符串形式的 final_answer",
      status,
      metadata,
    };
  }

  const isolated = isolateSchemaJson(record.final_answer, "final_answer");
  let jsonText: string | undefined = isolated.ok ? isolated.jsonText : undefined;

  if (!jsonText && Array.isArray(record.messages)) {
    const messages = record.messages as HarnessConversationMessage[];
    jsonText =
      findLatestReportInMessages(messages) ?? findLatestSchemaInMessages(messages);
  }

  if (!jsonText) {
    return {
      ok: false,
      error: isolated.ok ? "final_answer 未解析出可识别产物" : isolated.error,
      status,
      metadata,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON 解析失败";
    return {
      ok: false,
      error: `final_answer JSON 解析失败: ${message}`,
      status,
      metadata,
    };
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      error: "final_answer 解析后不是 JSON 对象",
      status,
      metadata,
    };
  }

  const normalized = normalizeArtifactRootForExtract(parsed);
  const artifactType = normalized?.artifactType ?? classifyArtifactRoot(parsed);
  const artifactRoot = normalized?.root ?? (parsed as Record<string, unknown>);

  if (!artifactType) {
    const keys =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? Object.keys(parsed as Record<string, unknown>).slice(0, 12).join(", ")
        : "—";
    return {
      ok: false,
      error: `无法识别产物类型：需要 ReportDocument（metadata+sections，或 type=business-report）或 UI Schema（components[]）。根字段：${keys}`,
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
  };
}