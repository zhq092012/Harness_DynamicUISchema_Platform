/**
 * 真实 Harness 会话 ID 的格式。
 * 只允许字母、数字、下划线和连字符，避免把路径分隔符拼进上游 URL。
 */
export const HARNESS_CONVERSATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/**
 * 判断值是否可作为 Harness conversationId。
 * 本地 `crypto.randomUUID()` 在格式上也可能通过，因此通过后仍须由服务端 GET 确认该会话存在且 id 一致。
 *
 * @param value - 待检查的值
 * @returns 符合格式时返回 true
 */
export function isHarnessConversationId(value: unknown): value is string {
  return typeof value === "string" && HARNESS_CONVERSATION_ID_PATTERN.test(value);
}
