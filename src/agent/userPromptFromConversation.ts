import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import type { ConversationLocalState } from "@/agent/sessionSchemaStore";
import {
  type GenerationMode,
  HARNESS_GENERATION_MODE_TAG_PREFIX,
  inferGenerationModeFromMessage,
  parseGenerationMode,
} from "@/agent/generationMode";

const GENERATION_MODE_TAG_PATTERN = /<<<HARNESS_GENERATION_MODE:(dashboard|static-html|data-dashboard|situation-dashboard|report|assistant-chat|cloudmap)>>>/;

/** 服务端编入 goal 的块标记（与 composeAgentGoal 一致，用于从上游 user 消息中截断） */
const GOAL_BLOCK_MARKERS = [
  `${HARNESS_GENERATION_MODE_TAG_PREFIX}`,
  "<<<HARNESS_ARTIFACT_MODE:",
  "<<<CURRENT_UI_SCHEMA_DATA>>>",
  "<<<REPORT_SESSION_CONTEXT_UI_SCHEMA>>>",
  "<<<AGENT_MCP_DATA_SOURCE_CATALOG>>>",
  "本次为数据中台大屏（data-dashboard）",
  "本次为态势监控大屏（situation-dashboard）",
  "本次为业务报告生成",
  "DataSource 契约（",
] as const;

/**
 * 去掉 Harness goal 在用户消息后附加的平台约束，保留用户自然语言需求。
 *
 * @param raw - 上游 user message 或完整 goal 文本
 * @returns 截断并 trim 后的用户原文
 */
export function stripHarnessAppendedGoal(raw: string): string {
  const text = raw.trim();
  if (!text) {
    return "";
  }
  let cutIndex = text.length;
  for (const marker of GOAL_BLOCK_MARKERS) {
    const index = text.indexOf(marker);
    if (index >= 0 && index < cutIndex) {
      cutIndex = index;
    }
  }
  const head = text.slice(0, cutIndex).trimEnd();
  return head.replace(/\n{3,}$/u, "").trim();
}

/**
 * 从 Harness messages 中取最近一条 user 消息正文。
 *
 * @param messages - 会话消息列表
 */
export function findLatestUserMessageContent(
  messages: HarnessConversationMessage[],
): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index];
    if (msg?.role !== "user") {
      continue;
    }
    const content = typeof msg.content === "string" ? msg.content.trim() : "";
    if (content) {
      return content;
    }
  }
  return undefined;
}

/**
 * 切换会话时恢复左侧自然语言提问框：优先本地成功生成时保存的 userMessage，其次上游 user 消息（去 goal 后缀）。
 *
 * @param options.bucket - 本地会话桶，可为空
 * @param options.messages - Harness 会话消息
 * @param options.conversationTitle - 列表/详情标题，作最后回退
 */
export function resolveUserPromptForConversation(options: {
  bucket?: ConversationLocalState | null;
  messages: HarnessConversationMessage[];
  conversationTitle?: string;
}): string {
  const { bucket, messages, conversationTitle } = options;

  if (bucket && bucket.schemaHistory.length > 0) {
    const latest = bucket.schemaHistory[bucket.schemaHistory.length - 1];
    const fromLocal = latest?.userMessage?.trim();
    if (fromLocal) {
      return fromLocal;
    }
  }

  const fromHarness = findLatestUserMessageContent(messages);
  if (fromHarness) {
    const stripped = stripHarnessAppendedGoal(fromHarness);
    if (stripped) {
      return stripped;
    }
  }

  const title = conversationTitle?.trim();
  if (title && title !== "新会话" && !title.startsWith("conv_")) {
    return stripHarnessAppendedGoal(title);
  }

  return "";
}

/**
 * 从 goal / user 消息文本中解析显式 GenerationMode 标记。
 *
 * @param text - 含可选 HARNESS_GENERATION_MODE 标签的文本
 */
export function parseGenerationModeFromHarnessText(text: string): GenerationMode | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  const tagged = trimmed.match(GENERATION_MODE_TAG_PATTERN);
  if (tagged?.[1]) {
    return parseGenerationMode(tagged[1]);
  }
  if (trimmed.includes("<<<HARNESS_ARTIFACT_MODE:business-report>>>")) {
    return "report";
  }
  return undefined;
}

/**
 * 切换会话时恢复「生成模式」下拉框：优先本地记录，其次 Harness 消息中的模式标记。
 *
 * @param options.bucket - 本地会话桶
 * @param options.messages - Harness 消息
 * @param options.restoredPrompt - 已复原的用户提问（用于无显式标记时的推断，仅作补充）
 */
export function resolveGenerationModeForConversation(options: {
  bucket?: ConversationLocalState | null;
  messages: HarnessConversationMessage[];
  restoredPrompt?: string;
}): GenerationMode | undefined {
  const { bucket, messages, restoredPrompt } = options;

  if (bucket?.lastGenerationMode) {
    return bucket.lastGenerationMode;
  }

  if (bucket?.schemaHistory.some((record) => record.generationMode === "cloudmap")) {
    return "cloudmap";
  }

  const latestVersion = bucket?.schemaHistory[bucket.schemaHistory.length - 1];
  if (latestVersion?.generationMode) {
    return latestVersion.generationMode;
  }

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const msg = messages[index];
    if (msg?.role !== "user") {
      continue;
    }
    const content = typeof msg.content === "string" ? msg.content : "";
    const fromMessage = parseGenerationModeFromHarnessText(content);
    if (fromMessage) {
      return fromMessage;
    }
  }

  if (restoredPrompt?.trim()) {
    return inferGenerationModeFromMessage(restoredPrompt);
  }

  return undefined;
}
