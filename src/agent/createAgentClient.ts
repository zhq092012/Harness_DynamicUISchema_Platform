import { HttpAgentAdapter } from "@/agent/httpAgentAdapter";
import { MockAgentAdapter } from "@/agent/mockAgentAdapter";
import type { AgentClient } from "@/agent/types";

/**
 * 从 chat 端点推导出代理基址 `/api/harness`。
 *
 * @param chatEndpoint - 配置项或默认路径
 * @returns 代理前缀
 */
export function resolveHarnessProxyBase(chatEndpoint: string): string {
  const trimmed = chatEndpoint.replace(/\/$/, "");
  if (trimmed.endsWith("/agent/chat")) {
    return trimmed.slice(0, -"/agent/chat".length);
  }
  return "/api/harness";
}

/**
 * 创建 Agent 客户端。
 */
export function createAgentClient(): AgentClient {
  const mode = import.meta.env.VITE_HARNESS_AGENT_MODE;
  const chatEndpoint =
    import.meta.env.VITE_HARNESS_AGENT_ENDPOINT ?? "/api/harness/agent/chat";

  if (mode === "http") {
    return new HttpAgentAdapter(resolveHarnessProxyBase(chatEndpoint));
  }

  return new MockAgentAdapter();
}

/**
 * 当前模式说明。
 */
export function describeAgentClientMode(): string {
  const mode = import.meta.env.VITE_HARNESS_AGENT_MODE;
  if (mode === "http") {
    const chatEndpoint =
      import.meta.env.VITE_HARNESS_AGENT_ENDPOINT ?? "/api/harness/agent/chat";
    return `http → ${resolveHarnessProxyBase(chatEndpoint)}（Harness 地址只在服务端）`;
  }
  return "mock（离线演示，不会伪造 Harness 成功）";
}