import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { MockDataProvider } from "../server/providers/mockDataProvider.ts";
import { INITIAL_SATELLITE_REGISTRY_SNAPSHOT } from "../shared/data/initialSatelliteRegistrySnapshot.ts";
import { createDataProvider, resetDataProviderCache } from "../server/providers/createDataProvider.ts";
import { loadRegistryWithProvider } from "../server/providers/loadRegistryWithProvider.ts";
import {
  loadProviderRuntimeConfig,
  resolveActiveDataProviderKind,
  resolveDataProviderKind,
  setDataProviderRuntimeOverride,
} from "../server/providers/providerConfig.ts";

describe("Mock DataProvider", () => {
  it("读取列表与指标与初始快照一致", async () => {
    const provider = new MockDataProvider();
    const snapshot = await provider.loadRegistrySnapshot();
    assert.deepEqual(snapshot.satelliteOverview, INITIAL_SATELLITE_REGISTRY_SNAPSHOT.satelliteOverview);
    assert.equal(snapshot.satelliteInventory.rows.length, 4);

    const list = await provider.getSatelliteList();
    assert.equal(list.total, 4);
    assert.equal(list.items.length, 4);

    const detail = await provider.getSatelliteDetail("SAT-001");
    assert.equal(detail.name, "曙光一号");
  });
});

describe("DATA_PROVIDER 切换", () => {
  beforeEach(() => {
    resetDataProviderCache();
    setDataProviderRuntimeOverride(null);
  });

  it("DATA_PROVIDER=mock 时使用 MockProvider", () => {
    process.env.DATA_PROVIDER = "mock";
    const provider = createDataProvider();
    assert.equal(provider.kind, "mock");
  });

  it("进程内 Provider 覆盖优先于环境变量", () => {
    process.env.DATA_PROVIDER = "mcp";
    setDataProviderRuntimeOverride("mock");
    assert.equal(resolveActiveDataProviderKind(), "mock");
    assert.equal(loadProviderRuntimeConfig().dataProvider, "mock");
    const provider = createDataProvider();
    assert.equal(provider.kind, "mock");
    setDataProviderRuntimeOverride(null);
    assert.equal(loadProviderRuntimeConfig().dataProvider, "mcp");
  });

  it("未配置时默认 mcp", () => {
    const saved = process.env.DATA_PROVIDER;
    delete process.env.DATA_PROVIDER;
    assert.equal(resolveDataProviderKind(), "mcp");
    if (saved !== undefined) {
      process.env.DATA_PROVIDER = saved;
    }
  });

  it("MCP 失败且未开启 fallback 时抛错", async () => {
    process.env.DATA_PROVIDER = "mcp";
    process.env.MCP_TRANSPORT = "stdio";
    process.env.MCP_SERVER_COMMAND = "node";
    process.env.MCP_SERVER_ARGS = "--version";
    process.env.MCP_FALLBACK_TO_MOCK = "0";
    resetDataProviderCache();
    await assert.rejects(() => loadRegistryWithProvider());
  });

  it("显式 MCP_FALLBACK_TO_MOCK=1 时降级并标记 degraded", async () => {
    process.env.DATA_PROVIDER = "mcp";
    process.env.MCP_TRANSPORT = "stdio";
    process.env.MCP_SERVER_COMMAND = "node";
    process.env.MCP_SERVER_ARGS = "--version";
    process.env.MCP_FALLBACK_TO_MOCK = "1";
    resetDataProviderCache();
    const result = await loadRegistryWithProvider();
    assert.equal(result.meta.effectiveProvider, "mock");
    assert.equal(result.meta.degraded, true);
  });
});