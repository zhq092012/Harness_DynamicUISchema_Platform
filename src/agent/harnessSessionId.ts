/**
 * Harness Agent 运行会话（session）ID 格式；用于 GET /api/sessions/{id} 路径校验。
 */
export const HARNESS_SESSION_ID_PATTERN = /^ses_[A-Za-z0-9]{8,64}$/;

/**
 * 判断值是否可作为 Harness session id。
 *
 * @param value - 待检查的值
 * @returns 符合格式时返回 true
 */
export function isHarnessSessionId(value: unknown): value is string {
  return typeof value === "string" && HARNESS_SESSION_ID_PATTERN.test(value);
}