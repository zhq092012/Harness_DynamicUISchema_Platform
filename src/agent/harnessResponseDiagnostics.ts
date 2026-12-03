import type { AgentTurnMetadata } from "@/agent/extractUiSchemaText";

/**
 * Harness chat 响应的安全摘要（用于 422 与日志，不含凭证）。
 */
export interface HarnessResponseSafeSummary {
  status?: string;
  hasError: boolean;
  finalAnswerKind: "missing" | "string" | "object" | "other";
  finalAnswerLength?: number;
  finalAnswerPreview?: string;
  topLevelKeys: string[];
  messageCount: number;
  currentTurnAssistantCount: number;
  lastMessageRole?: string;
}

/**
 * 从 trace 中提取工具名（若上游未提供则返回空数组，不伪造）。
 *
 * @param trace - Harness trace 数组
 */
export function readToolNamesFromHarnessTrace(trace: unknown[] | undefined): string[] {
  if (!Array.isArray(trace) || trace.length === 0) {
    return [];
  }
  const names = new Set<string>();
  for (const entry of trace) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const record = entry as Record<string, unknown>;
  for (const key of ["tool", "tool_name", "name", "toolName"]) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) {
        names.add(value.trim());
      }
    }
    const toolCall = record.tool_call ?? record.toolCall;
    if (toolCall && typeof toolCall === "object") {
      const tc = toolCall as Record<string, unknown>;
      if (typeof tc.name === "string") {
        names.add(tc.name);
      }
    }
  }
  return [...names];
}

/**
 * 构造 Harness 响应安全摘要。
 *
 * @param body - 上游 JSON
 * @param currentTurnAssistantCount - 本轮 assistant 条数
 */
export function summarizeHarnessResponseBody(
  body: Record<string, unknown>,
  currentTurnAssistantCount: number,
): HarnessResponseSafeSummary {
  const fa = body.final_answer;
  let finalAnswerKind: HarnessResponseSafeSummary["finalAnswerKind"] = "missing";
  let finalAnswerLength: number | undefined;
  let finalAnswerPreview: string | undefined;

  if (typeof fa === "string") {
    finalAnswerKind = "string";
    finalAnswerLength = fa.length;
    finalAnswerPreview = fa.slice(0, 160).replace(/\s+/g, " ");
  } else if (fa && typeof fa === "object") {
    finalAnswerKind = "object";
    try {
      const text = JSON.stringify(fa);
      finalAnswerLength = text.length;
      finalAnswerPreview = text.slice(0, 160);
    } catch {
      finalAnswerPreview = "[object]";
    }
  } else if (fa !== undefined && fa !== null) {
    finalAnswerKind = "other";
  }

  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastMessage = messages[messages.length - 1] as { role?: string } | undefined;

  return {
    status: typeof body.status === "string" ? body.status : undefined,
    hasError: Boolean(
      (typeof body.error === "string" && body.error.trim()) ||
        (body.error && typeof body.error === "object"),
    ),
    finalAnswerKind,
    finalAnswerLength,
    finalAnswerPreview,
    topLevelKeys: Object.keys(body).slice(0, 20),
    messageCount: messages.length,
    currentTurnAssistantCount,
    lastMessageRole: typeof lastMessage?.role === "string" ? lastMessage.role : undefined,
  };
}

/**
 * 读取 toolCalls；仅在上游 JSON 提供 tool_calls 时有值。
 *
 * @param metadata - 诊断元数据
 */
export function formatToolCallDiagnostic(metadata: AgentTurnMetadata | undefined): string {
  if (!metadata) {
    return "toolCalls=未知（响应无 metadata）";
  }
  if (metadata.toolCalls === undefined) {
    return "toolCalls=未知（上游未返回 tool_calls 字段）";
  }
  return `toolCalls=${metadata.toolCalls}`;
}