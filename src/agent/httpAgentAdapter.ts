import { isHarnessConversationId } from "@/agent/conversationId";
import { extractUiSchemaText, type AgentTurnMetadata } from "@/agent/extractUiSchemaText";
import { asRecord, isPlainObject, proxyJson, readProxyError } from "@/agent/httpTransport";
import type {
  AgentClient,
  CreateConversationResult,
  GetConversationResult,
  HarnessAgentRequest,
  HarnessAgentResponse,
  HarnessConversationDetail,
  HarnessConversationSummary,
  ListConversationsResult,
} from "@/agent/types";

/** chat 请求超时 */
const CLIENT_CHAT_TIMEOUT_MS = 200_000;

/** 会话 CRUD 超时 */
const CLIENT_CONVERSATION_TIMEOUT_MS = 30_000;

/**
 * HTTP 适配器：只访问本地 /api/harness 代理。
 */
export class HttpAgentAdapter implements AgentClient {
  /** 最近一次 generatePage 保留的 currentSchema，不发给 Harness */
  private retainedSchema: HarnessAgentRequest["currentSchema"] = null;

  /**
   * @param proxyBase - 例如 `/api/harness`
   */
  constructor(private readonly proxyBase: string) {}

  /** @inheritdoc */
  get retainedCurrentSchema(): HarnessAgentRequest["currentSchema"] {
    return this.retainedSchema;
  }

  /** @inheritdoc */
  async createConversation(title?: string): Promise<CreateConversationResult> {
    const { response, body } = await proxyJson(`${this.proxyBase}/conversations`, {
      method: "POST",
      body: { title: title?.trim() || "新会话" },
      timeoutMs: CLIENT_CONVERSATION_TIMEOUT_MS,
    });
    const record = asRecord(body);
    if (!response.ok || record?.success === false) {
      return {
        success: false,
        error: readProxyError(body) ?? (typeof record?.error === "string" ? record.error : `HTTP ${response.status}`),
      };
    }
    const conversationId = typeof record?.conversationId === "string" ? record.conversationId : undefined;
    if (!isHarnessConversationId(conversationId)) {
      return { success: false, error: "代理未返回合法 conversationId" };
    }
    return {
      success: true,
      conversationId,
      title: typeof record?.title === "string" ? record.title : title,
    };
  }

  /** @inheritdoc */
  async listConversations(): Promise<ListConversationsResult> {
    const { response, body } = await proxyJson(`${this.proxyBase}/conversations`, {
      method: "GET",
      timeoutMs: CLIENT_CONVERSATION_TIMEOUT_MS,
    });
    const record = asRecord(body);
    if (!response.ok || record?.success === false) {
      return {
        success: false,
        conversations: [],
        error: readProxyError(body) ?? `HTTP ${response.status}`,
      };
    }
    const raw = record?.conversations;
    const conversations = Array.isArray(raw)
      ? raw
          .map(normalizeConversationSummary)
          .filter((item): item is HarnessConversationSummary => item !== null)
      : [];
    return { success: true, conversations };
  }

  /** @inheritdoc */
  async getConversation(conversationId: string): Promise<GetConversationResult> {
    if (!isHarnessConversationId(conversationId)) {
      return { success: false, error: "conversationId 格式无效" };
    }
    const { response, body } = await proxyJson(
      `${this.proxyBase}/conversations/${encodeURIComponent(conversationId)}`,
      { method: "GET", timeoutMs: CLIENT_CONVERSATION_TIMEOUT_MS },
    );
    const record = asRecord(body);
    if (!response.ok || record?.success === false) {
      return {
        success: false,
        error: readProxyError(body) ?? `HTTP ${response.status}`,
      };
    }
    const conversation = normalizeConversationDetail(record?.conversation);
    if (!conversation) {
      return { success: false, error: "代理返回的会话详情无效" };
    }
    return { success: true, conversation };
  }

  /** @inheritdoc */
  async generatePage(request: HarnessAgentRequest): Promise<HarnessAgentResponse> {
    this.retainedSchema = request.currentSchema;

    if (!isHarnessConversationId(request.conversationId)) {
      return {
        success: false,
        adapterMode: "http",
        error: "请先新建或选择 Harness 会话",
      };
    }

    const { response, body } = await proxyJson(`${this.proxyBase}/agent/chat`, {
      method: "POST",
      body: {
        message: request.message,
        conversationId: request.conversationId,
        currentSchema: request.currentSchema,
      },
      timeoutMs: CLIENT_CHAT_TIMEOUT_MS,
    });

    const record = asRecord(body);
    const conversationId =
      record && typeof record.conversationId === "string"
        ? record.conversationId
        : request.conversationId;
    const proxyMetadata = readProxyMetadata(record);

    const currentSchemaEmbeddedInGoal = readCurrentSchemaEmbedded(record);

    if (!response.ok) {
      return {
        success: false,
        adapterMode: "http",
        conversationId,
        status: record && typeof record.status === "string" ? record.status : undefined,
        metadata: proxyMetadata,
        currentSchemaEmbeddedInGoal,
        error: readProxyError(body) ?? `本地代理 HTTP ${response.status}`,
      };
    }

    if (
      record &&
      record.artifactType === "business-report" &&
      isPlainObject(record.report) &&
      record.status === "done"
    ) {
      const message =
        typeof record.message === "string" ? record.message : "业务报告生成完成";
      const reportText =
        typeof record.reportDocumentText === "string"
          ? record.reportDocumentText
          : JSON.stringify(record.report, null, 2);
      return {
        success: true,
        adapterMode: "http",
        artifactType: "business-report",
        conversationId,
        message,
        assistantMessage: message,
        reportDocumentText: reportText,
        reportDocument: record.report as HarnessAgentResponse["reportDocument"],
        status: "done",
        metadata: proxyMetadata,
        currentSchemaEmbeddedInGoal,
      };
    }

    if (record && isPlainObject(record.uiSchema) && record.status === "done") {
      const message = typeof record.message === "string" ? record.message : "页面生成完成";
      return {
        success: true,
        adapterMode: "http",
        artifactType: "ui-schema",
        conversationId,
        message,
        assistantMessage: message,
        uiSchemaText: JSON.stringify(record.uiSchema, null, 2),
        status: "done",
        metadata: proxyMetadata,
        currentSchemaEmbeddedInGoal,
      };
    }

    const extracted = extractUiSchemaText(body);
    if (!extracted.ok) {
      return {
        success: false,
        adapterMode: "http",
        conversationId,
        status: extracted.status,
        metadata: extracted.metadata ?? proxyMetadata,
        currentSchemaEmbeddedInGoal,
        error: extracted.error,
      };
    }

    return {
      success: true,
      adapterMode: "http",
      artifactType: "ui-schema",
      conversationId,
      currentSchemaEmbeddedInGoal,
      message: "页面生成完成",
      assistantMessage: "页面生成完成",
      uiSchemaText: extracted.uiSchemaText,
      status: extracted.status,
      metadata: extracted.metadata,
    };
  }
}

/**
 * 规范化列表项。
 *
 * @param value - 原始对象
 * @returns 摘要或 null
 */
function normalizeConversationSummary(value: unknown): HarnessConversationSummary | null {
  const record = asRecord(value);
  if (!record || typeof record.id !== "string") {
    return null;
  }
  return {
    id: record.id,
    agent_id: typeof record.agent_id === "string" ? record.agent_id : undefined,
    title: typeof record.title === "string" ? record.title : undefined,
    status: typeof record.status === "string" ? record.status : undefined,
    summary: typeof record.summary === "string" ? record.summary : undefined,
    message_count: typeof record.message_count === "number" ? record.message_count : undefined,
    created_at: typeof record.created_at === "string" ? record.created_at : undefined,
    updated_at: typeof record.updated_at === "string" ? record.updated_at : undefined,
  };
}

/**
 * 规范化详情。
 *
 * @param value - 原始对象
 * @returns 详情或 null
 */
function normalizeConversationDetail(value: unknown): HarnessConversationDetail | null {
  const base = normalizeConversationSummary(value);
  const record = asRecord(value);
  if (!base || !record) {
    return null;
  }
  const messages = Array.isArray(record.messages) ? record.messages : [];
  return {
    ...base,
    meta: isPlainObject(record.meta) ? record.meta : undefined,
    messages: messages as HarnessConversationDetail["messages"],
  };
}

/**
 * 读取代理 metadata。
 *
 * @param record - 响应 JSON
 * @returns 诊断信息
 */
function readProxyMetadata(record: Record<string, unknown> | null): AgentTurnMetadata | undefined {
  if (!record || !isPlainObject(record.metadata)) {
    return undefined;
  }
  return record.metadata as AgentTurnMetadata;
}

/**
 * 读取代理是否已将 currentSchema 嵌入 goal。
 *
 * @param record - 代理 JSON
 */
function readCurrentSchemaEmbedded(
  record: Record<string, unknown> | null,
): boolean | undefined {
  if (!record) {
    return undefined;
  }
  if (typeof record.currentSchemaForwarded === "boolean") {
    return record.currentSchemaForwarded;
  }
  return undefined;
}