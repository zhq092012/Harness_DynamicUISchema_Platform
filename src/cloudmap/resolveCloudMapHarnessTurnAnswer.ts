/**
 * 云图一轮聊天在 Harness 已完成时，从 POST /chat 信封或会话 messages 读取助手正文。
 * 调度链末尾常为 ui_step 大屏 Schema，根级 final 可能为空；正文在 assistant fullContent 中。
 */
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import {
  resolveHarnessFinalAnswer,
  type HarnessFinalAnswerResult,
} from "@/agent/resolveHarnessFinalAnswer";
import { inferCloudMapChatStageId } from "@/cloudmap/cloudMapChatGraph";
import { parseCloudMapUserQuestion } from "@/cloudmap/cloudMapHarnessMessages";
import { readCloudMapHarnessAssistantAnswer } from "@/cloudmap/cloudMapHarnessAnswerExtract";

/**
 * 在会话 messages 中按用户问题（goal 摘要）查找最近一对问答的助手正文。
 *
 * @param messages - GET conversation 的 messages
 * @param question - 本轮用户问题，与 buildCloudMapGoal 入参一致
 */
export function readLatestCloudMapAssistantAnswerFromMessages(
  messages: readonly HarnessConversationMessage[] | undefined,
  question: string,
): string | undefined {
  if (!messages || messages.length === 0) {
    return undefined;
  }
  const normalizedQuestion = question.trim();
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const user = messages[index];
    if (!user || user.role !== "user" || typeof user.content !== "string") {
      continue;
    }
    const parsed = parseCloudMapUserQuestion(user.content);
    const userQuestion = parsed?.question?.trim() ?? user.content.trim();
    if (userQuestion !== normalizedQuestion) {
      continue;
    }
    const assistant = messages[index + 1];
    const answer = readCloudMapHarnessAssistantAnswer(assistant);
    if (answer) {
      return answer;
    }
  }
  return undefined;
}

/**
 * 解析云图本轮助手正文：先读 chat 信封，再从会话详情 messages 回退。
 *
 * @param chatRecord - POST /chat 响应体
 * @param conversationMessages - 可选；聊天后拉取的会话 messages（含 fullContent）
 * @param question - 用户问题原文
 */
export function resolveCloudMapHarnessTurnAnswer(
  chatRecord: Record<string, unknown>,
  conversationMessages: readonly HarnessConversationMessage[] | undefined,
  question: string,
): HarnessFinalAnswerResult {
  const primary = resolveHarnessFinalAnswer(chatRecord);
  if (primary.ok && primary.content.trim()) {
    return primary;
  }
  const fromDetail = readLatestCloudMapAssistantAnswerFromMessages(conversationMessages, question);
  if (fromDetail) {
    return { ok: true, content: fromDetail, source: "turn_assistant" };
  }
  if (!primary.ok) {
    const stage = inferCloudMapChatStageId(question);
    if (stage && conversationMessages) {
      for (let index = conversationMessages.length - 1; index >= 0; index -= 1) {
        const user = conversationMessages[index];
        if (!user || user.role !== "user" || typeof user.content !== "string") {
          continue;
        }
        const parsed = parseCloudMapUserQuestion(user.content);
        const userQuestion = parsed?.question?.trim() ?? user.content.trim();
        if (inferCloudMapChatStageId(userQuestion) !== stage) {
          continue;
        }
        const assistant = conversationMessages[index + 1];
        const answer = readCloudMapHarnessAssistantAnswer(assistant);
        if (answer) {
          return { ok: true, content: answer, source: "turn_assistant" };
        }
      }
    }
  }
  return primary.ok ? primary : primary;
}