import type { Feature, LineString, Point, Position } from "geojson";
import { notifyDataSourcesChanged } from "@/data/dataSources";
import { satelliteMapData } from "@/data/mockData";
import { simulationMapView, simulationState } from "@/data/simulationState";

/**
 * 将仿真时间（毫秒）映射为 [0, 1] 进度。
 *
 * @param currentTime - 当前仿真时刻（毫秒）
 * @returns 钳制在 [0, 1] 的进度
 */
export function simulationProgress(currentTime: number): number {
  const span = simulationState.endTime - simulationState.startTime;
  if (span <= 0) return 0;
  const raw = (currentTime - simulationState.startTime) / span;
  return Math.min(1, Math.max(0, raw));
}

/**
 * 沿折线按进度插值坐标。
 *
 * @param coordinates - LineString 顶点
 * @param fraction - 0~1 进度
 * @returns 插值后的 [lng, lat]
 */
export function interpolateAlongLine(
  coordinates: Position[],
  fraction: number,
): Position {
  if (coordinates.length === 0) return [0, 0];
  if (coordinates.length === 1 || fraction <= 0) return [...coordinates[0]];
  if (fraction >= 1) return [...coordinates[coordinates.length - 1]];

  const totalSegments = coordinates.length - 1;
  const scaled = fraction * totalSegments;
  const segmentIndex = Math.min(totalSegments - 1, Math.floor(scaled));
  const localT = scaled - segmentIndex;
  const a = coordinates[segmentIndex];
  const b = coordinates[segmentIndex + 1];
  return [
    a[0] + (b[0] - a[0]) * localT,
    a[1] + (b[1] - a[1]) * localT,
  ];
}

/**
 * 截取轨迹至当前进度（含插值终点）。
 *
 * @param coordinates - 完整轨迹顶点
 * @param fraction - 进度
 * @returns 已运行部分的坐标序列
 */
export function truncateTrackCoordinates(
  coordinates: Position[],
  fraction: number,
): Position[] {
  if (coordinates.length === 0) return [];
  if (fraction <= 0) return [interpolateAlongLine(coordinates, 0)];
  if (fraction >= 1) return coordinates.map((c) => [...c] as Position);

  const totalSegments = coordinates.length - 1;
  const scaled = fraction * totalSegments;
  const segmentIndex = Math.min(totalSegments - 1, Math.floor(scaled));
  const head = coordinates.slice(0, segmentIndex + 1).map((c) => [...c] as Position);
  const tail = interpolateAlongLine(coordinates, fraction);
  const last = head[head.length - 1];
  if (!last || last[0] !== tail[0] || last[1] !== tail[1]) {
    head.push(tail);
  }
  return head;
}

/**
 * 根据 simulationState.currentTime 刷新 simulationMapView（Mock 轨迹时间序列，非 SGP4）。
 */
export function refreshSimulationMapView(): void {
  const fraction = simulationProgress(simulationState.currentTime);
  const basePoints = satelliteMapData.featureCollection.features as Feature[];
  const baseTracks = satelliteMapData.trackCollection.features as Feature[];

  const pointBySatelliteId = new Map<string, Feature<Point>>();
  for (const feature of basePoints) {
    const props = feature.properties as Record<string, unknown> | null;
    if (props?.kind === "satellite" && typeof props.id === "string") {
      pointBySatelliteId.set(props.id, feature as Feature<Point>);
    }
  }

  const nextPoints: Feature[] = [];
  for (const feature of basePoints) {
    const props = feature.properties as Record<string, unknown> | null;
    if (props?.kind === "ground-station") {
      nextPoints.push(JSON.parse(JSON.stringify(feature)) as Feature);
    }
  }

  const nextTracks: Feature[] = [];

  for (const trackFeature of baseTracks) {
    const geom = trackFeature.geometry as LineString;
    const props = trackFeature.properties as Record<string, unknown> | null;
    const satelliteId =
      typeof props?.id === "string" ? props.id : trackFeature.id?.toString() ?? "";

    const coords = geom.coordinates;
    const position = interpolateAlongLine(coords, fraction);
    const truncated = truncateTrackCoordinates(coords, fraction);
    const template = pointBySatelliteId.get(satelliteId);

    if (template) {
      const moving: Feature<Point> = JSON.parse(JSON.stringify(template)) as Feature<Point>;
      moving.geometry = { type: "Point", coordinates: position };
      nextPoints.push(moving);
    }

    const movingTrack: Feature = JSON.parse(JSON.stringify(trackFeature)) as Feature;
    movingTrack.geometry = { type: "LineString", coordinates: truncated };
    nextTracks.push(movingTrack);
  }

  simulationMapView.featureCollection = {
    type: "FeatureCollection",
    features: nextPoints,
  };
  simulationMapView.trackCollection = {
    type: "FeatureCollection",
    features: nextTracks,
  };
}

/**
 * 更新仿真时刻并重绘地图视图（触发 BindingEngine 修订号）。
 *
 * @param timeMs - 新的 currentTime（毫秒）
 */
export function seekSimulationTime(timeMs: number): void {
  const clamped = Math.min(
    simulationState.endTime,
    Math.max(simulationState.startTime, timeMs),
  );
  simulationState.currentTime = clamped;
  refreshSimulationMapView();
  notifyDataSourcesChanged();
}