/**
 * 将服务端下发的快照写入现有 reactive DataSource。
 */
import type { SatelliteRegistrySnapshot } from "../../shared/data/satelliteProviderTypes.ts";
import {
  satelliteInventory,
  satelliteMapData,
  satelliteOverview,
  satelliteTopologyGraph,
  satelliteTrend,
  satelliteTypeStats,
} from "@/data/mockData";
import { simulationState } from "@/data/simulationState";
import { refreshSimulationMapView } from "@/services/satelliteSimulationEngine";

/**
 * 深拷贝 GeoJSON / 图谱对象写入 reactive 容器。
 *
 * @param target - 目标对象
 * @param source - 源快照字段
 */
function assignGeoSnapshot(
  target: { featureCollection: unknown; trackCollection: unknown; regionCollection?: unknown },
  source: {
    featureCollection: Record<string, unknown>;
    trackCollection: Record<string, unknown>;
    regionCollection: Record<string, unknown>;
  },
): void {
  target.featureCollection = JSON.parse(JSON.stringify(source.featureCollection));
  target.trackCollection = JSON.parse(JSON.stringify(source.trackCollection));
  if ("regionCollection" in target) {
    target.regionCollection = JSON.parse(JSON.stringify(source.regionCollection));
  }
}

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
    ...snapshot.satelliteInventory.rows.map((row) => {
      const copy = { ...row } as Record<string, unknown>;
      const displayStatus = copy.displayStatus;
      if (typeof displayStatus === "string" && displayStatus.trim()) {
        copy.status = displayStatus;
      }
      return copy as (typeof satelliteInventory.rows)[0];
    }),
  );

  if (snapshot.satelliteMapData) {
    assignGeoSnapshot(satelliteMapData, snapshot.satelliteMapData);
  }

  if (snapshot.satelliteTopologyGraph) {
    satelliteTopologyGraph.nodes.splice(
      0,
      satelliteTopologyGraph.nodes.length,
      ...snapshot.satelliteTopologyGraph.nodes.map(
        (node) => ({ ...node }) as (typeof satelliteTopologyGraph.nodes)[number],
      ),
    );
    satelliteTopologyGraph.edges.splice(
      0,
      satelliteTopologyGraph.edges.length,
      ...snapshot.satelliteTopologyGraph.edges.map(
        (edge) => ({ ...edge }) as (typeof satelliteTopologyGraph.edges)[number],
      ),
    );
  }

  if (snapshot.simulationScenarioDefaults) {
    const defaults = snapshot.simulationScenarioDefaults;
    simulationState.startTime = defaults.startTime;
    simulationState.endTime = defaults.endTime;
    simulationState.currentTime = defaults.startTime;
    simulationState.isPlaying = false;
    simulationState.playbackSpeed = defaults.defaultPlaybackSpeed;
    refreshSimulationMapView();
  }
}