import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";

/** 不参与产物提取的消息角色（工具中间结果等）。 */
const NON_ASSISTANT_ROLES = new Set([
  "tool",
  "function",
  "system",
  "user",
]);

/**
 * 取本轮 chat 中新增的 assistant 消息正文（不扫描历史轮次）。
 * 规则：最后一条 user 之后的所有 assistant；若无 user 则仅最后一条 assistant。
 *
 * @param messages - Harness 会话 messages（通常为 chat 响应内嵌列表）
 */
export function listCurrentTurnAssistantContents(
  messages: HarnessConversationMessage[],
): string[] {
  if (!Array.isArray(messages) || messages.length === 0) {
    return [];
  }

  let lastUserIndex = -1;
  for (let index = 0; index < messages.length; index += 1) {
    const role = messages[index]?.role;
    if (role === "user") {
      lastUserIndex = index;
    }
  }

  const contents: string[] = [];
  for (let index = lastUserIndex + 1; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message || message.role !== "assistant") {
      continue;
    }
    if (typeof message.content !== "string") {
      continue;
    }
    if (NON_ASSISTANT_ROLES.has(message.role)) {
      continue;
    }
    contents.push(message.content);
  }

  if (contents.length > 0) {
    return contents;
  }

  const last = messages[messages.length - 1];
  if (last?.role === "assistant" && typeof last.content === "string") {
    return [last.content];
  }

  return [];
}

/**
 * 是否像 Harness 工具 Manifest 回显（非 final Report/UI 产物）。
 *
 * @param parsed - JSON 根对象
 */
export function isLikelyToolManifestPayload(parsed: Record<string, unknown>): boolean {
  if (Array.isArray(parsed.sections) || Array.isArray(parsed.components)) {
    return false;
  }
  if (typeof parsed.tool === "string" && typeof parsed.artifactType === "string") {
    return true;
  }
  if (typeof parsed.tool === "string" && Array.isArray(parsed.companionTools)) {
    return true;
  }
  if (parsed.type === "bar-chart" || parsed.type === "metric-card") {
    return typeof parsed.props === "object" || Array.isArray(parsed.bindable);
  }
  return false;
}