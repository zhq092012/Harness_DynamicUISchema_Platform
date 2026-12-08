/**
 * Mock 适配器：不伪造 Harness 成功响应。
 * 这里是以前模拟 Harness 响应的代码，现在不使用了。只是一个占位符。
 * 实际的 Harness 响应由 server/agentProxy.ts 处理。
 * 目的是 未配置 Harness 时前端仍可编译、打开，TypeScript 和 UI 链路完整。
 * 没有 Harness 时的演示 主要靠右侧「本地示例 Schema」、Mock 数据面板等 composable，不是 MockAgentAdapter.generatePage
 * 
 */
import type {
  AgentClient,
  CreateConversationResult,
  GetConversationResult,
  GetHarnessSessionResult,
  HarnessAgentRequest,
  HarnessAgentResponse,
  ListConversationsResult,
  ListHarnessSessionsResult,
} from "@/agent/types";

/** Mock 离线提示 */
const MOCK_OFFLINE =
  "当前是 Mock 模式。请设置 VITE_HARNESS_AGENT_MODE=http，并在服务端配置 HARNESS_BASE_URL 与 HARNESS_AGENT_ID。";

/**
 * Mock 适配器：不伪造 Harness 成功响应。
 */
export class MockAgentAdapter implements AgentClient {
  /** @inheritdoc */
  async createConversation(): Promise<CreateConversationResult> {
    return { success: false, error: MOCK_OFFLINE };
  }

  /** @inheritdoc */
  async listConversations(): Promise<ListConversationsResult> {
    return { success: false, conversations: [], error: MOCK_OFFLINE };
  }

  /** @inheritdoc */
  async getConversation(): Promise<GetConversationResult> {
    return { success: false, error: MOCK_OFFLINE };
  }

  /** @inheritdoc */
  async listHarnessSessions(): Promise<ListHarnessSessionsResult> {
    return { success: false, sessions: [], error: MOCK_OFFLINE };
  }

  /** @inheritdoc */
  async getHarnessSession(): Promise<GetHarnessSessionResult> {
    return { success: false, error: MOCK_OFFLINE };
  }

  /** @inheritdoc */
  async generatePage(_request: HarnessAgentRequest): Promise<HarnessAgentResponse> {
    return {
      success: false,
      adapterMode: "mock",
      error: MOCK_OFFLINE,
    };
  }
}