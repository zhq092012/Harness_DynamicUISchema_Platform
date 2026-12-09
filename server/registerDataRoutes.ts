/**
 * 注册业务数据 API（仅服务端；浏览器经同源代理访问）。
 */
import type { Express, Request, Response } from "express";
import { createDataProvider, resetDataProviderCache } from "./providers/createDataProvider.ts";
import { McpDataProvider } from "./providers/mcp/mcpDataProvider.ts";
import { loadRegistryWithProvider } from "./providers/loadRegistryWithProvider.ts";
import {
  getDataProviderRuntimeOverride,
  loadProviderRuntimeConfig,
  resolveDataProviderKind,
  setDataProviderRuntimeOverride,
} from "./providers/providerConfig.ts";
import { resolveAgentMcpMode } from "./agentMcpMode.ts";
import { closeDefaultMcpSession } from "./providers/mcp/mcpClientSession.ts";
import { buildStaticDataSourceCatalog } from "../shared/agent/buildStaticDataSourceCatalog.ts";
import { dataSourceManifest } from "./dataSourceManifest.ts";

/** 最近一次刷新错误或成功时间（进程内） */
let lastRefreshAt: string | null = null;
/** 最近一次刷新错误信息（进程内） */
let lastError: string | null = null;
/** 最近一次生效的 Provider（进程内） */
let lastEffectiveProvider: string | null = null;

/**
 * 注册数据路由
 * @param app - Express 实例
 */
export function registerDataRoutes(app: Express): void {
  // 注册数据路由：获取数据状态
  app.get("/api/data/status", (_req: Request, res: Response) => {
    try {
      // 加载 Provider 配置
      const config = loadProviderRuntimeConfig();
      // 返回 Provider 状态
      res.status(200).json({
        agentMcpMode: resolveAgentMcpMode(),
        provider: config.dataProvider,// 当前生效的 Provider
        envProvider: resolveDataProviderKind(),// 环境变量中的 Provider
        providerOverride: getDataProviderRuntimeOverride(),// 进程内生效的 Provider
        capabilities: {// 能力集合
          /** 是否支持 POST /api/data/provider 进程内切换 */
          runtimeProviderSwitch: true,
        },
        mcpTransport: config.mcp.transport,
        /** 原始环境变量 MCP_TRANSPORT（便于核对 .env 是否生效） */
        mcpTransportEnv: process.env.MCP_TRANSPORT?.trim() || "stdio",
        mcpHttpUrl: config.mcp.transport === "streamable-http" ? config.mcp.http.url || null : null,
        mcpHttpAuthConfigured: Boolean(config.mcp.http.headers?.Authorization?.trim()),
        mcpFallbackToMock: config.mcpFallbackToMock,
        toolMapping: config.mcp.tools,
        lastRefreshAt,// 最近一次刷新时间
        lastEffectiveProvider,// 最近一次生效的 Provider
        lastError,// 最近一次错误信息
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  // 注册数据路由：注册业务数据
  app.get("/api/data/registry", async (_req: Request, res: Response) => {
    await handleRegistryRefresh(res);
  });

  // 注册数据路由：刷新业务数据
  app.post("/api/data/refresh", async (_req: Request, res: Response) => {
    await handleRegistryRefresh(res);
  });

  // 注册数据路由：重置 Provider 缓存
  app.post("/api/data/reset-provider-cache", async (_req: Request, res: Response) => {
    resetDataProviderCache();// 重置 Provider 缓存
    await closeDefaultMcpSession();// 关闭默认 MCP 会话
    res.status(200).json({ ok: true });// 返回成功
  });

  // 注册数据路由：切换 Provider
  app.post("/api/data/provider", async (req: Request, res: Response) => {
    try {
      // 获取 Provider
      const raw = (req.body as { provider?: unknown } | null)?.provider;
      if (raw === null || raw === undefined || raw === "") {
        setDataProviderRuntimeOverride(null);// 设置进程内生效的 Provider 为 null
      } else if (raw === "mock" || raw === "mcp") {
        setDataProviderRuntimeOverride(raw);// 设置进程内生效的 Provider
      } else {
        res.status(400).json({
          error: "provider 必须为 mock、mcp，或 null 以恢复环境变量默认",
        });
        return;
      }
      resetDataProviderCache();// 重置 Provider 缓存
      await closeDefaultMcpSession();// 关闭默认 MCP 会话
      const config = loadProviderRuntimeConfig();// 加载 Provider 配置
      // 返回 Provider 状态
      res.status(200).json({
        provider: config.dataProvider,// 当前生效的 Provider
        envProvider: resolveDataProviderKind(),// 环境变量中的 Provider
        providerOverride: getDataProviderRuntimeOverride(),// 进程内生效的 Provider
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  // 注册数据路由：获取 MCP 工具
  app.get("/api/data/tools", async (_req: Request, res: Response) => {
    try {
      const config = loadProviderRuntimeConfig();// 加载 Provider 配置
      if (config.dataProvider !== "mcp") {
        res.status(400).json({
          error: "当前 DATA_PROVIDER 不是 mcp，无需 tools/list",
          provider: config.dataProvider,
        });
        return;
      }
      const provider = createDataProvider(config);// 创建 Provider
      // 判断 Provider 是否为 MCP Provider
      if (!(provider instanceof McpDataProvider)) {
        res.status(500).json({ error: "MCP Provider 未就绪" });// 返回错误
        return;
      }
      // 获取 MCP 工具
      const names = await provider.ensureRequiredTools();
      // 返回已发现工具名称
      res.status(200).json({ tools: names, count: names.length, mapping: config.mcp.tools });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: message });
    }
  });

  // 注册数据路由：获取数据源目录
  app.get("/api/data/catalog", async (_req: Request, res: Response) => {
    try {
      const config = loadProviderRuntimeConfig();// 加载 Provider 配置
      // 判断 Provider 是否为 MCP Provider
      if (config.dataProvider !== "mcp") {
        res.status(200).json({
          catalog: buildStaticDataSourceCatalog(dataSourceManifest.sources),// 静态数据源目录
          provider: config.dataProvider,// 当前生效的 Provider
          catalogOrigin: "demo-static",
        });
        return;
      }
      const provider = createDataProvider(config);// 创建 Provider
      // 判断 Provider 是否为 MCP Provider
      if (!(provider instanceof McpDataProvider)) {
        res.status(500).json({ error: "MCP Provider 未就绪" });// 返回错误
        return;
      }
      const catalog = await provider.loadDataSourceCatalog();// 加载数据源目录
      res.status(200).json({ catalog, catalogOrigin: "mcp" });// 返回数据源目录
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: message });
    }
  });
}

/**
 * 刷新业务数据
 * @param res - Express 响应
 */
async function handleRegistryRefresh(res: Response): Promise<void> {
  try {
    // 加载业务数据
    const result = await loadRegistryWithProvider();// 加载业务数据
    lastRefreshAt = result.meta.refreshedAt;// 最近一次刷新时间
    lastEffectiveProvider = result.meta.effectiveProvider;// 最近一次生效的 Provider
    lastError = result.meta.degraded ? result.meta.message ?? "degraded" : null;// 最近一次错误信息
    // 返回业务数据
    res.status(200).json({
      snapshot: result.snapshot,// 业务数据快照
      meta: result.meta,// 业务数据元信息
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastError = message;// 最近一次错误信息
    // 返回错误
    res.status(502).json({
      error: message,
      hint: "MCP 模式下不会静默回退 Mock；可设置 DATA_PROVIDER=mock 或显式 MCP_FALLBACK_TO_MOCK=1",
    });
  }
}