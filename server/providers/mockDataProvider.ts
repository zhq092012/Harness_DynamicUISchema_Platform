import { INITIAL_SATELLITE_REGISTRY_SNAPSHOT } from "../../shared/data/initialSatelliteRegistrySnapshot.ts";
import { buildFullMockRegistrySnapshot } from "../../shared/data/registrySpatialFixtures.ts";
import type {
  DataProvider,
  MetricsQuery,
  SatelliteDetail,
  SatelliteListResult,
  SatelliteMetrics,
  SatelliteQuery,
  SatelliteRegistrySnapshot,
} from "../../shared/data/satelliteProviderTypes.ts";

/**
 * 深拷贝快照，避免调用方修改静态基准数据。
 *
 * @param snapshot - 源快照
 */
function cloneSnapshot(snapshot: SatelliteRegistrySnapshot): SatelliteRegistrySnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as SatelliteRegistrySnapshot;
}

/**
 * 本地 Mock 数据 Provider：不连接 MCP，不访问网络。
 */
export class MockDataProvider implements DataProvider {
  readonly kind = "mock" as const;

  async getSatelliteList(params?: SatelliteQuery): Promise<SatelliteListResult> {
    const base = cloneSnapshot(INITIAL_SATELLITE_REGISTRY_SNAPSHOT);
    let items = [...base.satelliteInventory.rows];
    if (params?.type) {
      items = items.filter((row) => row.type === params.type);
    }
    if (params?.status) {
      items = items.filter((row) => row.status === params.status);
    }
    const limit =
      params?.limit && params.limit > 0 ? Math.min(params.limit, items.length) : items.length;
    const sliced = items.slice(0, limit);
    return {
      total: base.satelliteInventory.rows.length,
      returned: sliced.length,
      items: sliced,
    };
  }

  async getSatelliteDetail(id: string): Promise<SatelliteDetail> {
    const list = await this.getSatelliteList();
    const found = list.items.find((item) => item.id === id);
    if (!found) {
      throw new Error(`Mock Provider 未找到卫星: ${id}`);
    }
    return { ...found };
  }

  async getSatelliteMetrics(_params?: MetricsQuery): Promise<SatelliteMetrics> {
    const base = cloneSnapshot(INITIAL_SATELLITE_REGISTRY_SNAPSHOT);
    return {
      overview: { ...base.satelliteOverview },
      typeStats: { rows: [...base.satelliteTypeStats.rows] },
      trend: { rows: [...base.satelliteTrend.rows] },
    };
  }

  async loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot> {
    return cloneSnapshot(buildFullMockRegistrySnapshot());
  }
}