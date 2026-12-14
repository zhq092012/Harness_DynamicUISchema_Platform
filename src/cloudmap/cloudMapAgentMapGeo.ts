/**
 * 从云图 Agent 编号列表条目中解析飞机位置/航向，并生成 Map2D 业务点与轨迹线。
 */
import { readCoordinatePairs } from "@/cloudmap/cloudMapTurnAdapter";
import type { CloudMapAnalysisGraphNode } from "@/cloudmap/cloudMapAnalysisGraph";
import type { Feature, FeatureCollection } from "geojson";

/** 单条轨迹/ADS-B 快照（仅使用回答里已写出的字段）。 */
export interface CloudMapAircraftSnapshot {
  /** 纬度。 */
  latitude: number;
  /** 经度。 */
  longitude: number;
  /** 航向（度）；未写出时为 null。 */
  heading: number | null;
  /** 速度；未写出时为 null。 */
  speed: number | null;
  /** 高度；未写出时为 null。 */
  altitude: number | null;
  /** 地图标注名：呼号 > 名称 > 识别码。 */
  label: string;
}

/** 按航向延伸的示意线段长度（近似经纬度度数，仅用于可视化）。 */
const HEADING_STUB_DEG = 0.12;

/**
 * @param raw - 条目原文
 * @param label - 字段标签（可含括号英文名）
 */
function readLabeledField(raw: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `\\*\\*${escaped}(?:\\([^)]+\\))?\\*\\*\\s*[：:]\\s*([^\\n]+)`,
    "i",
  );
  const match = raw.match(pattern);
  return match?.[1]?.trim() ?? null;
}

/**
 * @param text - 数字字符串
 */
function readOptionalNumber(text: string | null): number | null {
  if (text === null || text.trim() === "") {
    return null;
  }
  const value = Number(text.replace(/,/g, "").trim());
  return Number.isFinite(value) ? value : null;
}

/**
 * 从一条编号列表解析飞机快照；不是轨迹形态时返回 null。
 *
 * @param raw - geoSource / 单条全文
 */
export function readCloudMapAircraftSnapshot(raw: string): CloudMapAircraftSnapshot | null {
  let latitude: number | null = null;
  let longitude: number | null = null;
  const inline = raw.match(
    /(?:\*\*)?位置经纬度(?:\(position\))?(?:\*\*)?\s*[：:]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
  );
  if (inline) {
    latitude = Number(inline[1]);
    longitude = Number(inline[2]);
  }
  if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return null;
  }

  const callsign = readLabeledField(raw, "呼号");
  const icao = readLabeledField(raw, "识别码");
  const nameField = readLabeledField(raw, "名称");
  const label = callsign ?? nameField ?? icao ?? "飞机";

  return {
    latitude,
    longitude,
    heading: readOptionalNumber(readLabeledField(raw, "航向")),
    speed: readOptionalNumber(readLabeledField(raw, "速度")),
    altitude: readOptionalNumber(readLabeledField(raw, "高度")),
    label,
  };
}

/**
 * 沿航向画一小段示意线（仅有位置无历史航迹时）。
 *
 * @param lon - 经度
 * @param lat - 纬度
 * @param headingDeg - 航向
 */
export function buildHeadingStubLine(
  lon: number,
  lat: number,
  headingDeg: number,
): [number, number][] {
  if (!Number.isFinite(headingDeg)) {
    return [[lon, lat]];
  }
  const radians = (headingDeg * Math.PI) / 180;
  const latRad = (lat * Math.PI) / 180;
  const deltaLat = Math.cos(radians) * HEADING_STUB_DEG;
  const deltaLon = (Math.sin(radians) * HEADING_STUB_DEG) / Math.max(Math.cos(latRad), 0.05);
  return [
    [lon, lat],
    [lon + deltaLon, lat + deltaLat],
  ];
}

/**
 * 从分析图节点聚合地图点与轨迹。
 *
 * @param nodes - 结果图节点
 */
export function buildCloudMapAgentMapCollections(nodes: readonly CloudMapAnalysisGraphNode[]): {
  points: FeatureCollection;
  tracks: FeatureCollection;
} {
  const pointFeatures: Feature[] = [];
  const trackFeatures: Feature[] = [];

  for (const node of nodes) {
    const aircraft = readCloudMapAircraftSnapshot(node.geoSource);
    if (aircraft) {
      const featureId = `${node.id}@1`;
      const coordinates: [number, number] = [aircraft.longitude, aircraft.latitude];
      pointFeatures.push({
        type: "Feature",
        properties: {
          id: featureId,
          resultNodeId: node.id,
          name: aircraft.label,
          kind: "anomaly",
          marker: "aircraft",
          heading: aircraft.heading ?? 0,
          speed: aircraft.speed,
          altitude: aircraft.altitude,
        },
        geometry: { type: "Point", coordinates },
      });
      if (aircraft.heading !== null) {
        const line = buildHeadingStubLine(coordinates[0], coordinates[1], aircraft.heading);
        if (line.length >= 2) {
          trackFeatures.push({
            type: "Feature",
            properties: {
              id: `${node.id}@track`,
              name: aircraft.label,
              kind: "anomaly",
            },
            geometry: { type: "LineString", coordinates: line },
          });
        }
      }
      continue;
    }

    const pairs = readCoordinatePairs(node.geoSource);
    pairs.forEach((pair, index) => {
      const featureId = `${node.id}@${index + 1}`;
      pointFeatures.push({
        type: "Feature",
        properties: {
          id: featureId,
          resultNodeId: node.id,
          name: node.title,
          kind: "anomaly",
          marker: node.kind === "event" ? "event" : "event",
        },
        geometry: {
          type: "Point",
          coordinates: [pair.longitude, pair.latitude],
        },
      });
    });
  }

  return {
    points: { type: "FeatureCollection", features: pointFeatures },
    tracks: { type: "FeatureCollection", features: trackFeatures },
  };
}