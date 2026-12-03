import { classifyArtifactRoot } from "@/agent/artifacts";
import { isolateSchemaJson } from "@/agent/schemaText";
import {
  findLatestSchemaInMessages,
  type HarnessConversationMessage,
} from "@/agent/tryExtractSchemaFromMessage";

/**
 * Harness 诊断字段。保留上游 trace、usage、governance，供页面和排障使用。
 */
export interface AgentTurnMetadata {
  /** 上游 steps */
  steps?: number;
  /** 上游 tool_calls */
  toolCalls?: number;
  /** 上游耗时，单位秒 */
  elapsed?: number;
  /** 上游 usage，原样保留 */
  usage?: unknown;
  /** 上游 trace，原样保留 */
  trace?: unknown[];
  /** 上游 governance，原样保留 */
  governance?: unknown;
  /** 上游 context_used，原样保留 */
  contextUsed?: unknown;
}

/**
 * 从 Harness 响应中成功取出 UI Schema 时的结果。
 * 此处只确认它是 JSON 对象，Zod 校验仍交给现有 parseUiSchema。
 */
export interface ExtractUiSchemaSuccess {
  ok: true;
  /** 解析后的 Schema 对象 */
  uiSchema: Record<string, unknown>;
  /** 格式化 JSON 文本，交给现有 parseUiSchema */
  uiSchemaText: string;
  /** Harness status，成功时为 done */
  status: "done";
  /** 本轮诊断信息 */
  metadata: AgentTurnMetadata;
}

/**
 * final_answer 缺失、不是 JSON，或 status / error 表明本轮失败。
 */
export interface ExtractUiSchemaFailure {
  ok: false;
  /** 可直接展示的失败原因 */
  error: string;
  /** 上游 status；响应里没有该字段时省略 */
  status?: string;
  /** 失败时仍尽量带回的诊断信息 */
  metadata?: AgentTurnMetadata;
}

/** extractUiSchemaText 的返回值 */
export type ExtractUiSchemaResult = ExtractUiSchemaSuccess | ExtractUiSchemaFailure;

/**
 * 读取有限数字字段。
 *
 * @param value - 原始字段
 * @returns 有限数字，否则 undefined
 */
function readFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * 从 Harness 原始响应中摘出诊断信息。字段保持上游语义，tool_calls 映射为 toolCalls。
 *
 * @param body - Harness JSON
 * @returns 至少带空 usage / trace / governance 的诊断对象；body 不是对象时返回 undefined
 */
export function readHarnessDiagnostics(body: unknown): AgentTurnMetadata | undefined {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return undefined;
  }

  const record = body as Record<string, unknown>;
  return {
    steps: readFiniteNumber(record.steps),
    toolCalls: readFiniteNumber(record.tool_calls),
    elapsed: readFiniteNumber(record.elapsed),
    usage: record.usage ?? {},
    trace: Array.isArray(record.trace) ? record.trace : [],
    governance: record.governance ?? {},
    contextUsed: record.context_used,
  };
}

/**
 * 读取 Harness error 字段。空字符串视为没有错误。
 *
 * @param value - 上游 error
 * @returns 错误文本；没有错误时返回 undefined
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
 * 从 Harness chat 响应读取 final_answer，并解析成 JSON 对象。
 *
 * @param body - Harness 原始 JSON
 * @returns 解析结果。成功时的对象仍需交给现有 Zod Schema 校验
 */
export function extractUiSchemaText(body: unknown): ExtractUiSchemaResult {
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
    const fromMessages = findLatestSchemaInMessages(
      record.messages as HarnessConversationMessage[],
    );
    if (fromMessages) {
      jsonText = fromMessages;
    }
  }

  if (!jsonText) {
    return {
      ok: false,
      error: isolated.ok ? "final_answer 未解析出 Schema" : isolated.error,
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
      error: "final_answer 解析后不是 JSON 对象，不能当作 UI Schema",
      status,
      metadata,
    };
  }

  if (classifyArtifactRoot(parsed) === "business-report") {
    return {
      ok: false,
      error: "final_answer 为 business-report，请使用 extractAgentArtifact 提取",
      status,
      metadata,
    };
  }

  return {
    ok: true,
    uiSchema: parsed as Record<string, unknown>,
    uiSchemaText: JSON.stringify(parsed, null, 2),
    status: "done",
    metadata: metadata ?? { usage: {}, trace: [], governance: {} },
  };
}
