/**
 * Agent MCP 执行模式：与 Runtime DATA_PROVIDER 独立。
 * - code：可在发往 Harness 前经本地 MCP 预取 Agent 上下文（如 DataSource Catalog）。
 * - harness：MCP Tools 由 Harness 平台配置，跳过本地 Agent 专用预取。
 */

/** Agent 侧 MCP 执行模式 */
export type AgentMcpMode = "code" | "harness";

const AGENT_MCP_MODE_ENV = "AGENT_MCP_MODE";

/**
 * 解析环境变量原值为 Agent MCP 模式。
 *
 * @param raw - process.env.AGENT_MCP_MODE
 * @returns 规范化后的模式；缺省或空白为 code
 * @throws 非法取值时抛出
 */
export function parseAgentMcpMode(raw: string | undefined): AgentMcpMode {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized) {
    return "code";
  }
  if (normalized === "code") {
    return "code";
  }
  if (normalized === "harness") {
    return "harness";
  }
  throw new Error(
    `未知的 ${AGENT_MCP_MODE_ENV}: ${raw}（支持 code | harness）`,
  );
}

/**
 * 读取当前进程的 Agent MCP 模式（仅服务端）。
 */
export function resolveAgentMcpMode(): AgentMcpMode {
  return parseAgentMcpMode(process.env[AGENT_MCP_MODE_ENV]);
}