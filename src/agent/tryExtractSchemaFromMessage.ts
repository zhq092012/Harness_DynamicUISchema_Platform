import { listCurrentTurnAssistantContents } from "@/agent/harnessMessageTurn";
import { isolateSchemaJson } from "@/agent/schemaText";
import { parseUiSchema, type ParseUiSchemaResult } from "@/schema/uiSchema";

/**
 * 从助手消息中隔离出的 Schema JSON 及校验结果（不要求校验通过）。
 */
export interface SchemaMessageCandidate {
  /** 隔离出的 JSON 文本 */
  schemaText: string;
  /** 完整校验结果 */
  parseResult: ParseUiSchemaResult;
}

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
  const candidate = tryExtractSchemaCandidateFromContent(content);
  return candidate?.parseResult.success ? candidate.schemaText : undefined;
}

/**
 * 从单条 message.content 隔离 UI Schema JSON，并执行校验（失败仍返回文本）。
 *
 * @param content - 消息正文
 */
export function tryExtractSchemaCandidateFromContent(content: string): SchemaMessageCandidate | undefined {
  const isolated = isolateSchemaJson(content, "消息");
  if (!isolated.ok) {
    return undefined;
  }
  const parseResult = parseUiSchema(isolated.jsonText);
  return { schemaText: isolated.jsonText, parseResult };
}

/**
 * 从助手消息列表中按时间倒序找最近一份可校验 Schema。
 *
 * @param messages - Harness messages
 * @returns 最近可用 Schema 文本
 */
export function findLatestSchemaInMessages(messages: HarnessConversationMessage[]): string | undefined {
  const candidate = findLatestSchemaCandidateInMessages(messages);
  return candidate?.parseResult.success ? candidate.schemaText : undefined;
}

/**
 * 从助手消息列表中按时间倒序找最近一份可隔离的 Schema JSON（含校验失败）。
 *
 * @param messages - Harness messages
 */
export function findLatestSchemaCandidateInMessages(
  messages: HarnessConversationMessage[],
): SchemaMessageCandidate | undefined {
  const turnContents = listCurrentTurnAssistantContents(messages);
  for (let index = turnContents.length - 1; index >= 0; index -= 1) {
    const candidate = tryExtractSchemaCandidateFromContent(turnContents[index] ?? "");
    if (candidate) {
      return candidate;
    }
  }
  return undefined;
}