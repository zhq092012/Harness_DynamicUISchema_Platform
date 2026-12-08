/**
 * 创建数据提供者。
 */
import type { DataProvider } from "../../shared/data/satelliteProviderTypes.ts";
import { MockDataProvider } from "./mockDataProvider.ts";
import { McpDataProvider } from "./mcp/mcpDataProvider.ts";
import { closeDefaultMcpSession } from "./mcp/mcpClientSession.ts";
import { loadProviderRuntimeConfig, type ProviderRuntimeConfig } from "./providerConfig.ts";

/** 缓存的数据提供者 */
let cachedProvider: DataProvider | null = null;
/** 缓存的配置键 */
let cachedConfigKey: string | null = null;

/**
 * 配置缓存键。
 * 
 * @param config - 运行时配置
 * @returns 配置缓存键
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
  // 获取配置缓存键
  const key = configCacheKey(config);
  // 如果缓存的数据提供者存在且配置键相同且没有配置覆盖，则返回缓存的数据提供者
  if (cachedProvider && cachedConfigKey === key && !configOverride) {
    return cachedProvider;
  }
  // 关闭缓存的数据提供者
  void cachedProvider?.close?.();
  // 创建新的数据提供者
  cachedProvider =
    config.dataProvider === "mock" ? new MockDataProvider() : new McpDataProvider(config);
  // 缓存配置键
  cachedConfigKey = key;
  // 返回缓存的数据提供者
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