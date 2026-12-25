import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MockDataProvider } from "../server/providers/mockDataProvider.ts";
import { INITIAL_SATELLITE_REGISTRY_SNAPSHOT } from "../shared/data/initialSatelliteRegistrySnapshot.ts";
import { loadRegistryWithProvider } from "../server/providers/loadRegistryWithProvider.ts";
import { resolveDataProviderKind } from "../server/providers/providerConfig.ts";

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

it("默认使用本地 Mock 快照并接受 DATA_PROVIDER=mock", async (t) => {
  const previous = process.env.DATA_PROVIDER;
  t.after(() => {
    if (previous === undefined) delete process.env.DATA_PROVIDER;
    else process.env.DATA_PROVIDER = previous;
  });
  delete process.env.DATA_PROVIDER;
  assert.equal(resolveDataProviderKind(), "mock");
  process.env.DATA_PROVIDER = "mock";
  const result = await loadRegistryWithProvider();
  assert.equal(result.meta.provider, "mock");
  assert.equal(result.meta.effectiveProvider, "mock");
  assert.ok(result.snapshot.satelliteInventory.rows.length > 0);
  process.env.DATA_PROVIDER = "mcp";
  await assert.rejects(() => loadRegistryWithProvider(), /仅支持 mock/);
});
