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
import { closeDefaultMcpSession } from "./providers/mcp/mcpClientSession.ts";
import { buildStaticDataSourceCatalog } from "../shared/agent/buildStaticDataSourceCatalog.ts";
import { dataSourceManifest } from "./dataSourceManifest.ts";

/** 最近一次刷新错误或成功时间（进程内） */
let lastRefreshAt: string | null = null;
let lastError: string | null = null;
let lastEffectiveProvider: string | null = null;

/**
 * 注册业务数据 API（仅服务端；浏览器经同源代理访问）。
 *
 * @param app - Express 实例
 */
export function registerDataRoutes(app: Express): void {
  app.get("/api/data/status", (_req: Request, res: Response) => {
    try {
      const config = loadProviderRuntimeConfig();
      res.status(200).json({
        provider: config.dataProvider,
        envProvider: resolveDataProviderKind(),
        providerOverride: getDataProviderRuntimeOverride(),
        capabilities: {
          /** 是否支持 POST /api/data/provider 进程内切换 */
          runtimeProviderSwitch: true,
        },
        mcpTransport: config.mcp.transport,
        mcpFallbackToMock: config.mcpFallbackToMock,
        toolMapping: config.mcp.tools,
        lastRefreshAt,
        lastEffectiveProvider,
        lastError,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/data/registry", async (_req: Request, res: Response) => {
    await handleRegistryRefresh(res);
  });

  app.post("/api/data/refresh", async (_req: Request, res: Response) => {
    await handleRegistryRefresh(res);
  });

  app.post("/api/data/reset-provider-cache", async (_req: Request, res: Response) => {
    resetDataProviderCache();
    await closeDefaultMcpSession();
    res.status(200).json({ ok: true });
  });

  app.post("/api/data/provider", async (req: Request, res: Response) => {
    try {
      const raw = (req.body as { provider?: unknown } | null)?.provider;
      if (raw === null || raw === undefined || raw === "") {
        setDataProviderRuntimeOverride(null);
      } else if (raw === "mock" || raw === "mcp") {
        setDataProviderRuntimeOverride(raw);
      } else {
        res.status(400).json({
          error: "provider 必须为 mock、mcp，或 null 以恢复环境变量默认",
        });
        return;
      }
      resetDataProviderCache();
      await closeDefaultMcpSession();
      const config = loadProviderRuntimeConfig();
      res.status(200).json({
        provider: config.dataProvider,
        envProvider: resolveDataProviderKind(),
        providerOverride: getDataProviderRuntimeOverride(),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/data/tools", async (_req: Request, res: Response) => {
    try {
      const config = loadProviderRuntimeConfig();
      if (config.dataProvider !== "mcp") {
        res.status(400).json({
          error: "当前 DATA_PROVIDER 不是 mcp，无需 tools/list",
          provider: config.dataProvider,
        });
        return;
      }
      const provider = createDataProvider(config);
      if (!(provider instanceof McpDataProvider)) {
        res.status(500).json({ error: "MCP Provider 未就绪" });
        return;
      }
      const names = await provider.ensureRequiredTools();
      res.status(200).json({ tools: names, count: names.length, mapping: config.mcp.tools });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: message });
    }
  });

  app.get("/api/data/catalog", async (_req: Request, res: Response) => {
    try {
      const config = loadProviderRuntimeConfig();
      if (config.dataProvider !== "mcp") {
        res.status(200).json({
          catalog: buildStaticDataSourceCatalog(dataSourceManifest.sources),
          provider: config.dataProvider,
          catalogOrigin: "demo-static",
        });
        return;
      }
      const provider = createDataProvider(config);
      if (!(provider instanceof McpDataProvider)) {
        res.status(500).json({ error: "MCP Provider 未就绪" });
        return;
      }
      const catalog = await provider.loadDataSourceCatalog();
      res.status(200).json({ catalog, catalogOrigin: "mcp" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(502).json({ error: message });
    }
  });
}

/**
 * @param res - Express 响应
 */
async function handleRegistryRefresh(res: Response): Promise<void> {
  try {
    const result = await loadRegistryWithProvider();
    lastRefreshAt = result.meta.refreshedAt;
    lastEffectiveProvider = result.meta.effectiveProvider;
    lastError = result.meta.degraded ? result.meta.message ?? "degraded" : null;
    res.status(200).json({
      snapshot: result.snapshot,
      meta: result.meta,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastError = message;
    res.status(502).json({
      error: message,
      hint: "MCP 模式下不会静默回退 Mock；可设置 DATA_PROVIDER=mock 或显式 MCP_FALLBACK_TO_MOCK=1",
    });
  }
}