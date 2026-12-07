/**
 * 将 Harness 会话详情合并进 chat 响应，供产物提取使用。
 * chat 常只返回短 final_answer（说明文字 + 不完整围栏），完整正文在 GET conversation 的 messages 中。
 *
 * @param chatBody - POST /chat 响应体
 * @param detailBody - GET /conversations/{id} 响应体
 */
export function enrichHarnessBodyForArtifactExtract(
  chatBody: Record<string, unknown>,
  detailBody: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!detailBody) {
    return chatBody;
  }

  const merged: Record<string, unknown> = { ...chatBody };

  const detailMessages = detailBody.messages;
  if (Array.isArray(detailMessages) && detailMessages.length > 0) {
    merged.messages = detailMessages;
  }

  const detailTurns = detailBody.turns;
  if (Array.isArray(detailTurns) && detailTurns.length > 0) {
    merged.turns = detailTurns;
  }

  if (typeof detailBody.title === "string" && detailBody.title.trim()) {
    merged.title = detailBody.title;
  }

  return merged;
}