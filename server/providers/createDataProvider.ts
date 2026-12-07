import type { DataProvider } from "../../shared/data/satelliteProviderTypes.ts";
import { MockDataProvider } from "./mockDataProvider.ts";
import { McpDataProvider } from "./mcp/mcpDataProvider.ts";
import { closeDefaultMcpSession } from "./mcp/mcpClientSession.ts";
import { loadProviderRuntimeConfig, type ProviderRuntimeConfig } from "./providerConfig.ts";

let cachedProvider: DataProvider | null = null;
let cachedConfigKey: string | null = null;

/**
 * @param config - 运行时配置
 */
function configCacheKey(config: ProviderRuntimeConfig): string {
  return `${config.dataProvider}:${config.mcp.transport}:${config.mcp.http.url}:${config.mcp.stdio.command}`;
}

/**
 * 根据 DATA_PROVIDER 创建 Provider 单例（测试可传配置覆盖）。
 *
 * @param configOverride - 可选配置（测试）
 */
export function createDataProvider(configOverride?: ProviderRuntimeConfig): DataProvider {
  const config = configOverride ?? loadProviderRuntimeConfig();
  const key = configCacheKey(config);
  if (cachedProvider && cachedConfigKey === key && !configOverride) {
    return cachedProvider;
  }

  void cachedProvider?.close?.();
  cachedProvider =
    config.dataProvider === "mock" ? new MockDataProvider() : new McpDataProvider(config);
  cachedConfigKey = key;
  return cachedProvider;
}

/**
 * 测试或热重载时重置 Provider 缓存。
 */
export function resetDataProviderCache(): void {
  void cachedProvider?.close?.();
  void closeDefaultMcpSession();
  cachedProvider = null;
  cachedConfigKey = null;
}