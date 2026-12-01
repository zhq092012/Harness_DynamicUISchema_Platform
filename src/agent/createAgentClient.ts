import { HttpAgentAdapter } from "@/agent/httpAgentAdapter";
import { MockAgentAdapter } from "@/agent/mockAgentAdapter";
import type { AgentClient } from "@/agent/types";

/**
 * 创建 Agent 客户端：优先 HTTP（Harness 真实接入），否则 Mock 提示未配置。
 */
export function createAgentClient(): AgentClient {
  const mode = import.meta.env.VITE_HARNESS_AGENT_MODE;
  const endpoint =
    import.meta.env.VITE_HARNESS_AGENT_ENDPOINT ?? "/api/harness/agent/chat";

  if (mode === "http") {
    return new HttpAgentAdapter(endpoint);
  }

  return new MockAgentAdapter();
}

/**
 * 当前客户端模式说明（展示在 UI）。
 */
export function describeAgentClientMode(): string {
  const mode = import.meta.env.VITE_HARNESS_AGENT_MODE;
  if (mode === "http") {
    return `http → ${import.meta.env.VITE_HARNESS_AGENT_ENDPOINT ?? "/api/harness/agent/chat"}`;
  }
  return "mock（未接入 Harness，仅 Manifest/Runtime 本地演示）";
}