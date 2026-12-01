import { isHarnessConversationId } from "@/agent/conversationId";
import { extractUiSchemaText, type AgentTurnMetadata } from "@/agent/extractUiSchemaText";
import type {
  AgentClient,
  CreateConversationResult,
  HarnessAgentRequest,
  HarnessAgentResponse,
} from "@/agent/types";

/**
 * 浏览器等待本地代理的上限。
 * 略长于服务端默认的 Harness 超时，让超时错误由代理返回。
 */
const CLIENT_REQUEST_TIMEOUT_MS = 200_000;

/**
 * HTTP 适配器。浏览器只请求本地 Server Proxy，由代理访问 Harness。
 */
export class HttpAgentAdapter implements AgentClient {
  /**
   * 最近一次请求携带的当前 Schema。
   * 只存在于适配器实例中，发往 Harness 的请求体不包含它。
   */
  private retainedSchema: HarnessAgentRequest["currentSchema"] = null;

  /**
   * @param endpoint - 本地代理地址，默认 `/api/harness/agent/chat`
   */
  constructor(private readonly endpoint: string) {}

  /**
   * 读取仍保留在适配器内的当前 Schema。
   *
   * @returns 最近一次 generatePage 收到的 Schema；还没有请求时为 null
   */
  get retainedCurrentSchema(): HarnessAgentRequest["currentSchema"] {
    return this.retainedSchema;
  }

  /**
   * 新建会话接口尚未确认，因此不访问网络。
   *
   * @returns 固定的未实现结果
   */
  async createConversation(): Promise<CreateConversationResult> {
    return {
      success: false,
      error: "新建会话接口尚未确认。请填写已有的 Harness conversationId。",
    };
  }

  /**
   * 把 message 交给本地代理。conversationId 必须是真实 Harness 会话 ID。
   *
   * @param request - 用户消息、会话 ID、当前 Schema
   * @returns 代理返回的统一结果；Schema 文本仍交给页面里的 Zod 校验
   */
  async generatePage(request: HarnessAgentRequest): Promise<HarnessAgentResponse> {
    this.retainedSchema = request.currentSchema;

    if (!isHarnessConversationId(request.conversationId)) {
      return {
        success: false,
        adapterMode: "http",
        error: "请填写已在 Harness 中存在的 conversationId。页面上的本地会话 ID 不会发给 Harness。",
      };
    }

    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          message: request.message,
          conversationId: request.conversationId,
          currentSchema: request.currentSchema,
        }),
        signal: AbortSignal.timeout(CLIENT_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return {
        success: false,
        adapterMode: "http",
        error: `无法连接本地 Harness 代理: ${toErrorMessage(error)}`,
      };
    }

    const body = await readResponseBody(response);
    const record = asRecord(body);
    const metadata = readProxyMetadata(record) ?? (record ? undefined : undefined);
    const conversationId =
      record && typeof record.conversationId === "string"
        ? record.conversationId
        : request.conversationId;

    if (!response.ok) {
      return {
        success: false,
        adapterMode: "http",
        conversationId,
        status: record && typeof record.status === "string" ? record.status : undefined,
        metadata: readProxyMetadata(record),
        error: readError(record) ?? `本地代理 HTTP ${response.status}`,
      };
    }

    if (record && isPlainObject(record.uiSchema) && record.status === "done") {
      const message = typeof record.message === "string" ? record.message : "页面生成完成";
      return {
        success: true,
        adapterMode: "http",
        conversationId,
        message,
        assistantMessage: message,
        uiSchemaText: JSON.stringify(record.uiSchema, null, 2),
        status: "done",
        metadata: readProxyMetadata(record),
      };
    }

    const extracted = extractUiSchemaText(body);
    if (!extracted.ok) {
      return {
        success: false,
        adapterMode: "http",
        conversationId,
        status: extracted.status,
        metadata: extracted.metadata ?? metadata,
        error: extracted.error,
      };
    }

    return {
      success: true,
      adapterMode: "http",
      conversationId,
      message: "页面生成完成",
      assistantMessage: "页面生成完成",
      uiSchemaText: extracted.uiSchemaText,
      status: extracted.status,
      metadata: extracted.metadata,
    };
  }
}

/**
 * 把未知异常转成短错误文本。
 *
 * @param error - fetch 抛出的值
 * @returns 展示用说明
 */
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return "等待本地代理超时";
    }
    return error.message;
  }
  return "网络请求失败";
}

/**
 * 读取响应 JSON。非 JSON 时收成带 error 的对象，避免把 HTML 直接交给 Schema 解析。
 *
 * @param response - fetch 响应
 * @returns 解析后的正文
 */
async function readResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      return await response.json();
    } catch {
      return { error: "本地代理返回了无法解析的 JSON" };
    }
  }

  const text = await response.text();
  return { error: text.replace(/\s+/g, " ").trim().slice(0, 300) || response.statusText };
}

/**
 * 收窄为普通对象。
 *
 * @param value - 任意 JSON
 * @returns 对象本身，或 null
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

/**
 * 判断值是可序列化的普通对象。
 *
 * @param value - 任意值
 * @returns 非 null、非数组的对象时为 true
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * 读取错误字段。
 *
 * @param record - 代理 JSON
 * @returns 错误文本；没有时返回 undefined
 */
function readError(record: Record<string, unknown> | null): string | undefined {
  if (!record) {
    return undefined;
  }
  return typeof record.error === "string" && record.error.trim() ? record.error : undefined;
}

/**
 * 读取代理已整理好的 metadata。
 *
 * @param record - 代理 JSON
 * @returns 诊断信息；没有 metadata 对象时返回 undefined
 */
function readProxyMetadata(record: Record<string, unknown> | null): AgentTurnMetadata | undefined {
  if (!record || !isPlainObject(record.metadata)) {
    return undefined;
  }
  return record.metadata as AgentTurnMetadata;
}
