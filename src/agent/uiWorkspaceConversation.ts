import type { ConversationLocalState } from "@/agent/sessionSchemaStore";
import type { HarnessConversationMessage } from "@/agent/types";

/** 仅依据已记录的业务类型或云图问答协议识别，避免按标题误判 UI 项目。 */
export function isCloudMapBusinessConversation(
  bucket: ConversationLocalState | undefined,
  messages: readonly HarnessConversationMessage[],
): boolean {
  if (bucket?.lastGenerationMode === "cloudmap") return true;
  const history = bucket?.schemaHistory ?? [];
  if (history.length > 0 && history.every(record => record.generationMode === "cloudmap")) return true;
  return messages.some(message => message.role === "user" && typeof message.content === "string" && (
    message.content.replace(/\r\n/g, "\n").startsWith("用户问题：\n") ||
    message.content.includes("<<<HARNESS_GENERATION_MODE:cloudmap>>>")
  ));
}
