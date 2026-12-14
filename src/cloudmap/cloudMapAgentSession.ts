/**
 * 云图问答的界面状态。
 * 左侧只展示下一轮引用与输入；历史问答在右栏。中间结果图读同一份轮次。
 */
import { ref } from "vue";
import { sendCloudMapChat } from "@/cloudmap/cloudMapAgentClient";
import type { CloudMapSelectedContext } from "@/agent/types";
import {
  canExecuteCloudMapStage,
  dropCloudMapTurnsFromStage,
  inferCloudMapChatStageId,
  isCloudMapStageSucceeded,
  type CloudMapChatStageId,
} from "@/cloudmap/cloudMapChatGraph";
import { isCloudMapEntrySelectionActive } from "@/cloudmap/cloudMapKnowledgeEntry";
import { sanitizeTruncatedCloudMapItemAnswer } from "@/cloudmap/cloudMapTurnAdapter";

/** 一轮云图问答。 */
export interface CloudMapAgentTurn {
  /** 本轮 id。 */
  turnId: string;
  /** 用户问题。 */
  userMessage: string;
  /** 发送时的引用快照。 */
  selectedContext: CloudMapSelectedContext | null;
  /** 助手正文。 */
  assistantMessage: string;
  /** 上游原文。 */
  rawResponse: unknown;
  /** 本轮状态。 */
  status: "loading" | "success" | "error";
  /** 失败说明。 */
  error: string | null;
  /** 创建时间。 */
  createdAt: string;
}

/** 当前云图会话的轮次。 */
export const cloudMapTurns = ref<CloudMapAgentTurn[]>([]);
/** 输入框草稿。失败后保留。 */
export const cloudMapDraft = ref("");
/** 下一轮要附带的引用。 */
export const cloudMapCitation = ref<CloudMapSelectedContext | null>(null);
/** 左侧点中要还原的轮次。 */
export const cloudMapActiveTurnId = ref<string | null>(null);
/** 结果图当前焦点节点。 */
export const cloudMapFocusedResultNodeId = ref<string | null>(null);
/** 顶部六步引导当前焦点（点步骤、选版本、发送时同步）。 */
export const cloudMapGuideStepId = ref<CloudMapChatStageId>("events");
/** 正在发送，避免重复提交。 */
export const cloudMapSending = ref(false);
/** 因步骤未解锁而无法发送时的说明。 */
export const cloudMapSendBlockedReason = ref<string | null>(null);

/** 每轮结束后按全量轮次重写 Schema 版本。由 App 注册。 */
let rebuildTurnsHandler: ((turns: readonly CloudMapAgentTurn[], conversationId: string) => void) | null = null;

/**
 * 注册云图轮次持久化；切换会话或刷新后仍能看见 v1/v2。
 *
 * @param handler - 用当前 cloudMapTurns 重写 sessionStore 并刷新右栏
 */
export function registerCloudMapTurnPersist(
  handler: (turns: readonly CloudMapAgentTurn[], conversationId: string) => void,
): void {
  rebuildTurnsHandler = handler;
}

/**
 * @param conversationId - 会话 id
 */
function notifyTurnsRebuild(conversationId: string): void {
  const snapshot = cloudMapTurns.value.filter((turn) => turn.status !== "loading");
  rebuildTurnsHandler?.(snapshot, conversationId);
}

/**
 * 引用指向的轮次被截断后清空引用与激活轮次。
 */
function clearCitationIfTurnMissing(): void {
  const citation = cloudMapCitation.value;
  if (citation && !cloudMapTurns.value.some((turn) => turn.turnId === citation.sourceTurnId)) {
    cloudMapCitation.value = null;
  }
  if (cloudMapActiveTurnId.value && !cloudMapTurns.value.some((turn) => turn.turnId === cloudMapActiveTurnId.value)) {
    cloudMapActiveTurnId.value = null;
  }
  cloudMapFocusedResultNodeId.value = null;
}

/** 重跑后提示用户后续步骤已作废。 */
export const cloudMapInvalidateNotice = ref<string | null>(null);

/**
 * 换会话时清空本地面板。历史回答仍以 Harness 会话为准，局部引用需重选。
 */
export function resetCloudMapAgentSession(): void {
  cloudMapTurns.value = [];
  cloudMapDraft.value = "";
  cloudMapCitation.value = null;
  cloudMapActiveTurnId.value = null;
  cloudMapFocusedResultNodeId.value = null;
  cloudMapSending.value = false;
  cloudMapSendBlockedReason.value = null;
  cloudMapInvalidateNotice.value = null;
  cloudMapGuideStepId.value = "events";
}

/**
 * 按用户问题把引导条对齐到对应六步。
 *
 * @param userMessage - 轮次问题
 */
export function syncCloudMapGuideStepFromUserMessage(userMessage: string): void {
  const stage = inferCloudMapChatStageId(userMessage);
  if (stage) {
    cloudMapGuideStepId.value = stage;
  }
}

/**
 * 把某一轮的问题和当时的引用放回输入区。
 *
 * @param turnId - 要点开的轮次
 */
export function restoreCloudMapTurn(turnId: string): void {
  const turn = cloudMapTurns.value.find((item) => item.turnId === turnId);
  if (!turn || turn.status === "loading") {
    return;
  }
  cloudMapActiveTurnId.value = turnId;
  cloudMapDraft.value = turn.userMessage;
  cloudMapCitation.value = turn.selectedContext;
  syncCloudMapGuideStepFromUserMessage(turn.userMessage);
}

/**
 * 发送当前草稿。失败时不自动重发，草稿和引用留在输入区。
 *
 * @param conversationId - 云图会话
 */
export async function submitCloudMapDraft(conversationId: string, selectedNodePruned = false): Promise<void> {
  const message = cloudMapDraft.value.trim();
  if (!message || cloudMapSending.value || selectedNodePruned) {
    return;
  }
  const stageId = inferCloudMapChatStageId(message);
  if (stageId) {
    const gate = canExecuteCloudMapStage(stageId, cloudMapTurns.value, {
      entrySelectionActive: isCloudMapEntrySelectionActive(cloudMapCitation.value, cloudMapTurns.value),
    });
    if (!gate.ok) {
      cloudMapSendBlockedReason.value = gate.reason ?? "请先完成上一步";
      return;
    }
  }
  cloudMapSendBlockedReason.value = null;
  cloudMapInvalidateNotice.value = null;
  const selectedContext = cloudMapCitation.value;
  if (stageId) {
    const redoSucceeded = isCloudMapStageSucceeded(stageId, cloudMapTurns.value);
    const trimmed = dropCloudMapTurnsFromStage(cloudMapTurns.value, stageId);
    const invalidated = trimmed.length < cloudMapTurns.value.length;
    cloudMapTurns.value = trimmed;
    if (invalidated) {
      clearCitationIfTurnMissing();
      notifyTurnsRebuild(conversationId);
      if (redoSucceeded) {
        cloudMapInvalidateNotice.value = "从此步重新分析，之后各步结果已作废，请按顺序重做。";
      }
    }
  }
  if (stageId) {
    cloudMapGuideStepId.value = stageId;
  }
  const turnId = `local_${Date.now()}`;
  cloudMapSending.value = true;
  cloudMapTurns.value = [
    ...cloudMapTurns.value,
    {
      turnId,
      userMessage: message,
      selectedContext,
      assistantMessage: "",
      rawResponse: null,
      status: "loading",
      error: null,
      createdAt: new Date().toISOString(),
    },
  ];
  try {
    const result = await sendCloudMapChat({
      conversationId,
      message,
      selectedContext: selectedContext ?? undefined,
      generationMode: "cloudmap",
    });
    const assistantMessage = result.success
      ? sanitizeTruncatedCloudMapItemAnswer(result.assistantMessage).text
      : result.assistantMessage;
    cloudMapTurns.value = cloudMapTurns.value.map((turn) => turn.turnId === turnId
      ? {
          ...turn,
          assistantMessage,
          rawResponse: result.rawResponse,
          selectedContext: result.selectedContext ?? selectedContext,
          status: result.success ? "success" : "error",
          error: result.error ?? null,
        }
      : turn);
    notifyTurnsRebuild(conversationId);
    if (result.success) {
      cloudMapDraft.value = "";
      cloudMapCitation.value = null;
    }
  } catch (error) {
    cloudMapTurns.value = cloudMapTurns.value.map((turn) => turn.turnId === turnId
      ? { ...turn, status: "error", error: error instanceof Error ? error.message : "云图聊天失败" }
      : turn);
    notifyTurnsRebuild(conversationId);
  } finally {
    cloudMapSending.value = false;
  }
}
