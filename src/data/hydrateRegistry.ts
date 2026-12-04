import type { SatelliteRegistrySnapshot } from "../../shared/data/satelliteProviderTypes.ts";
import {
  satelliteInventory,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
} from "@/data/mockData";

/**
 * 将服务端下发的快照写入现有 reactive DataSource（不改变 Schema 绑定 path）。
 *
 * @param snapshot - /api/data/registry 返回的 snapshot
 */
export function hydrateRegistryFromSnapshot(snapshot: SatelliteRegistrySnapshot): void {
  satelliteOverview.total = snapshot.satelliteOverview.total;
  satelliteOverview.normal = snapshot.satelliteOverview.normal;
  satelliteOverview.abnormal = snapshot.satelliteOverview.abnormal;
  satelliteOverview.coverage = snapshot.satelliteOverview.coverage;

  satelliteTypeStats.rows.splice(
    0,
    satelliteTypeStats.rows.length,
    ...snapshot.satelliteTypeStats.rows.map((row) => ({ ...row })),
  );

  satelliteTrend.rows.splice(
    0,
    satelliteTrend.rows.length,
    ...snapshot.satelliteTrend.rows.map((row) => ({ ...row })),
  );

  satelliteInventory.rows.splice(
    0,
    satelliteInventory.rows.length,
    ...snapshot.satelliteInventory.rows.map((row) => ({ ...row })),
  );
}