import { listCurrentTurnAssistantContents } from "@/agent/harnessMessageTurn";
import { isolateSchemaJson } from "@/agent/schemaText";
import { parseUiSchema } from "@/schema/uiSchema";

/**
 * Harness 会话 message 的常见字段。
 */
export interface HarnessConversationMessage {
  /** 消息 id */
  id?: string;
  /** user | assistant */
  role?: string;
  /** 文本内容；assistant 可能直接是 Schema JSON */
  content?: string;
  /** 其它元数据 */
  meta?: unknown;
  created_at?: string;
}

/**
 * 从单条 message.content 尝试恢复 UI Schema 文本。
 *
 * @param content - 消息正文
 * @returns 通过 Zod 的 Schema JSON；无法恢复时 undefined
 */
export function tryExtractSchemaTextFromContent(content: string): string | undefined {
  const isolated = isolateSchemaJson(content, "消息");
  if (!isolated.ok) {
    return undefined;
  }
  const parsed = parseUiSchema(isolated.jsonText);
  return parsed.success ? isolated.jsonText : undefined;
}

/**
 * 从助手消息列表中按时间倒序找最近一份可校验 Schema。
 *
 * @param messages - Harness messages
 * @returns 最近可用 Schema 文本
 */
export function findLatestSchemaInMessages(messages: HarnessConversationMessage[]): string | undefined {
  const turnContents = listCurrentTurnAssistantContents(messages);
  for (let index = turnContents.length - 1; index >= 0; index -= 1) {
    const text = tryExtractSchemaTextFromContent(turnContents[index] ?? "");
    if (text) {
      return text;
    }
  }
  return undefined;
}