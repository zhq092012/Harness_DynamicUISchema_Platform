import type { AgentTurnMetadata } from "@/agent/extractUiSchemaText";
import type { UISchema } from "@/schema/uiSchema";

export type { AgentTurnMetadata };

/**
 * 发给 AgentClient 的一轮请求。
 * currentSchema 只留在客户端和本地代理可见的请求里，Harness 上游目前只接收 goal。
 */
export interface HarnessAgentRequest {
  /** 用户自然语言需求，映射为 Harness goal */
  message: string;
  /**
   * 真实 Harness conversationId。
   * 没有已确认会话时为 null。本地随机 ID 不能填在这里。
   */
  conversationId: string | null;
  /**
   * 当前页面 Schema。首轮可为 null。
   * 适配器会保留它，但不得把它写成已经发送给 Harness。
   */
  currentSchema: UISchema | null;
}

/**
 * 预留的新建会话结果。当前 Harness 创建接口尚未确认，success 应为 false。
 */
export interface CreateConversationResult {
  /** 是否已在 Harness 创建会话 */
  success: boolean;
  /** 新建成功时的真实会话 ID */
  conversationId?: string;
  /** 未实现或失败时的说明 */
  error?: string;
}

/**
 * Agent 适配层返回给页面的统一结果。
 * uiSchemaText 是完整 Schema JSON，由现有 parseUiSchema 做 Zod 校验。
 */
export interface HarnessAgentResponse {
  /** JSON 对象已从 final_answer 取出时为 true；Zod 是否通过由页面继续判断 */
  success: boolean;
  /** mock | http */
  adapterMode: "mock" | "http";
  /** 本轮使用的真实 Harness 会话 ID */
  conversationId?: string;
  /** 给页面的说明，成功时为「页面生成完成」 */
  message?: string;
  /** 与 message 相同，保留原有页面读取字段 */
  assistantMessage?: string;
  /** 完整 UI Schema JSON 文本 */
  uiSchemaText?: string;
  /** Harness status 或本地错误状态 */
  status?: string;
  /** steps、toolCalls、elapsed、usage、trace、governance */
  metadata?: AgentTurnMetadata;
  /** 失败原因 */
  error?: string;
}

/**
 * Agent 客户端契约。
 * generatePage 走本地代理；createConversation 目前只占位，不猜测创建接口。
 */
export interface AgentClient {
  /**
   * 按自然语言生成或更新整页 UI Schema。
   *
   * @param request - 用户消息、真实会话 ID、仅本地保留的当前 Schema
   * @returns 统一的 Agent 响应
   */
  generatePage(request: HarnessAgentRequest): Promise<HarnessAgentResponse>;

  /**
   * 预留：向 Harness 新建会话。
   * 创建接口尚未确认，实现不得发起猜测请求。
   *
   * @returns 未实现时的失败结果
   */
  createConversation(): Promise<CreateConversationResult>;
}
