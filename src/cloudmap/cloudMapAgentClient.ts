/**
 * 浏览器只把云图问题和引用发给本地代理，不携带 Schema，也不指定 agentId。
 */
import { proxyJson, readProxyError, asRecord } from "@/agent/httpTransport";
import type { CloudMapChatRequest, CloudMapSelectedContext } from "@/agent/types";

/** 云图聊天结果。原文保留，展示由适配器另做。 */
export interface CloudMapChatResult {
  /** 代理是否返回了可展示正文。 */
  success: boolean;
  /** 助手正文。失败时为空字符串。 */
  assistantMessage: string;
  /** 上游原始 JSON。 */
  rawResponse: unknown;
  /** 实际发送的引用快照。 */
  selectedContext: CloudMapSelectedContext | null;
  /** 错误说明。 */
  error?: string;
}

/**
 * @param request - 云图聊天请求
 */
export async function sendCloudMapChat(request: CloudMapChatRequest): Promise<CloudMapChatResult> {
  const { response, body } = await proxyJson("/api/harness/agent/chat", {
    method: "POST",
    body: {
      conversationId: request.conversationId,
      message: request.message,
      selectedContext: request.selectedContext,
      generationMode: "cloudmap",
    },
    timeoutMs: 200_000,
  });
  const record = asRecord(body);
  const selected = record?.selectedContext;
  const selectedContext = isSelectedContext(selected) ? selected : request.selectedContext ?? null;
  if (!response.ok || record?.success === false) {
    return {
      success: false,
      assistantMessage: typeof record?.assistantMessage === "string" ? record.assistantMessage : "",
      rawResponse: record?.rawResponse ?? body,
      selectedContext,
      error: readProxyError(body) ?? (typeof record?.error === "string" ? record.error : `HTTP ${response.status}`),
    };
  }
  return {
    success: true,
    assistantMessage: typeof record?.assistantMessage === "string" ? record.assistantMessage : "",
    rawResponse: record?.rawResponse ?? body,
    selectedContext,
    error: typeof record?.error === "string" ? record.error : undefined,
  };
}

/**
 * @param value - 响应里的引用
 */
function isSelectedContext(value: unknown): value is CloudMapSelectedContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.sourceTurnId === "string" && typeof record.content === "string"
    && (record.contentType === "text" || record.contentType === "markdown" || record.contentType === "json");
}
