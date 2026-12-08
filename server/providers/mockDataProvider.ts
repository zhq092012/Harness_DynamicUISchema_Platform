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
  /** Provider 标识 */
  readonly kind = "mock" as const;
  /** 获取卫星列表 */
  async getSatelliteList(params?: SatelliteQuery): Promise<SatelliteListResult> {
    const base = cloneSnapshot(INITIAL_SATELLITE_REGISTRY_SNAPSHOT);
    // 获取卫星列表
    let items = [...base.satelliteInventory.rows];
    // 如果类型筛选，则过滤类型
    if (params?.type) {
      items = items.filter((row) => row.type === params.type);
    }
    // 如果状态筛选，则过滤状态
    if (params?.status) {
      items = items.filter((row) => row.status === params.status);
    }
    // 获取限制
    const limit =
      params?.limit && params.limit > 0 ? Math.min(params.limit, items.length) : items.length;
    // 获取切片
    const sliced = items.slice(0, limit);
    // 返回卫星列表
    return {
      total: base.satelliteInventory.rows.length,
      returned: sliced.length,
      items: sliced,
    };
  }

  /** 获取卫星详情 */
  async getSatelliteDetail(id: string): Promise<SatelliteDetail> {
    // 获取卫星列表
    const list = await this.getSatelliteList();
    const found = list.items.find((item) => item.id === id);
    if (!found) {
      throw new Error(`Mock Provider 未找到卫星: ${id}`);
    }
    return { ...found };
  }
  /** 获取卫星聚合指标 */
  async getSatelliteMetrics(_params?: MetricsQuery): Promise<SatelliteMetrics> {
    // 获取卫星聚合指标
    const base = cloneSnapshot(INITIAL_SATELLITE_REGISTRY_SNAPSHOT);
    // 返回卫星聚合指标
    return {
      overview: { ...base.satelliteOverview },
      typeStats: { rows: [...base.satelliteTypeStats.rows] },
      trend: { rows: [...base.satelliteTrend.rows] },
    };
  }

  /** 加载卫星业务快照 */
  async loadRegistrySnapshot(): Promise<SatelliteRegistrySnapshot> {
    // 返回卫星业务快照
    return cloneSnapshot(buildFullMockRegistrySnapshot());
  }
}