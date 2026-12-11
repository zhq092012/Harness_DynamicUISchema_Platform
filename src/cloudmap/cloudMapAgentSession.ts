/**
 * 云图问答的界面状态。
 * 左侧输入和中间流程图读同一份轮次，刷新页面后需要重新选择引用。
 */
import { ref } from "vue";
import { sendCloudMapChat } from "@/cloudmap/cloudMapAgentClient";
import type { CloudMapSelectedContext } from "@/agent/types";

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
/** 正在发送，避免重复提交。 */
export const cloudMapSending = ref(false);

/**
 * 换会话时清空本地面板。历史回答仍以 Harness 会话为准，局部引用需重选。
 */
export function resetCloudMapAgentSession(): void {
  cloudMapTurns.value = [];
  cloudMapDraft.value = "";
  cloudMapCitation.value = null;
  cloudMapActiveTurnId.value = null;
  cloudMapSending.value = false;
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
}

/**
 * 发送当前草稿。失败时不自动重发，草稿和引用留在输入区。
 *
 * @param conversationId - 云图会话
 */
export async function submitCloudMapDraft(conversationId: string): Promise<void> {
  const message = cloudMapDraft.value.trim();
  if (!message || cloudMapSending.value) {
    return;
  }
  const selectedContext = cloudMapCitation.value;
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
    cloudMapTurns.value = cloudMapTurns.value.map((turn) => turn.turnId === turnId
      ? {
          ...turn,
          assistantMessage: result.assistantMessage,
          rawResponse: result.rawResponse,
          selectedContext: result.selectedContext ?? selectedContext,
          status: result.success ? "success" : "error",
          error: result.error ?? null,
        }
      : turn);
    if (result.success) {
      cloudMapDraft.value = "";
      cloudMapCitation.value = null;
    }
  } catch (error) {
    cloudMapTurns.value = cloudMapTurns.value.map((turn) => turn.turnId === turnId
      ? { ...turn, status: "error", error: error instanceof Error ? error.message : "云图聊天失败" }
      : turn);
  } finally {
    cloudMapSending.value = false;
  }
}
