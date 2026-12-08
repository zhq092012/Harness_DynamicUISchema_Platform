/**
 * Agent 专用 MCP 上下文预取（与 Runtime Registry 刷新分离）。
 * 仅在 AGENT_MCP_MODE=code 时执行；harness 模式由 Harness Agent 自行调用授权 MCP。
 */
import type { AgentMcpMode } from "./agentMcpMode.ts";
import { dataSourceManifest } from "./dataSourceManifest.ts";
import { createDataProvider } from "./providers/createDataProvider.ts";
import { McpDataProvider } from "./providers/mcp/mcpDataProvider.ts";
import {
  loadProviderRuntimeConfig,
  resolveActiveDataProviderKind,
} from "./providers/providerConfig.ts";
import { buildStaticDataSourceCatalog } from "../shared/agent/buildStaticDataSourceCatalog.ts";

/** 编入 goal 的 Agent MCP 上下文块起始标记 */
export const AGENT_MCP_CONTEXT_BEGIN = "<<<AGENT_MCP_DATA_SOURCE_CATALOG>>>";

/** Agent MCP 上下文块结束标记 */
export const AGENT_MCP_CONTEXT_END = "<<<END_AGENT_MCP_DATA_SOURCE_CATALOG>>>";

/** Agent MCP 预取结果 */
export interface AgentMcpGoalContextResult {
  /** 是否执行了本地 Agent MCP 预取尝试（code 模式为 true，harness 为 false） */
  localAgentMcpPrefetchAttempted: boolean;
  /** 是否成功将 catalog 编入 goal */
  localAgentMcpPrefetchSucceeded: boolean;
  /** catalog 来源说明（不含敏感内容） */
  catalogOrigin?: "demo-static" | "mcp-tool" | "skipped-harness-mode";
  /** 预取失败时的可读原因（不抛到 Harness 请求外） */
  prefetchError?: string;
  /** 追加到 goal 末尾的段落；无预取时为空字符串 */
  goalAppendix: string;
}

/**
 * code 模式：加载 DataSource Catalog 供 Agent 核对 bindings（不拉 Registry 快照）。
 *
 * @param agentMcpMode - Agent MCP 执行模式
 */
export async function buildAgentMcpGoalContext(
  agentMcpMode: AgentMcpMode,
): Promise<AgentMcpGoalContextResult> {
  if (agentMcpMode === "harness") {
    return {
      localAgentMcpPrefetchAttempted: false,
      localAgentMcpPrefetchSucceeded: false,
      catalogOrigin: "skipped-harness-mode",
      goalAppendix: "",
    };
  }

  const runtimeProvider = resolveActiveDataProviderKind();

  try {
    if (runtimeProvider === "mock") {
      const catalog = buildStaticDataSourceCatalog(dataSourceManifest.sources);
      const json = JSON.stringify(catalog, null, 2);
      return {
        localAgentMcpPrefetchAttempted: true,
        localAgentMcpPrefetchSucceeded: true,
        catalogOrigin: "demo-static",
        goalAppendix: formatGoalAppendix(json, "demo-static"),
      };
    }

    const config = loadProviderRuntimeConfig();
    const provider = createDataProvider(config);
    if (!(provider instanceof McpDataProvider)) {
      return {
        localAgentMcpPrefetchAttempted: true,
        localAgentMcpPrefetchSucceeded: false,
        prefetchError: "MCP Provider 未就绪",
        goalAppendix: "",
      };
    }

    const catalog = await provider.loadDataSourceCatalog();
    const json = JSON.stringify(catalog, null, 2);
    return {
      localAgentMcpPrefetchAttempted: true,
      localAgentMcpPrefetchSucceeded: true,
      catalogOrigin: "mcp-tool",
      goalAppendix: formatGoalAppendix(json, "mcp-tool"),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      localAgentMcpPrefetchAttempted: true,
      localAgentMcpPrefetchSucceeded: false,
      prefetchError: message,
      goalAppendix: "",
    };
  }
}

/**
 * 将 catalog JSON 编入 goal 数据块（非系统指令，仅供 Agent 核对 bindings）。
 *
 * @param catalogJson - 已格式化的 catalog JSON
 * @param origin - 来源标签
 */
function formatGoalAppendix(catalogJson: string, origin: string): string {
  return [
    "",
    `以下为本地 Agent MCP 预取的 DataSource Catalog（origin=${origin}，供核对 bindings；业务数值仍由页面 Runtime /api/data/registry 加载）：`,
    AGENT_MCP_CONTEXT_BEGIN,
    catalogJson,
    AGENT_MCP_CONTEXT_END,
  ].join("\n");
}

/**
 * 合并 composeHarnessGoal 结果与 Agent MCP 上下文附录。
 *
 * @param baseGoal - composeHarnessGoal 输出
 * @param context - buildAgentMcpGoalContext 结果
 */
export function mergeGoalWithAgentMcpContext(
  baseGoal: string,
  context: AgentMcpGoalContextResult,
): string {
  if (!context.goalAppendix.trim()) {
    return baseGoal;
  }
  return `${baseGoal}${context.goalAppendix}`;
}