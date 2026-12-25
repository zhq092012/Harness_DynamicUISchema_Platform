import type { Express, Response } from "express";
import { loadRegistryWithProvider } from "./providers/loadRegistryWithProvider.ts";
import { resolveDataProviderKind } from "./providers/providerConfig.ts";
import { buildStaticDataSourceCatalog } from "../shared/agent/buildStaticDataSourceCatalog.ts";
import { dataSourceManifest } from "./dataSourceManifest.ts";

let lastRefreshAt: string | null = null;
let lastError: string | null = null;

export function registerDataRoutes(app: Express): void {
  app.get("/api/data/status", (_req, res) => {
    const provider = resolveDataProviderKind();
    res.json({ provider, envProvider: provider, lastRefreshAt, lastError });
  });

  app.get("/api/data/registry", (_req, res) => void refreshRegistry(res));
  app.post("/api/data/refresh", (_req, res) => void refreshRegistry(res));

  app.get("/api/data/catalog", (_req, res) => {
    res.json({
      provider: resolveDataProviderKind(),
      catalogOrigin: "demo-static",
      catalog: buildStaticDataSourceCatalog(dataSourceManifest.sources),
    });
  });
}

async function refreshRegistry(res: Response): Promise<void> {
  try {
    const result = await loadRegistryWithProvider();
    lastRefreshAt = result.meta.refreshedAt;
    lastError = null;
    res.json(result);
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    res.status(500).json({ error: lastError });
  }
}
