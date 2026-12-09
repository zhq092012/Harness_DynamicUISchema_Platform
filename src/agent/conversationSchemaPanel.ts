import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import {
  findLatestSchemaCandidateInMessages,
  type SchemaMessageCandidate,
} from "@/agent/tryExtractSchemaFromMessage";
import type { ConversationLocalState } from "@/agent/sessionSchemaStore";
import { parseUiSchema, type ParseUiSchemaResult } from "@/schema/uiSchema";

/**
 * 切换会话或恢复本地状态时，Schema 右栏应展示的内容。
 */
export interface ConversationSchemaPanelSnapshot {
  /** Schema 面板 JSON 文本 */
  schemaText: string;
  /** 校验/渲染结果 */
  parseResult: ParseUiSchemaResult;
  /** 本地持久化的失败原因（若有） */
  persistedRenderErrors: string[];
}

/**
 * 解析会话应回显到 Schema 面板的文本与校验结果。
 * 优先本地 lastSchemaPanelText，其次 currentSchemaText，最后 Harness 消息（含校验失败 JSON）。
 *
 * @param options.bucket - 本地会话桶
 * @param options.messages - Harness 消息，用于无本地记录时恢复
 */
export function resolveConversationSchemaPanel(options: {
  bucket?: ConversationLocalState | null;
  messages?: HarnessConversationMessage[];
}): ConversationSchemaPanelSnapshot | undefined {
  const { bucket, messages = [] } = options;

  const panelFromBucket =
    bucket?.lastSchemaPanelText?.trim() || bucket?.currentSchemaText?.trim() || "";
  if (panelFromBucket) {
    const parseResult = parseUiSchema(panelFromBucket);
    const persisted = bucket?.lastSchemaRenderErrors ?? [];
    return {
      schemaText: panelFromBucket,
      parseResult,
      persistedRenderErrors: parseResult.success ? [] : persisted.length ? persisted : parseResult.errors,
    };
  }

  const fromMessages = findLatestSchemaCandidateInMessages(messages);
  if (!fromMessages) {
    return undefined;
  }
  return candidateToSnapshot(fromMessages, []);
}

/**
 * 将消息候选转为面板快照。
 *
 * @param candidate - 从助手消息隔离出的 JSON
 * @param persistedRenderErrors - 可选本地错误
 */
export function candidateToSnapshot(
  candidate: SchemaMessageCandidate,
  persistedRenderErrors: string[],
): ConversationSchemaPanelSnapshot {
  return {
    schemaText: candidate.schemaText,
    parseResult: candidate.parseResult,
    persistedRenderErrors: candidate.parseResult.success
      ? []
      : persistedRenderErrors.length
        ? persistedRenderErrors
        : candidate.parseResult.errors,
  };
}