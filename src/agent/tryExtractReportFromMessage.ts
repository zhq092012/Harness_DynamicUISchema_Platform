import { listCurrentTurnAssistantContents } from "@/agent/harnessMessageTurn";
import { isolateSchemaJson } from "@/agent/schemaText";
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import { classifyArtifactRoot } from "@/agent/artifacts";
import { parseReportDocumentStructure } from "@/schema/reportSchema";

/**
 * 从单条 message.content 尝试恢复 ReportDocument JSON 文本。
 *
 * @param content - 消息正文
 */
export function tryExtractReportTextFromContent(content: string): string | undefined {
  const isolated = isolateSchemaJson(content, "消息", "ReportDocument");
  if (!isolated.ok) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(isolated.jsonText);
  } catch {
    return undefined;
  }
  if (classifyArtifactRoot(parsed) !== "business-report") {
    return undefined;
  }
  const structured = parseReportDocumentStructure(isolated.jsonText);
  return structured.success ? isolated.jsonText : undefined;
}

/**
 * 从助手消息列表中按时间倒序找最近一份可结构校验的报告。
 *
 * @param messages - Harness messages
 */
export function findLatestReportInMessages(
  messages: HarnessConversationMessage[],
): string | undefined {
  const turnContents = listCurrentTurnAssistantContents(messages);
  for (let index = turnContents.length - 1; index >= 0; index -= 1) {
    const text = tryExtractReportTextFromContent(turnContents[index] ?? "");
    if (text) {
      return text;
    }
  }
  return undefined;
}