/**
 * MCP 客户端会话
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { ProviderRuntimeConfig } from "../providerConfig.ts";
import type { McpCallToolResultShape } from "./parseMcpToolResult.ts";

/**
 * MCP 工具定义摘要（tools/list）。
 */
export interface McpToolDefinition {
  name: string;
  inputSchema?: unknown;
}

/**
 * 可注入的 MCP 会话（测试用 InMemory / Mock）。
 */
export interface McpSession {
  listTools(): Promise<McpToolDefinition[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpCallToolResultShape>;
  close(): Promise<void>;
}

/**
 * SDK Client 是否仍绑定可用 Transport（子进程退出后 client 可能残留但 transport 已清空）。
 *
 * @param client - MCP Client
 */
export function isMcpClientTransportActive(client: Client | null | undefined): boolean {
  return Boolean(client?.transport);
}

/**
 * 是否为 SDK 在 transport 缺失时抛出的断连错误。
 *
 * @param error - 捕获的异常
 */
export function isMcpNotConnectedError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message === "Not connected" || /connection closed/i.test(error.message);
}

/**
 * 基于官方 SDK 的 MCP 会话实现。
 */
class SdkMcpSession implements McpSession {
  private client: Client | null = null;
  private transport: StdioClientTransport | StreamableHTTPClientTransport | null = null;
  private readonly config: ProviderRuntimeConfig;

  constructor(config: ProviderRuntimeConfig) {
    this.config = config;
  }

  /**
   * 释放 Client / Transport 引用，便于 stdio 子进程退出后重建连接。
   */
  private async teardown(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close();
      } catch (error) {
        if (!isMcpNotConnectedError(error)) {
          throw error;
        }
      }
      this.client = null;
    }
    this.transport = null;
  }

  /**
   * 建立连接并完成 initialize 握手。
   */
  async connect(): Promise<void> {
    if (isMcpClientTransportActive(this.client)) {
      return;
    }
    await this.teardown();

    const { mcp } = this.config;
    if (mcp.transport === "stdio") {
      if (!mcp.stdio.command) {
        throw new Error("MCP stdio 模式需要 MCP_SERVER_COMMAND");
      }
      this.transport = new StdioClientTransport({
        command: mcp.stdio.command,
        args: mcp.stdio.args,
        cwd: mcp.stdio.cwd,
        env: mcp.stdio.env,
        stderr: "pipe",
      });
    } else {
      if (!mcp.http.url) {
        throw new Error(
          "MCP streamable-http 模式需要 MCP_SERVER_URL 或 MCP_HTTP_HOST/PORT/PATH",
        );
      }
      this.transport = new StreamableHTTPClientTransport(new URL(mcp.http.url), {
        requestInit: mcp.http.headers ? { headers: mcp.http.headers } : undefined,
      });
    }

    const client = new Client(
      { name: "harness-component-demo", version: "1.0.0" },
      { capabilities: {} },
    );
    client.onclose = () => {
      this.client = null;
      this.transport = null;
    };

    await client.connect(this.transport);
    this.client = client;
  }

  /**
   * 执行 MCP 调用；遇 Not connected 时自动 teardown 并重连一次。
   *
   * @param operation - 已 connect 后的 SDK 调用
   */
  private async withReconnect<T>(operation: () => Promise<T>): Promise<T> {
    try {
      await this.connect();
      return await operation();
    } catch (error) {
      if (!isMcpNotConnectedError(error)) {
        throw error;
      }
      await this.teardown();
      await this.connect();
      return await operation();
    }
  }

  async listTools(): Promise<McpToolDefinition[]> {
    return this.withReconnect(async () => {
      const response = await this.client!.listTools();
      return (response.tools ?? []).map((tool) => ({
        name: tool.name,
        inputSchema: tool.inputSchema,
      }));
    });
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallToolResultShape> {
    return this.withReconnect(async () => {
      const result = await this.client!.callTool({ name, arguments: args });
      return result as McpCallToolResultShape;
    });
  }

  async close(): Promise<void> {
    await this.teardown();
  }
}

let defaultSession: McpSession | null = null;
let sessionConfigKey: string | null = null;

/**
 * 生成配置指纹，避免无关 env 变更时复用错误连接。
 */
function configFingerprint(config: ProviderRuntimeConfig): string {
  return JSON.stringify({
    transport: config.mcp.transport,
    stdio: config.mcp.stdio,
    httpUrl: config.mcp.http.url,
    tools: config.mcp.tools,
  });
}

/**
 * 带超时的 Promise 包装。
 *
 * @param promise - 原 Promise
 * @param timeoutMs - 超时毫秒
 * @param label - 错误前缀
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} 超时（${timeoutMs}ms）`));
    }, timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * 获取（或复用）默认 SDK MCP 会话。
 * setMcpSessionForTests 注入的会话优先返回，避免测试请求连上真实 MCP。
 *
 * @param config - Provider 配置
 */
export function getDefaultMcpSession(config: ProviderRuntimeConfig): McpSession {
  if (sessionConfigKey === "test" && defaultSession) {
    return defaultSession;
  }
  const key = configFingerprint(config);
  if (!defaultSession || sessionConfigKey !== key) {
    void defaultSession?.close();
    defaultSession = new SdkMcpSession(config);
    sessionConfigKey = key;
  }
  return defaultSession;
}

/**
 * 测试注入自定义 MCP 会话。
 *
 * @param session -  mock 会话
 */
export function setMcpSessionForTests(session: McpSession | null): void {
  void defaultSession?.close();
  defaultSession = session;
  sessionConfigKey = session ? "test" : null;
}

/**
 * 关闭默认 MCP 连接（进程退出或服务重启前调用）。
 */
export async function closeDefaultMcpSession(): Promise<void> {
  if (defaultSession) {
    await defaultSession.close();
    defaultSession = null;
    sessionConfigKey = null;
  }
}