import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";

/**
 * 单轮对话的运行日志摘要（来自 assistant message.meta）。
 */
export interface HarnessConversationRuntimeTurn {
  /** Harness message id */
  messageId?: string;
  /** 固定为 assistant */
  role: "assistant";
  /** 消息时间 */
  created_at?: string;
  /** meta.status */
  status?: string;
  /** meta.tool_calls */
  toolCalls?: number;
  /** 逐步 trace（model_call / tool_call 等） */
  trace: unknown[];
  /** 回复正文预览（表格用，截断） */
  contentPreview: string;
  /** 完整 assistant 正文（来自上游 message.content） */
  fullContent: string;
  /** 配对的上一条 user 需求预览（截断） */
  userGoalPreview?: string;
  /** 完整 user 正文 */
  fullUserGoal?: string;
  /** 上游 message.meta 原样保留 */
  meta?: Record<string, unknown>;
}

/**
 * 导出用：当前会话的完整运行日志包。
 */
export interface HarnessConversationRuntimeLogBundle {
  /** conversationId */
  conversationId: string;
  /** 会话标题 */
  title?: string;
  /** 各 assistant 轮次 trace */
  turns: HarnessConversationRuntimeTurn[];
  /** 原始 messages 条数 */
  messageCount: number;
}

/**
 * 从普通对象安全读取 meta 字段。
 *
 * @param value - message.meta
 * @returns meta 对象或 undefined
 */
function asMetaRecord(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/**
 * 从 Harness 会话 messages 提取各轮 assistant 的完整 trace。
 * 对话建站路径的「完整运行日志」以该数据为准，而非 /api/sessions（多数条目 trace 为空）。
 *
 * @param messages - GET /api/conversations/{id} 返回的 messages
 * @returns 按时间顺序的 assistant 运行轮次
 */
export function extractRuntimeTurnsFromMessages(
  messages: HarnessConversationMessage[],
): HarnessConversationRuntimeTurn[] {
  const turns: HarnessConversationRuntimeTurn[] = [];
  let lastUserPreview = "";
  let lastUserFull = "";

  for (const msg of messages) {
    const role = typeof msg.role === "string" ? msg.role : "";
    const content = typeof msg.content === "string" ? msg.content : "";

    if (role === "user") {
      lastUserFull = content;
      lastUserPreview = content.replace(/\s+/g, " ").trim().slice(0, 200);
      continue;
    }

    if (role !== "assistant") {
      continue;
    }

    const extended = msg as HarnessConversationMessage & { fullContent?: string };
    const fullFromMessage =
      typeof extended.fullContent === "string" && extended.fullContent.trim()
        ? extended.fullContent.trim()
        : content;
    const meta = asMetaRecord(msg.meta);
    const trace = Array.isArray(meta?.trace) ? meta!.trace : [];
    const toolCalls =
      typeof meta?.tool_calls === "number" && Number.isFinite(meta.tool_calls)
        ? meta.tool_calls
        : undefined;

    turns.push({
      messageId: typeof msg.id === "string" ? msg.id : undefined,
      role: "assistant",
      created_at: typeof msg.created_at === "string" ? msg.created_at : undefined,
      status: typeof meta?.status === "string" ? meta.status : undefined,
      toolCalls,
      trace,
      contentPreview: fullFromMessage.replace(/\s+/g, " ").trim().slice(0, 160),
      fullContent: fullFromMessage,
      userGoalPreview: lastUserPreview || undefined,
      fullUserGoal: lastUserFull || undefined,
      meta: meta ? { ...meta } : undefined,
    });
    lastUserPreview = "";
    lastUserFull = "";
  }

  return turns;
}

/**
 * 组装可下载/复制的运行日志 JSON。
 *
 * @param conversationId - 会话 id
 * @param title - 会话标题
 * @param messages - 全量 messages
 * @returns 日志包
 */
export function buildConversationRuntimeLogBundle(
  conversationId: string,
  title: string | undefined,
  messages: HarnessConversationMessage[],
): HarnessConversationRuntimeLogBundle {
  return {
    conversationId,
    title,
    turns: extractRuntimeTurnsFromMessages(messages),
    messageCount: messages.length,
  };
}