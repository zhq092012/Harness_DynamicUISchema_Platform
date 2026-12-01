import type {
  AgentClient,
  CreateConversationResult,
  HarnessAgentRequest,
  HarnessAgentResponse,
} from "@/agent/types";

/**
 * Mock 适配器：不伪造 Qwen3 输出，提示改走 HTTP 代理。
 */
export class MockAgentAdapter implements AgentClient {
  /**
   * 新建会话接口尚未确认，Mock 同样不发起请求。
   *
   * @returns 固定的未实现结果
   */
  async createConversation(): Promise<CreateConversationResult> {
    return {
      success: false,
      error: "新建会话接口尚未确认。请填写已有的 Harness conversationId。",
    };
  }

  /**
   * 返回未接入说明，不生成 UI Schema。
   *
   * @param _request - 保留契约，Mock 不读取内容
   * @returns 失败结果
   */
  async generatePage(_request: HarnessAgentRequest): Promise<HarnessAgentResponse> {
    return {
      success: false,
      adapterMode: "mock",
      error:
        "当前是 Mock 模式。请设置 VITE_HARNESS_AGENT_MODE=http，并在服务端配置 HARNESS_BASE_URL 后通过 npm run server 代理调用 Harness。",
    };
  }
}
