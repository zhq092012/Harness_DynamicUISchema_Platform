/**
 * 云图聊天只拼接用户问题和显式引用，不进入 Schema 或报告 goal。
 */
import type { HarnessSessionKind } from "./cloudmapConversationBinding.js";

/** 用户从本会话已有回答中显式选中的一段。 */
export interface CloudMapSelectedContextInput {
  /** 来源轮次。有消息 id 时必须对上。 */
  sourceTurnId: string;
  /** 展示块 id。可选。 */
  sourceBlockId?: string;
  /** 选中的原文，下一轮原样附带。 */
  content: string;
  /** 原文形态。 */
  contentType: "text" | "markdown" | "json";
}

/**
 * 按会话种类选择服务端配置的 Agent。
 *
 * @param sessionKind - default 或 cloudmap
 * @param defaultAgentId - HARNESS_AGENT_ID
 * @param cloudMapAgentId - CLOUDMAP_HARNESS_AGENT_ID
 */
export function agentIdForSessionKind(
  sessionKind: HarnessSessionKind,
  defaultAgentId: string | undefined,
  cloudMapAgentId: string | undefined,
): { ok: true; agentId: string } | { ok: false; error: string } {
  if (sessionKind === "cloudmap") {
    if (!cloudMapAgentId) {
      return { ok: false, error: "CLOUDMAP_HARNESS_AGENT_ID 未配置" };
    }
    return { ok: true, agentId: cloudMapAgentId };
  }
  if (!defaultAgentId) {
    return { ok: false, error: "HARNESS_AGENT_ID 未配置" };
  }
  return { ok: true, agentId: defaultAgentId };
}

/**
 * 创建会话只接受种类，不接受客户端指定的 agent id。
 *
 * @param body - 请求体
 */
export function readSessionKind(body: Record<string, unknown>): { ok: true; sessionKind: HarnessSessionKind } | { ok: false; error: string } {
  if ("agentId" in body || "agent_id" in body) {
    return { ok: false, error: "不能由客户端指定 agentId" };
  }
  const raw = body.sessionKind;
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, sessionKind: "default" };
  }
  if (raw === "default" || raw === "cloudmap") {
    return { ok: true, sessionKind: raw };
  }
  return { ok: false, error: "sessionKind 只能是 default 或 cloudmap" };
}

/**
 * 云图 goal。没有引用时只有用户问题。
 *
 * @param message - 用户问题
 * @param selected - 已校验的引用
 */
/**
 * @param value - 请求里的 selectedContext
 */
export function readSelectedContext(
  value: unknown,
): { ok: true; value: CloudMapSelectedContextInput | null } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "selectedContext 必须是对象" };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.sourceTurnId !== "string" || !record.sourceTurnId.trim()) {
    return { ok: false, error: "selectedContext.sourceTurnId 不能为空" };
  }
  if (typeof record.content !== "string" || !record.content.trim()) {
    return { ok: false, error: "selectedContext.content 不能为空" };
  }
  if (record.contentType !== "text" && record.contentType !== "markdown" && record.contentType !== "json") {
    return { ok: false, error: "selectedContext.contentType 非法" };
  }
  return {
    ok: true,
    value: {
      sourceTurnId: record.sourceTurnId.trim(),
      sourceBlockId: typeof record.sourceBlockId === "string" ? record.sourceBlockId : undefined,
      content: record.content,
      contentType: record.contentType,
    },
  };
}

export function buildCloudMapGoal(message: string, selected: CloudMapSelectedContextInput | null): string {
  const question = `用户问题：\n${message.trim()}`;
  if (!selected) {
    return question;
  }
  return `${question}\n\n用户选中的上一轮内容：\n${selected.content.trim()}`;
}

/**
 * 引用必须出现在当前会话的助手消息里。
 * 消息自带 id 时，sourceTurnId 必须等于该消息 id。
 *
 * @param messages - 会话 messages
 * @param selected - 客户端提交的引用
 */
export function selectedContextBelongsToConversation(
  messages: readonly Record<string, unknown>[],
  selected: CloudMapSelectedContextInput,
): boolean {
  const needle = selected.content.trim();
  if (!needle || !selected.sourceTurnId.trim()) {
    return false;
  }
  for (const message of messages) {
    if (message.role !== "assistant") {
      continue;
    }
    const text = readAssistantText(message);
    if (!text.includes(needle)) {
      continue;
    }
    if (typeof message.id === "string" && message.id !== selected.sourceTurnId) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * @param message - 单条消息
 */
function readAssistantText(message: Record<string, unknown>): string {
  const content = message.content;
  if (typeof content === "string") {
    return content;
  }
  const full = message.fullContent;
  return typeof full === "string" ? full : "";
}
