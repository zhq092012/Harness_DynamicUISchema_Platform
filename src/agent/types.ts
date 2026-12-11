import type {
  ArtifactFallbackInfo,
  AssistantMessageArtifact,
  HarnessArtifactType,
} from "@/agent/artifacts";
import type { GenerationMode } from "@/agent/generationMode";
import type { HarnessChatEnvelope, HarnessTurn } from "@/agent/harnessChatEnvelope";
import type { AgentTurnMetadata } from "@/agent/extractUiSchemaText";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import type { ReportDocument } from "@/schema/reportSchema";
import type { UISchema } from "@/schema/uiSchema";

export type {
  AgentTurnMetadata,
  HarnessChatEnvelope,
  HarnessConversationMessage,
  HarnessTurn,
};

/**
 * 发给 AgentClient 的一轮请求。
 * currentSchema 只留在客户端，Harness chat 只接收 goal。
 */
export interface HarnessAgentRequest {
  /** 用户自然语言，映射为 goal */
  message: string;
  /** 真实 Harness conversationId；未选会话时为 null */
  conversationId: string | null;
  /** 当前页面 Schema，首轮可为 null */
  currentSchema: UISchema | null;
  /** 业务生成模式；传给本地代理后写入 goal 标记 */
  generationMode?: GenerationMode;
}

/**
 * Harness 会话列表项（来自 GET /api/conversations）。
 */
export interface HarnessConversationSummary {
  /** 会话 id */
  id: string;
  agent_id?: string;
  title?: string;
  status?: string;
  summary?: string;
  message_count?: number;
  created_at?: string;
  updated_at?: string;
}

/**
 * Harness 会话详情（来自 GET /api/conversations/{id}）。
 */
export interface HarnessConversationDetail extends HarnessConversationSummary {
  meta?: Record<string, unknown>;
  messages: HarnessConversationMessage[];
}

/**
 * 创建会话结果。
 */
export interface CreateConversationResult {
  success: boolean;
  conversationId?: string;
  title?: string;
  /** 上游或服务端记录的 agent_id。浏览器不能用它指定下一次调用。 */
  agentId?: string;
  /** 创建时的会话种类。 */
  sessionKind?: "default" | "cloudmap";
  error?: string;
}

/** 用户从本会话回答中选中的一段，原样进入下一轮。 */
export interface CloudMapSelectedContext {
  /** 来源消息或本轮 id。 */
  sourceTurnId: string;
  /** 展示块 id。没有上游 id 时是界面局部 id。 */
  sourceBlockId?: string;
  /** 选中的原文。 */
  content: string;
  /** 原文形态。 */
  contentType: "text" | "markdown" | "json";
}

/** 云图专属聊天请求。不携带 UI Schema。 */
export interface CloudMapChatRequest {
  /** 已绑定云图 Agent 的会话。 */
  conversationId: string;
  /** 用户问题，与引用分开。 */
  message: string;
  /** 未选择时省略。 */
  selectedContext?: CloudMapSelectedContext;
  /** 固定云图模式，服务端据此跳过 Schema/Report。 */
  generationMode: "cloudmap";
}

/**
 * 列表查询结果。
 */
export interface ListConversationsResult {
  success: boolean;
  conversations: HarnessConversationSummary[];
  error?: string;
}

/**
 * 会话详情结果。
 */
export interface GetConversationResult {
  success: boolean;
  conversation?: HarnessConversationDetail;
  error?: string;
}

/**
 * Harness Agent 运行会话（GET /api/sessions）摘要或详情。
 */
export interface HarnessRuntimeSession {
  /** 运行会话 id，形如 ses_… */
  id: string;
  agent_id?: string;
  goal?: string;
  status?: string;
  /** 逐步运行 trace（model_call、tool 等） */
  trace?: unknown[];
  result?: unknown;
  created_at?: string;
  conversation_id?: string;
}

/**
 * 运行会话列表结果。
 */
export interface ListHarnessSessionsResult {
  success: boolean;
  sessions: HarnessRuntimeSession[];
  error?: string;
}

/**
 * 单条运行会话详情结果。
 */
export interface GetHarnessSessionResult {
  success: boolean;
  session?: HarnessRuntimeSession;
  error?: string;
}

/**
 * generatePage 统一响应。
 */
export interface HarnessAgentResponse {
  /** 结构化生成任务是否成功；普通对话成功或 fallback 展示时为 false 时见 artifactStatus */
  success: boolean;
  adapterMode: "mock" | "http";
  /** 本轮产物类型 */
  artifactType?: HarnessArtifactType;
  /** done=正常产物；fallback=结构化失败后的正文回退 */
  artifactStatus?: "done" | "fallback" | "error";
  /** 业务模式下的结构化生成是否成功 */
  generationSucceeded?: boolean;
  conversationId?: string;
  message?: string;
  /** 代理状态行摘要（兼容旧字段） */
  assistantMessage?: string;
  /** 普通消息正文产物 */
  assistantMessageArtifact?: AssistantMessageArtifact;
  /** 结构化失败回退说明 */
  fallback?: ArtifactFallbackInfo;
  uiSchemaText?: string;
  /** business-report 时的 JSON 文本 */
  reportDocumentText?: string;
  /** business-report 解析对象（可选，便于预览） */
  reportDocument?: ReportDocument;
  status?: string;
  metadata?: AgentTurnMetadata;
  /**
   * 本地代理是否已将 currentSchema 嵌入 Harness goal（来自 server agentProxy）。
   * undefined 表示未获得代理确认。
   */
  currentSchemaEmbeddedInGoal?: boolean;
  error?: string;
}

/**
 * AgentClient：Mock 与 HTTP 共用契约。
 */
export interface AgentClient {
  /**
   * POST /api/conversations。
   *
   * @param title - 会话标题，默认「新会话」
   */
  createConversation(title?: string, sessionKind?: "default" | "cloudmap"): Promise<CreateConversationResult>;

  /** GET /api/conversations */
  listConversations(): Promise<ListConversationsResult>;

  /**
   * GET /api/conversations/{conversationId}
   *
   * @param conversationId - 真实会话 id
   */
  getConversation(conversationId: string): Promise<GetConversationResult>;

  /** GET /api/sessions：平台 Agent 运行日志列表 */
  listHarnessSessions(options?: {
    conversationId?: string;
    agentId?: string;
    limit?: number;
  }): Promise<ListHarnessSessionsResult>;

  /**
   * GET /api/sessions/{sessionId}：含完整 trace 的单次运行
   *
   * @param sessionId - 运行会话 id
   */
  getHarnessSession(sessionId: string): Promise<GetHarnessSessionResult>;

  /**
   * POST chat，经本地代理转发 goal。
   *
   * @param request - 消息、会话、本地 currentSchema
   */
  generatePage(request: HarnessAgentRequest): Promise<HarnessAgentResponse>;
}