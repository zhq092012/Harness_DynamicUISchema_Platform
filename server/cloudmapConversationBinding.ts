/**
 * 记下本进程创建云图或普通会话时实际提交的 agent_id。
 * 这不是 Harness 的新字段。上游详情若自带 agent_id，以详情为准。
 */

/** 服务端创建会话时选择的种类。浏览器不能传 agent id。 */
export type HarnessSessionKind = "default" | "cloudmap";

const bindings = new Map<string, { agentId: string; sessionKind: HarnessSessionKind }>();

/**
 * @param conversationId - 刚创建或已确认的会话
 * @param agentId - 服务端提交给 Harness 的 id
 * @param sessionKind - 创建时的种类
 */
export function rememberConversationAgent(
  conversationId: string,
  agentId: string,
  sessionKind: HarnessSessionKind,
): void {
  bindings.set(conversationId, { agentId, sessionKind });
}

/**
 * @param conversationId - 会话 id
 */
export function readRememberedConversationAgent(
  conversationId: string,
): { agentId: string; sessionKind: HarnessSessionKind } | undefined {
  return bindings.get(conversationId);
}

/** 测试隔离。 */
export function clearConversationAgentBindings(): void {
  bindings.clear();
}
