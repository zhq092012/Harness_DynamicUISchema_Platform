import type { FeatureCollection } from "geojson";
import { reactive } from "vue";

/**
 * 仿真时间轴共享状态（BindingEngine 可读，ActionRegistry 可写）。
 * 时间单位为毫秒，相对 Mock 场景起点。
 */
export const simulationState = reactive({
  /** 仿真起点（毫秒） */
  startTime: 0,
  /** 仿真终点（毫秒） */
  endTime: 60_000,
  /** 当前仿真时刻（毫秒） */
  currentTime: 0,
  /** 是否正在自动推进 */
  isPlaying: false,
  /** 播放倍速（1 为实时 Mock 步进） */
  playbackSpeed: 1,
});

/**
 * 时间驱动下的地图 GeoJSON 视图（动态场景 Map2D 绑定此源，而非静态 satelliteMapData）。
 */
export const simulationMapView = reactive({
  featureCollection: {
    type: "FeatureCollection",
    features: [],
  } as FeatureCollection,
  trackCollection: {
    type: "FeatureCollection",
    features: [],
  } as FeatureCollection,
});