/**
 * 云图界面状态持久化：引用、草稿、步骤高亮、结果图焦点、右侧版本选择与本地轮次权威标记。
 */
import {
  ensureConversationState,
  saveSessionSchemaStore,
  type ConversationLocalState,
  type SessionSchemaStore,
} from "@/agent/sessionSchemaStore";
import type { CloudMapConversationUiState } from "@/cloudmap/cloudMapUiStateTypes";
import {
  cloudMapActiveTurnId,
  cloudMapCitation,
  cloudMapDraft,
  cloudMapFocusedResultNodeId,
  cloudMapGuideStepId,
  restoreCloudMapTurn,
} from "@/cloudmap/cloudMapAgentSession";

export type { CloudMapConversationUiState } from "@/cloudmap/cloudMapUiStateTypes";

/** 由 App 注入：写入右侧版本选中 id。 */
let writeSelectedSchemaVersionId: ((versionId: string | null) => void) | null = null;

/**
 * @param writer - 设置 selectedSchemaVersionId
 */
export function registerCloudMapSchemaVersionWriter(writer: (versionId: string | null) => void): void {
  writeSelectedSchemaVersionId = writer;
}

/**
 * 是否应以本地已保存的云图轮次为准（刷新后恢复执行进度与重跑截断结果）。
 *
 * @param bucket - 会话本地桶
 */
export function shouldUseLocalCloudMapTurns(bucket: ConversationLocalState | undefined): boolean {
  if (!bucket) {
    return false;
  }
  const hasCloudmap = bucket.schemaHistory.some((record) => record.generationMode === "cloudmap");
  if (!hasCloudmap) {
    return false;
  }
  if (bucket.cloudMapUiState?.localTurnsAuthoritative === false) {
    return false;
  }
  return true;
}

/**
 * 把当前内存中的云图 UI 写入会话桶。
 *
 * @param store - 仓库
 * @param conversationId - 会话 id
 * @param title - 标题
 * @param patch - 额外字段
 */
export function writeCloudMapUiState(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  patch: Partial<Pick<CloudMapConversationUiState, "focusedResultNodeId" | "selectedSchemaVersionId" | "guideStepId" | "localTurnsAuthoritative">> = {},
): void {
  const bucket = ensureConversationState(store, conversationId, title ?? bucketTitle(store, conversationId));
  const prev = bucket.cloudMapUiState;
  bucket.cloudMapUiState = {
    citation: cloudMapCitation.value ? { ...cloudMapCitation.value } : null,
    draft: cloudMapDraft.value,
    activeTurnId: cloudMapActiveTurnId.value,
    focusedResultNodeId: patch.focusedResultNodeId !== undefined
      ? patch.focusedResultNodeId
      : prev?.focusedResultNodeId ?? cloudMapFocusedResultNodeId.value,
    selectedSchemaVersionId: patch.selectedSchemaVersionId !== undefined
      ? patch.selectedSchemaVersionId
      : prev?.selectedSchemaVersionId ?? null,
    guideStepId: patch.guideStepId !== undefined
      ? patch.guideStepId
      : prev?.guideStepId ?? cloudMapGuideStepId.value,
    localTurnsAuthoritative: patch.localTurnsAuthoritative !== undefined
      ? patch.localTurnsAuthoritative
      : prev?.localTurnsAuthoritative ?? false,
    updatedAt: new Date().toISOString(),
  };
  saveSessionSchemaStore(store);
}

/**
 * @param store - 仓库
 * @param conversationId - 会话 id
 * @param title - 标题
 * @param authoritative - 本地轮次是否为准
 */
export function setCloudMapLocalTurnsAuthoritative(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  authoritative: boolean,
): void {
  writeCloudMapUiState(store, conversationId, title, { localTurnsAuthoritative: authoritative });
}

/**
 * 从会话桶恢复云图 UI 到内存。
 *
 * @param bucket - 会话桶
 */
/** 由 App 注入：当前 Harness 会话 id。 */
let resolveConversationId: (() => string | null) | null = null;

/** 由 App 注入：会话标题。 */
let resolveConversationTitle: (() => string | undefined) | null = null;

/** 由 App 注入：写入仓库。 */
let resolveStore: (() => SessionSchemaStore) | null = null;

/**
 * @param ctx - 持久化上下文
 */
export function registerCloudMapUiPersistenceContext(ctx: {
  conversationId: () => string | null;
  title: () => string | undefined;
  store: () => SessionSchemaStore;
}): void {
  resolveConversationId = ctx.conversationId;
  resolveConversationTitle = ctx.title;
  resolveStore = ctx.store;
}

/**
 * 在引用/焦点/版本变化时防抖写入 localStorage。
 *
 * @param patch - 可选增量
 */
export function flushCloudMapUiState(
  patch: Partial<Pick<CloudMapConversationUiState, "focusedResultNodeId" | "selectedSchemaVersionId" | "guideStepId">> = {},
): void {
  const conversationId = resolveConversationId?.();
  const store = resolveStore?.();
  if (!conversationId || !store) {
    return;
  }
  writeCloudMapUiState(store, conversationId, resolveConversationTitle?.(), patch);
}

export function applyCloudMapUiState(bucket: ConversationLocalState | undefined): void {
  const ui = bucket?.cloudMapUiState;
  if (!ui) {
    return;
  }
  cloudMapCitation.value = ui.citation ? { ...ui.citation } : null;
  cloudMapDraft.value = ui.draft;
  cloudMapFocusedResultNodeId.value = ui.focusedResultNodeId;
  if (ui.activeTurnId) {
    restoreCloudMapTurn(ui.activeTurnId);
  }
  if (ui.selectedSchemaVersionId) {
    writeSelectedSchemaVersionId?.(ui.selectedSchemaVersionId);
  }
  if (ui.guideStepId) {
    cloudMapGuideStepId.value = ui.guideStepId;
  }
}

/**
 * @param store - 仓库
 * @param conversationId - id
 */
function bucketTitle(store: SessionSchemaStore, conversationId: string): string {
  return store.conversations[conversationId]?.title ?? "云图分析";
}