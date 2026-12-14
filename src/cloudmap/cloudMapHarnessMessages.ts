/**
 * 从 Harness 会话消息解析云图 goal、助手正文与步骤标签。
 */
import type { CloudMapSelectedContext } from "@/agent/types";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import { inferCloudMapChatStageId } from "@/cloudmap/cloudMapChatGraph";

/** 解析后的云图用户 goal。 */
export interface CloudMapParsedUserGoal {
  /** 用户问题一行摘要。 */
  question: string;
  /** 引用段正文；无引用时为 null。 */
  citation: string | null;
}

/**
 * @param question - 用户问题
 */
export function cloudMapStepLabel(question: string): string {
  const text = question.trim();
  if (/有哪些事件/.test(text)) {
    return "事件";
  }
  if (/分析.*异常/.test(text)) {
    return "异常分析";
  }
  if (/分析意图/.test(text)) {
    return "意图";
  }
  if (/生成蓝方/.test(text)) {
    return "蓝方";
  }
  if (/生成红方/.test(text)) {
    return "红方";
  }
  if (/生成评估/.test(text)) {
    return "评估";
  }
  return text.length > 12 ? `${text.slice(0, 12)}…` : text || "云图";
}

/**
 * @param userContent - Harness 用户消息 content
 */
export function parseCloudMapUserGoal(userContent: string): CloudMapParsedUserGoal | null {
  const normalized = userContent.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("用户问题：\n")) {
    return null;
  }
  const questionMatch = normalized.match(/^用户问题：\n([\s\S]+?)(?:\n\n用户选中的上一轮内容：|$)/);
  const question = questionMatch?.[1]?.trim();
  if (!question) {
    return null;
  }
  const citeMatch = normalized.match(/\n\n用户选中的上一轮内容：\n([\s\S]+)$/);
  const citation = citeMatch?.[1]?.trim() ?? null;
  return { question, citation: citation || null };
}

/**
 * 解析用户消息中的云图问题：标准 goal、宽松「用户问题」行、或整段匹配六步问法。
 *
 * @param userContent - Harness user message.content
 */
export function parseCloudMapUserQuestion(userContent: string): CloudMapParsedUserGoal | null {
  const wrapped = parseCloudMapUserGoal(userContent);
  if (wrapped) {
    return wrapped;
  }
  const normalized = userContent.replace(/\r\n/g, "\n").trim();
  const looseLine = normalized.match(/用户问题[：:]\s*\n?([^\n]+)/);
  const looseQuestion = looseLine?.[1]?.trim();
  if (looseQuestion) {
    const citeMatch = normalized.match(/\n\n用户选中的上一轮内容：\n([\s\S]+)$/);
    return {
      question: looseQuestion,
      citation: citeMatch?.[1]?.trim() || null,
    };
  }
  if (inferCloudMapChatStageId(normalized)) {
    return { question: normalized, citation: null };
  }
  const withoutCite = normalized.split(/\n\n用户选中的上一轮内容：/)[0]?.trim() ?? normalized;
  const bareQuestion = withoutCite.replace(/^用户问题[：:]\s*\n?/, "").trim();
  if (/^有哪些(全部|所有)/.test(bareQuestion)) {
    const citeMatch = normalized.match(/\n\n用户选中的上一轮内容：\n([\s\S]+)$/);
    return {
      question: bareQuestion,
      citation: citeMatch?.[1]?.trim() || null,
    };
  }
  return null;
}

/**
 * 读取助手可见正文。优先 content，其次 fullContent。
 *
 * @param message - Harness 消息
 */
export function readHarnessAssistantAnswer(message: HarnessConversationMessage): string | null {
  if (typeof message.content === "string" && message.content.trim()) {
    return message.content.trim();
  }
  const full = message as HarnessConversationMessage & { fullContent?: string };
  if (typeof full.fullContent === "string" && full.fullContent.trim()) {
    return full.fullContent.trim();
  }
  return null;
}

/**
 * 从事件列表引用原文推断 event_n 块 id。
 *
 * @param citation - 引用段
 */
export function inferCloudMapEventBlockId(citation: string): string | undefined {
  const match = citation.match(/^(\d+)\.\s+\*\*事件标题\*\*/);
  if (!match) {
    return undefined;
  }
  return `event_${match[1]}`;
}

/**
 * 为同步轮次构造引用对象。
 *
 * @param citation - 引用正文
 * @param priorAssistantId - 上一轮助手消息 id
 */
export function buildSyncedSelectedContext(
  citation: string,
  priorAssistantId: string,
): CloudMapSelectedContext {
  return {
    sourceTurnId: `harness_${priorAssistantId}`,
    sourceBlockId: inferCloudMapEventBlockId(citation),
    content: citation,
    contentType: "markdown",
  };
}