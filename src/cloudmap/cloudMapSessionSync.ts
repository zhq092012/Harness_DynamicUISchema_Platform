/**
 * 云图问答写入本地 Schema 版本与问答记录；点选会话时以 Harness messages 为准全量同步。
 */
import { extractRuntimeTurnsFromMessages } from "@/agent/harnessConversationRuntimeLog";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import type { GenerationMode } from "@/agent/generationMode";
import {
  appendAgentTurnLog,
  appendSchemaVersion,
  ensureConversationState,
  saveSessionSchemaStore,
  type SessionSchemaStore,
} from "@/agent/sessionSchemaStore";
import type { CloudMapAgentTurn } from "@/cloudmap/cloudMapAgentSession";
import { cloudMapTurns } from "@/cloudmap/cloudMapAgentSession";
import type { CloudMapSelectedContext } from "@/agent/types";
import {
  buildCloudMapChatGraph,
  inferCloudMapChatStageId,
  type CloudMapChatTurn,
} from "@/cloudmap/cloudMapChatGraph";
import { readCloudMapHarnessAssistantAnswer } from "@/cloudmap/cloudMapHarnessAnswerExtract";
import { sanitizeTruncatedCloudMapItemAnswer } from "@/cloudmap/cloudMapTurnAdapter";
import {
  buildSyncedSelectedContext,
  cloudMapStepLabel,
  parseCloudMapUserQuestion,
  inferCloudMapEventBlockId,
} from "@/cloudmap/cloudMapHarnessMessages";
import { setCloudMapLocalTurnsAuthoritative } from "@/cloudmap/cloudMapUiPersistence";
import type { ConversationLocalState } from "@/agent/sessionSchemaStore";

/** 从 Harness 拉取的一对云图问答。 */
interface CloudMapHarnessQaPair {
  /** 用户问题（不含 goal 包装）。 */
  question: string;
  /** 助手正文。 */
  answer: string;
  /** Harness 助手消息 id。 */
  assistantId: string;
  /** 记录时间。 */
  createdAt: string;
  /** 从 goal 解析的引用；无则为 null。 */
  selectedContext: CloudMapSelectedContext | null;
}

/**
 * 判断是否会话应走云图问答同步。
 *
 * @param messages - GET conversation 的 messages
 * @param title - 会话标题
 * @param lastGenerationMode - 本地记下的模式
 */
export function conversationLooksLikeCloudMap(
  messages: readonly HarnessConversationMessage[],
  title?: string,
  lastGenerationMode?: GenerationMode,
  hasCloudMapSchemaHistory?: boolean,
): boolean {
  if (lastGenerationMode === "cloudmap") {
    return true;
  }
  if (hasCloudMapSchemaHistory) {
    return true;
  }
  if (title && title.includes("云图")) {
    return true;
  }
  if (title && /有哪些.*(?:基础设施|轨迹|事件)/.test(title)) {
    return true;
  }
  return messages.some(
    (message) => typeof message.content === "string"
      && message.content.replace(/\r\n/g, "\n").startsWith("用户问题：\n"),
  );
}

/**
 * 把一轮云图问答写入版本列表与问答记录；同一 turnId 只写一次。
 *
 * @param store - 本地会话仓库
 * @param conversationId - Harness 会话 id
 * @param title - 会话标题
 * @param turn - 界面轮次
 */
/**
 * 用内存中轮次重写本会话的云图 schema 版本与问答记录（重跑某步后调用）。
 *
 * @param store - 本地仓库
 * @param conversationId - 会话 id
 * @param title - 标题
 * @param turns - 当前保留的云图轮次（不含 loading）
 */
export function rebuildCloudMapSessionStoreFromTurns(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  turns: readonly CloudMapAgentTurn[],
): void {
  const bucket = ensureConversationState(store, conversationId, title ?? "云图分析");
  bucket.schemaHistory = bucket.schemaHistory.filter((record) => record.generationMode !== "cloudmap");
  bucket.turnLog = [];
  bucket.lastGenerationMode = "cloudmap";
  for (const turn of turns) {
    if (turn.status === "loading") {
      continue;
    }
    const answer = turn.assistantMessage || turn.error || "云图回答为空";
    const stepLabel = cloudMapStepLabel(turn.userMessage);
    appendSchemaVersion(store, {
      conversationId,
      title: title ?? bucket.title,
      userMessage: turn.userMessage,
      generationMode: "cloudmap",
      uiSchemaText: answer,
      componentTypes: [stepLabel],
      artifactKind: "assistant-message",
      metadata: {
        cloudMapTurnId: turn.turnId,
        cloudMapTurnStatus: turn.status === "error" ? "error" : "success",
        cloudMapTurnError: turn.error,
        ...(turn.selectedContext
          ? {
              cloudMapSelectedContext: {
                sourceTurnId: turn.selectedContext.sourceTurnId,
                sourceBlockId: turn.selectedContext.sourceBlockId,
                content: turn.selectedContext.content,
                contentType: turn.selectedContext.contentType,
              },
            }
          : {}),
      },
    });
    appendAgentTurnLog(store, conversationId, turn.userMessage, answer, title ?? bucket.title);
  }
  setCloudMapLocalTurnsAuthoritative(store, conversationId, title, true);
}

export function persistCloudMapTurn(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  turn: CloudMapAgentTurn,
): void {
  if (turn.status === "loading") {
    return;
  }
  const bucket = ensureConversationState(store, conversationId, title ?? "云图分析");
  const answer = turn.assistantMessage || turn.error || "云图回答为空";
  const exists = bucket.schemaHistory.some(
    (record) => record.generationMode === "cloudmap"
      && record.metadata?.cloudMapTurnId === turn.turnId,
  );
  if (exists) {
    return;
  }
  appendSchemaVersion(store, {
    conversationId,
    title: title ?? bucket.title,
    userMessage: turn.userMessage,
    generationMode: "cloudmap" satisfies GenerationMode,
    uiSchemaText: answer,
    componentTypes: ["云图"],
    artifactKind: "assistant-message",
    metadata: {
      cloudMapTurnId: turn.turnId,
      ...(turn.selectedContext
        ? {
            cloudMapSelectedContext: {
              sourceTurnId: turn.selectedContext.sourceTurnId,
              sourceBlockId: turn.selectedContext.sourceBlockId,
              content: turn.selectedContext.content,
              contentType: turn.selectedContext.contentType,
            },
          }
        : {}),
    },
  });
  appendAgentTurnLog(store, conversationId, turn.userMessage, answer, title ?? bucket.title);
}

/**
 * 从本地 schemaHistory 恢复云图轮次到内存（刷新或切会话后左侧与 v1/v2 可点）。
 *
 * @param store - 本地仓库
 * @param conversationId - 会话 id
 */
export function hydrateCloudMapTurnsFromStore(store: SessionSchemaStore, conversationId: string): void {
  const bucket = store.conversations[conversationId];
  if (!bucket) {
    cloudMapTurns.value = [];
    return;
  }
  const records = bucket.schemaHistory.filter(
    (record) => record.generationMode === "cloudmap" && record.artifactKind === "assistant-message",
  );
  cloudMapTurns.value = records.map((record) => ({
    turnId: record.metadata?.cloudMapTurnId ?? record.versionId,
    userMessage: record.userMessage,
    selectedContext: record.metadata?.cloudMapSelectedContext
      ? { ...record.metadata.cloudMapSelectedContext }
      : null,
    assistantMessage: sanitizeTruncatedCloudMapItemAnswer(record.uiSchemaText).text,
    rawResponse: null,
    status: record.metadata?.cloudMapTurnStatus === "error" ? "error" as const : "success" as const,
    error: record.metadata?.cloudMapTurnError ?? null,
    createdAt: record.createdAt,
  }));
}

/**
 * 以 Harness messages 为源，重建本会话的云图 v1/v2 与问答记录（点会话列表时调用）。
 *
 * @param store - 本地仓库
 * @param conversationId - 会话 id
 * @param title - 标题
 * @param messages - 最新 GET conversation 结果
 * @returns 同步的问答轮数
 */
/**
 * 统计 Harness messages 里可识别的云图问答对数（与同步逻辑一致）。
 *
 * @param messages - GET conversation 的 messages
 */
export function countCloudMapHarnessQaPairs(messages: readonly HarnessConversationMessage[]): number {
  return collectCloudMapQaPairs(messages).length;
}

/**
 * 本地轮次落后于 Harness 或六步未全部成功时，应从 Harness 覆盖同步。
 *
 * @param bucket - 本地会话桶
 * @param messages - 最新 Harness messages
 */
export function shouldResyncCloudMapFromHarness(
  bucket: ConversationLocalState | undefined,
  messages: readonly HarnessConversationMessage[],
): boolean {
  if (bucket?.cloudMapUiState?.localTurnsAuthoritative === false) {
    return true;
  }
  const pairs = collectCloudMapQaPairs(messages);
  if (pairs.length === 0) {
    return false;
  }
  const localRecords = bucket?.schemaHistory.filter((record) => record.generationMode === "cloudmap") ?? [];
  if (localRecords.length === 0) {
    return true;
  }
  if (pairs.length > localRecords.length) {
    return true;
  }
  for (const pair of pairs) {
    const local = localRecords.find((record) => record.userMessage === pair.question);
    if (local && local.uiSchemaText.trim() !== pair.answer.trim()) {
      return true;
    }
  }
  const localTurns: CloudMapChatTurn[] = localRecords.map((record) => ({
    turnId: record.metadata?.cloudMapTurnId ?? record.versionId,
    userMessage: record.userMessage,
    assistantMessage: record.uiSchemaText,
    status: record.metadata?.cloudMapTurnStatus === "error" ? "error" : "success",
  }));
  const localGraph = buildCloudMapChatGraph(localTurns);
  for (const pair of pairs) {
    const stage = inferCloudMapChatStageId(pair.question);
    if (!stage) {
      continue;
    }
    const node = localGraph.find((item) => item.id === stage);
    if (!node || node.status !== "SUCCEEDED") {
      return true;
    }
  }
  return false;
}

export function syncCloudMapQaFromHarnessMessages(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  messages: readonly HarnessConversationMessage[],
): number {
  const pairs = collectCloudMapQaPairs(messages);
  if (pairs.length === 0) {
    return 0;
  }
  const bucket = ensureConversationState(store, conversationId, title ?? "云图分析");
  bucket.schemaHistory = bucket.schemaHistory.filter((record) => record.generationMode !== "cloudmap");
  bucket.turnLog = [];
  bucket.lastGenerationMode = "cloudmap";
  for (const pair of pairs) {
    const turnId = `harness_${pair.assistantId}`;
    const stepLabel = cloudMapStepLabel(pair.question);
    const answerText = pair.answer;
    appendSchemaVersion(store, {
      conversationId,
      title: title ?? bucket.title,
      userMessage: pair.question,
      generationMode: "cloudmap",
      uiSchemaText: answerText,
      componentTypes: [stepLabel],
      artifactKind: "assistant-message",
      metadata: {
        cloudMapTurnId: turnId,
        cloudMapTurnStatus: "success",
        harnessAssistantMessageId: pair.assistantId,
        ...(pair.selectedContext
          ? {
              cloudMapSelectedContext: {
                sourceTurnId: pair.selectedContext.sourceTurnId,
                sourceBlockId: pair.selectedContext.sourceBlockId,
                content: pair.selectedContext.content,
                contentType: pair.selectedContext.contentType,
              },
            }
          : {}),
      },
    });
    appendAgentTurnLog(store, conversationId, pair.question, answerText, title ?? bucket.title);
  }
  hydrateCloudMapTurnsFromStore(store, conversationId);
  setCloudMapLocalTurnsAuthoritative(store, conversationId, title, true);
  saveSessionSchemaStore(store);
  return pairs.length;
}

/**
 * @deprecated 使用 syncCloudMapQaFromHarnessMessages
 */
export function backfillCloudMapTurnsFromHarnessMessages(
  store: SessionSchemaStore,
  conversationId: string,
  title: string | undefined,
  messages: readonly HarnessConversationMessage[],
): void {
  void syncCloudMapQaFromHarnessMessages(store, conversationId, title, messages);
}

/**
 * @param messages - Harness messages
 */
function collectCloudMapQaPairs(messages: readonly HarnessConversationMessage[]): CloudMapHarnessQaPair[] {
  const fromWalk = collectCloudMapQaPairsFromMessageWalk(messages);
  if (fromWalk.length > 0) {
    return fromWalk;
  }
  return collectCloudMapQaPairsFromRuntimeTurns(messages);
}

/**
 * 按 user → 下一条 assistant 配对（中间可有非 assistant 消息）。
 *
 * @param messages - Harness messages
 */
function collectCloudMapQaPairsFromMessageWalk(
  messages: readonly HarnessConversationMessage[],
): CloudMapHarnessQaPair[] {
  const pairs: CloudMapHarnessQaPair[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message || message.role !== "user" || typeof message.content !== "string") {
      continue;
    }
    const parsed = parseCloudMapUserQuestion(message.content);
    if (!parsed) {
      continue;
    }
    let assistant: HarnessConversationMessage | undefined;
    for (let probe = index + 1; probe < messages.length; probe += 1) {
      const candidate = messages[probe];
      if (!candidate) {
        continue;
      }
      if (candidate.role === "user") {
        break;
      }
      if (candidate.role === "assistant") {
        assistant = candidate;
        break;
      }
    }
    if (!assistant) {
      continue;
    }
    const answer = readCloudMapHarnessAssistantAnswer(assistant);
    if (!answer) {
      continue;
    }
    const assistantId = typeof assistant.id === "string" ? assistant.id : `idx_${index + 1}`;
    const selectedContext = resolveCitationContext(parsed.citation, pairs, answer);
    pairs.push({
      question: parsed.question,
      answer,
      assistantId,
      createdAt: typeof assistant.created_at === "string" ? assistant.created_at : new Date().toISOString(),
      selectedContext,
    });
  }
  return pairs;
}

/**
 * 与运行日志相同的 assistant 轮次配对，兜底 content 在 trace 而 message.content 为空。
 *
 * @param messages - Harness messages
 */
function collectCloudMapQaPairsFromRuntimeTurns(
  messages: readonly HarnessConversationMessage[],
): CloudMapHarnessQaPair[] {
  const pairs: CloudMapHarnessQaPair[] = [];
  for (const turn of extractRuntimeTurnsFromMessages([...messages])) {
    const userContent = turn.fullUserGoal?.trim() ?? "";
    if (!userContent) {
      continue;
    }
    const parsed = parseCloudMapUserQuestion(userContent);
    if (!parsed) {
      continue;
    }
    const assistantMessage: HarnessConversationMessage = {
      role: "assistant",
      content: turn.fullContent,
      id: turn.messageId,
      created_at: turn.created_at,
      meta: turn.meta,
    };
    const answer = readCloudMapHarnessAssistantAnswer(assistantMessage);
    if (!answer) {
      continue;
    }
    const assistantId = turn.messageId ?? `runtime_${pairs.length + 1}`;
    const selectedContext = resolveCitationContext(parsed.citation, pairs, answer);
    pairs.push({
      question: parsed.question,
      answer,
      assistantId,
      createdAt: turn.created_at ?? new Date().toISOString(),
      selectedContext,
    });
  }
  return pairs;
}

/**
 * 根据引用正文匹配上一轮助手消息，还原连线所需的 selectedContext。
 *
 * @param citation - goal 中的引用段
 * @param priorPairs - 已收集的更早轮次
 */
function resolveCitationContext(
  citation: string | null,
  priorPairs: readonly CloudMapHarnessQaPair[],
  currentAnswer: string,
): CloudMapSelectedContext | null {
  if (!citation) {
    return null;
  }
  const priorId = findPriorAssistantIdForCitation(citation, priorPairs, currentAnswer);
  if (!priorId) {
    return null;
  }
  const priorPair = priorPairs.find((pair) => pair.assistantId === priorId);
  return buildSyncedSelectedContext(
    citation,
    priorId,
    priorPair?.answer,
    priorPair?.question,
  );
}

/**
 * @param citation - 引用段
 * @param priorPairs - 更早问答
 * @param currentAnswer - 当前助手正文（用于排除误匹配）
 */
function findPriorAssistantIdForCitation(
  citation: string,
  priorPairs: readonly CloudMapHarnessQaPair[],
  currentAnswer: string,
): string | null {
  const eventBlockId = inferCloudMapEventBlockId(citation);
  if (eventBlockId) {
    const listMarker = eventBlockId.replace("event_", "") + ". **事件标题**";
    for (let index = priorPairs.length - 1; index >= 0; index -= 1) {
      const prior = priorPairs[index];
      if (prior.answer.includes(listMarker)) {
        return prior.assistantId;
      }
    }
  }
  const needle = citation.slice(0, 100).trim();
  if (needle.length >= 16) {
    for (let index = priorPairs.length - 1; index >= 0; index -= 1) {
      const prior = priorPairs[index];
      if (prior.answer === currentAnswer) {
        continue;
      }
      if (prior.answer.includes(needle)) {
        return prior.assistantId;
      }
    }
  }
  return priorPairs.length > 0 ? priorPairs[priorPairs.length - 1]?.assistantId ?? null : null;
}