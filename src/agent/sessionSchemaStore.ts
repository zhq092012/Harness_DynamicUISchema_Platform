import type { ArtifactFallbackInfo, AssistantMessageArtifact } from "@/agent/artifacts";
import type { GenerationMode } from "@/agent/generationMode";
import type { AgentTurnMetadata } from "@/agent/types";
import type { CloudMapConversationUiState } from "@/cloudmap/cloudMapUiStateTypes";

/** localStorage 根键 */
export const SESSION_SCHEMA_STORE_KEY = "harness-component-demo.sessionSchemaStore.v1";

/**
 * 一轮用户提问与 Agent 回答。
 * 不要求 Schema 或报告校验通过。
 */
export interface AgentTurnLogEntry {
  /** 记录 id */
  turnId: string;
  /** 用户本轮输入 */
  question: string;
  /** Agent 回答、失败说明或生成结果摘要 */
  answer: string;
  /** 记录时间 ISO */
  createdAt: string;
}

/**
 * 版本列表中的产物种类。
 * 旧记录没有该字段时，按页面 Schema 处理。
 */
export type SchemaVersionArtifactKind =
  /** 通过校验的 UI Schema 页面 */
  | "ui-schema"
  /** 通过校验的业务报告 */
  | "business-report"
  /** 普通对话或结构化失败后的原文 */
  | "assistant-message"
  /** 静态 HTML 文档 */
  | "static-html";

/**
 * 一次可切换的生成版本。
 * 页面 Schema、报告和普通回答都进入同一列表。
 */
export interface SchemaVersionRecord {
  /** 版本 id */
  versionId: string;
  /** 所属 Harness 会话 */
  conversationId: string;
  /** 用户需求原文，原样保留 */
  userMessage: string;
  /** 用户在下拉框中选择的生成模式（若有） */
  generationMode?: GenerationMode;
  /** 本版正文：页面 JSON、报告 JSON 或普通回答 */
  uiSchemaText: string;
  /** 页面组件 type 摘要；报告和问答用固定标签 */
  componentTypes: string[];
  /** 产物种类。缺省表示旧的页面 Schema 版本 */
  artifactKind?: SchemaVersionArtifactKind;
  /** 创建时间 ISO */
  createdAt: string;
  /** 本轮 Harness 诊断 */
  metadata?: AgentTurnMetadata;
}

/**
 * 单个 conversationId 在浏览器侧的页面状态。
 */
export interface ConversationLocalState {
  /** 会话 id */
  conversationId: string;
  /** 会话标题 */
  title: string;
  /** 当前生效 Schema JSON；无则为 null */
  currentSchemaText: string | null;
  /** Schema 面板最近一次展示的 Agent JSON（含校验未通过） */
  lastSchemaPanelText?: string | null;
  /** 最近一次 Schema 校验/渲染失败原因；成功轮次应清空 */
  lastSchemaRenderErrors?: string[];
  /** 该会话最近一次 Agent 生成时用户选择的生成模式 */
  lastGenerationMode?: GenerationMode;
  /** 最近一次普通对话正文（可选，旧数据无此字段） */
  lastAssistantMessageArtifact?: AssistantMessageArtifact | null;
  /** 结构化失败回退说明 */
  lastAssistantArtifactFallback?: ArtifactFallbackInfo;
  /** 按时间顺序的版本历史 */
  schemaHistory: SchemaVersionRecord[];
  /** 本会话每一轮提问与回答，含失败轮次 */
  turnLog?: AgentTurnLogEntry[];
  /** 云图：引用、草稿、焦点与版本选择（刷新后恢复） */
  cloudMapUiState?: CloudMapConversationUiState;
  /** 创建时间 ISO */
  createdAt: string;
  /** 更新时间 ISO */
  updatedAt: string;
}

/**
 * 全站本地会话 Schema 存储，按 conversationId 隔离，支持切换活跃会话。
 */
export interface SessionSchemaStore {
  /** 当前选中的 Harness conversationId */
  activeConversationId: string | null;
  /** 会话列表，按 conversationId 索引 */
  conversations: Record<string, ConversationLocalState>;
}

/**
 * 生成版本 id。
 *
 * @returns UUID 或时间戳后备
 */
export function createVersionId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `ver-${Date.now()}`;
}

/**
 * 读取存储；损坏时返回空仓库。
 *
 * @returns SessionSchemaStore
 */
export function loadSessionSchemaStore(): SessionSchemaStore {
  try {
    const raw = localStorage.getItem(SESSION_SCHEMA_STORE_KEY);
    if (!raw) {
      return { activeConversationId: null, conversations: {} };
    }
    const parsed = JSON.parse(raw) as SessionSchemaStore;
    if (!parsed || typeof parsed !== "object" || !parsed.conversations) {
      return { activeConversationId: null, conversations: {} };
    }
    return {
      activeConversationId:
        typeof parsed.activeConversationId === "string" ? parsed.activeConversationId : null,
      conversations: parsed.conversations ?? {},
    };
  } catch {
    return { activeConversationId: null, conversations: {} };
  }
}

/**
 * 写入 localStorage。
 *
 * @param store - 完整仓库
 */
export function saveSessionSchemaStore(store: SessionSchemaStore): void {
  try {
    localStorage.setItem(SESSION_SCHEMA_STORE_KEY, JSON.stringify(store));
  } catch {
    /* 存储禁用时静默失败 */
  }
}

/**
 * 确保某会话有本地状态桶。
 *
 * @param store - 仓库
 * @param conversationId - Harness id
 * @param title - 会话标题
 * @returns 该会话状态
 */
export function ensureConversationState(
  store: SessionSchemaStore,
  conversationId: string,
  title = "新会话",
): ConversationLocalState {
  const existing = store.conversations[conversationId];
  if (existing) {
    if (title && existing.title !== title) {
      existing.title = title;
      existing.updatedAt = new Date().toISOString();
    }
    return existing;
  }
  const now = new Date().toISOString();
  const created: ConversationLocalState = {
    conversationId,
    title,
    currentSchemaText: null,
    schemaHistory: [],
    turnLog: [],
    createdAt: now,
    updatedAt: now,
  };
  store.conversations[conversationId] = created;
  return created;
}

/**
 * 追加一条通过校验的 Schema 版本，并设为当前页。
 *
 * @param store - 仓库
 * @param payload - 版本内容
 */
export function appendSchemaVersion(
  store: SessionSchemaStore,
  payload: {
    conversationId: string;
    title?: string;
    userMessage: string;
    generationMode?: GenerationMode;
    uiSchemaText: string;
    componentTypes: string[];
    artifactKind?: SchemaVersionArtifactKind;
    metadata?: AgentTurnMetadata;
  },
): SchemaVersionRecord {
  const bucket = ensureConversationState(store, payload.conversationId, payload.title);
  if (payload.generationMode) {
    bucket.lastGenerationMode = payload.generationMode;
  }
  const artifactKind = payload.artifactKind ?? "ui-schema";
  const record: SchemaVersionRecord = {
    versionId: createVersionId(),
    conversationId: payload.conversationId,
    userMessage: payload.userMessage,
    generationMode: payload.generationMode,
    uiSchemaText: payload.uiSchemaText,
    componentTypes: payload.componentTypes,
    artifactKind,
    createdAt: new Date().toISOString(),
    metadata: payload.metadata,
  };
  bucket.schemaHistory.push(record);
  if (artifactKind === "ui-schema") {
    bucket.currentSchemaText = payload.uiSchemaText;
    bucket.lastSchemaPanelText = payload.uiSchemaText;
    bucket.lastSchemaRenderErrors = [];
  } else if (artifactKind === "business-report") {
    bucket.lastSchemaPanelText = payload.uiSchemaText;
    bucket.lastSchemaRenderErrors = [];
  }
  bucket.updatedAt = record.createdAt;
  store.activeConversationId = payload.conversationId;
  saveSessionSchemaStore(store);
  return record;
}

/**
 * 追加一轮问答。失败、普通正文和成功 Schema 都记录。
 *
 * @param store - 仓库
 * @param conversationId - Harness 会话 id
 * @param question - 用户输入
 * @param answer - 本轮可见回答
 * @param title - 会话标题
 */
export function appendAgentTurnLog(
  store: SessionSchemaStore,
  conversationId: string,
  question: string,
  answer: string,
  title?: string,
): AgentTurnLogEntry {
  const bucket = ensureConversationState(store, conversationId, title ?? "新会话");
  if (!bucket.turnLog) {
    bucket.turnLog = [];
  }
  const entry: AgentTurnLogEntry = {
    turnId: createVersionId(),
    question,
    answer,
    createdAt: new Date().toISOString(),
  };
  bucket.turnLog.push(entry);
  bucket.updatedAt = entry.createdAt;
  saveSessionSchemaStore(store);
  return entry;
}

/**
 * 新建 Harness 会话后清空该会话页面状态。
 *
 * @param store - 仓库
 * @param conversationId - 新 id
 * @param title - 标题
 */
export function resetConversationPageState(
  store: SessionSchemaStore,
  conversationId: string,
  title: string,
): ConversationLocalState {
  const now = new Date().toISOString();
  const bucket: ConversationLocalState = {
    conversationId,
    title,
    currentSchemaText: null,
    lastSchemaPanelText: null,
    lastSchemaRenderErrors: [],
    schemaHistory: [],
    turnLog: [],
    createdAt: now,
    updatedAt: now,
  };
  store.conversations[conversationId] = bucket;
  store.activeConversationId = conversationId;
  saveSessionSchemaStore(store);
  return bucket;
}

/**
 * 切换活跃会话。
 *
 * @param store - 仓库
 * @param conversationId - 目标 id
 */
export function setActiveConversation(store: SessionSchemaStore, conversationId: string): void {
  store.activeConversationId = conversationId;
  saveSessionSchemaStore(store);
}

/**
 * 记录 Schema 面板展示的 Agent 输出及失败原因（生成失败或仅校验未通过时调用）。
 *
 * @param store - 仓库
 * @param conversationId - Harness 会话 id
 * @param schemaText - Agent 返回或面板中的 JSON
 * @param renderErrors - 人类可读失败原因；空数组表示清除错误记录
 * @param title - 可选标题
 */
export function rememberConversationSchemaPanel(
  store: SessionSchemaStore,
  conversationId: string,
  schemaText: string,
  renderErrors: string[],
  title?: string,
): void {
  const trimmed = schemaText.trim();
  if (!trimmed) {
    return;
  }
  const bucket = ensureConversationState(store, conversationId, title ?? "新会话");
  bucket.lastSchemaPanelText = trimmed;
  bucket.lastSchemaRenderErrors = renderErrors.length ? [...renderErrors] : [];
  bucket.updatedAt = new Date().toISOString();
  saveSessionSchemaStore(store);
}

/**
 * 记录该会话最近一次用户在下拉框中选择的生成模式（生成请求发出时调用，含失败轮次）。
 *
 * @param store - 仓库
 * @param conversationId - Harness 会话 id
 * @param mode - 生成模式
 * @param title - 可选标题，用于 ensure
 */
export function rememberConversationGenerationMode(
  store: SessionSchemaStore,
  conversationId: string,
  mode: GenerationMode,
  title?: string,
): void {
  const bucket = ensureConversationState(store, conversationId, title ?? "新会话");
  bucket.lastGenerationMode = mode;
  bucket.updatedAt = new Date().toISOString();
  saveSessionSchemaStore(store);
}

/**
 * 取上一版本 Schema 文本（不含当前最新一条时可指定 skipCurrent）。
 *
 * @param bucket - 会话状态
 * @returns 上一版 JSON；没有时 undefined
 */
export function getPreviousSchemaText(bucket: ConversationLocalState): string | undefined {
  if (bucket.schemaHistory.length < 2) {
    return undefined;
  }
  return bucket.schemaHistory[bucket.schemaHistory.length - 2]?.uiSchemaText;
}
