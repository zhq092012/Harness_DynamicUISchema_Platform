import { listCurrentTurnAssistantContents } from "@/agent/harnessMessageTurn";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";

/**
 * Harness chat 或会话详情中的单轮摘要（含 fullContent 形态）。
 */
export interface HarnessTurn {
  /** 消息 id */
  messageId?: string;
  /** user | assistant */
  role?: string;
  /** 本轮状态 */
  status?: string;
  toolCalls?: number;
  trace?: unknown[];
  /** 完整正文（真实上游或运行时日志包） */
  fullContent?: string;
  /** 部分接口使用的 content 字段 */
  content?: string;
}

/**
 * 真实 Harness chat / 会话详情常见信封字段。
 */
export interface HarnessChatEnvelope {
  conversationId?: string;
  title?: string;
  status?: string;
  final_answer?: string | Record<string, unknown>;
  messages?: HarnessConversationMessage[];
  turns?: HarnessTurn[];
  messageCount?: number;
}

/**
 * 从单条 turn 读取 assistant 正文（优先 fullContent）。
 *
 * @param turn - Harness turn
 */
export function readHarnessTurnAssistantText(turn: HarnessTurn | undefined): string | undefined {
  if (!turn || turn.role !== "assistant") {
    return undefined;
  }
  if (turn.status && turn.status !== "done") {
    return undefined;
  }
  if (typeof turn.fullContent === "string" && turn.fullContent.trim()) {
    return turn.fullContent;
  }
  if (typeof turn.content === "string" && turn.content.trim()) {
    return turn.content;
  }
  return undefined;
}

/**
 * 解析 Harness 响应的顶层 status；根级缺失时回退到最新 assistant turn 的 status。
 *
 * @param record - 响应体
 */
export function resolveHarnessChatStatus(record: Record<string, unknown>): string | undefined {
  if (typeof record.status === "string" && record.status.trim()) {
    return record.status.trim();
  }
  const turns = Array.isArray(record.turns) ? (record.turns as HarnessTurn[]) : [];
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index];
    if (turn?.role === "assistant" && typeof turn.status === "string" && turn.status.trim()) {
      return turn.status.trim();
    }
  }
  return undefined;
}

/**
 * 从 chat 响应中列举「本轮」assistant 正文：优先 messages[]，否则 turns[]。
 * turns 路径：最后一条 user 之后的 assistant；若无 user 则仅最新一条已完成 assistant。
 *
 * @param record - Harness 响应体
 */
export function listCurrentTurnAssistantContentsFromRecord(
  record: Record<string, unknown>,
): string[] {
  if (Array.isArray(record.messages) && record.messages.length > 0) {
    return listCurrentTurnAssistantContents(record.messages as HarnessConversationMessage[]);
  }

  const turns = Array.isArray(record.turns) ? (record.turns as HarnessTurn[]) : [];
  if (turns.length === 0) {
    return [];
  }

  let lastUserIndex = -1;
  for (let index = 0; index < turns.length; index += 1) {
    if (turns[index]?.role === "user") {
      lastUserIndex = index;
    }
  }

  if (lastUserIndex === -1) {
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const text = readHarnessTurnAssistantText(turns[index]);
      if (text) {
        return [text];
      }
    }
    return [];
  }

  const contents: string[] = [];
  for (let index = lastUserIndex + 1; index < turns.length; index += 1) {
    const text = readHarnessTurnAssistantText(turns[index]);
    if (text) {
      contents.push(text);
    }
  }
  if (contents.length > 0) {
    return contents;
  }

  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const text = readHarnessTurnAssistantText(turns[index]);
    if (text) {
      return [text];
    }
  }

  return [];
}