import type { Feature, FeatureCollection, LineString, Position } from "geojson";
import { z } from "zod";

const coordinate = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const geoPosition = z.union([coordinate,
  z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90), z.number()]),
]).transform(([longitude, latitude]): [number, number] => [longitude, latitude]);
const line = z.array(geoPosition).min(2).max(4000);
const ring = line.refine(points => points.length >= 4 && points[0].every((value, i) => value === points.at(-1)?.[i]));
const lineGeometry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("LineString"), coordinates: line }),
  z.object({ type: z.literal("MultiLineString"), coordinates: z.array(line).min(1).max(40) }),
]);
const regionGeometry = z.union([lineGeometry,
  z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(30) }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(ring).min(1).max(30)).min(1).max(30) }),
]);
const time = z.union([z.number(), z.string().max(40)]);
const timeArrays = z.union([z.array(time).max(4000), z.array(z.array(time).max(4000)).max(40)]);
const properties = z.object({ name: z.string().max(160).optional(),
  times: timeArrays.optional(), coordTimes: timeArrays.optional(),
}).nullish();
const trackFeature = z.object({ type: z.literal("Feature"), geometry: lineGeometry, properties });
const regions = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({ type: z.literal("Feature"), geometry: regionGeometry,
    properties: z.object({ name: z.string().max(160).optional() }).nullish() })).max(40),
});
const input = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("points"), regions: regions.optional(),
    segments: z.array(z.object({ name: z.string().max(160).optional(),
      points: z.array(z.object({ coordinate, time })).min(2).max(4000),
    })).min(1).max(40) }),
  z.object({ mode: z.literal("geojson"), regions: regions.optional(),
    geojson: z.union([lineGeometry, trackFeature,
      z.object({ type: z.literal("FeatureCollection"), features: z.array(trackFeature).min(1).max(40) })]),
  }),
]);

export type MapReplayInput = z.infer<typeof input>;
export type ReplaySegment = { name: string; color: string; coordinates: Position[]; times: number[] };
const palette = ["#38bdf8", "#f97316", "#a78bfa", "#34d399", "#f472b6", "#facc15"];

export function parseMapReplay(value: unknown) {
  const parsed = input.safeParse(value);
  if (!parsed.success) return { error: "轨迹或区域格式无效，请检查坐标、线段和多边形闭合环。" } as const;
  const data = parsed.data;
  const raw = data.mode === "points" ? data.segments.map(segment => ({
    name: segment.name, coordinates: segment.points.map(point => point.coordinate), times: segment.points.map(point => point.time),
  })) : (() => {
    const geo = data.geojson;
    const features = geo.type === "FeatureCollection" ? geo.features : geo.type === "Feature" ? [geo] : [{ geometry: geo, properties: null }];
    return features.flatMap(({ geometry, properties: props }) => {
      const times = props?.times ?? props?.coordTimes;
      if (geometry.type === "LineString") return [{ name: props?.name, coordinates: geometry.coordinates, times }];
      return geometry.coordinates.map((coordinates, index) => ({
        name: props?.name ? `${props.name} · ${index + 1}` : undefined,
        coordinates,
        times: times === undefined ? undefined : Array.isArray(times[index]) ? times[index] as (number | string)[] : [],
      }));
    });
  })();
  if (raw.length > 40) return { error: "最多支持 40 段轨迹。" } as const;
  const segments: ReplaySegment[] = [];
  let cursor = 0;
  const hasTimes = raw.some(segment => segment.times !== undefined);
  for (const [index, segment] of raw.entries()) {
    const times = Array.isArray(segment.times)
      ? segment.times.map(value => typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN)
      : hasTimes ? [] : segment.coordinates.map((_, pointIndex) => cursor + pointIndex * 1000);
    if (times.length !== segment.coordinates.length || times.some((value, i) =>
      !Number.isFinite(value) || (i > 0 && value <= times[i - 1]))) {
      return { error: `第 ${index + 1} 段的时间必须与坐标一一对应并严格递增。GeoJSON 可全部省略时间以按顶点顺序播放。` } as const;
    }
    cursor = times[times.length - 1] + 1000;
    segments.push({ name: segment.name || `第 ${index + 1} 段`, color: palette[index] ?? `hsl(${(index * 137.508) % 360}, 80%, 56%)`,
      coordinates: segment.coordinates, times });
  }
  return { data, segments, hasTimes } as const;
}

export function replayTracks(segments: ReplaySegment[]): FeatureCollection<LineString> {
  return { type: "FeatureCollection", features: segments.map((segment, index): Feature<LineString> => ({
    type: "Feature", id: index, properties: { name: segment.name, segmentColor: segment.color },
    geometry: { type: "LineString", coordinates: segment.coordinates },
  })) };
}

export function replayPoint(segment: ReplaySegment, time: number): Position | undefined {
  const { times, coordinates } = segment;
  if (time < times[0] || time > times[times.length - 1]) return;
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (times[mid] <= time) low = mid;
    else high = mid;
  }
  const fraction = (time - times[low]) / (times[high] - times[low]);
  const [lon, lat] = coordinates[low];
  const [endLon, endLat] = coordinates[high];
  const delta = ((endLon - lon + 540) % 360) - 180;
  return [((lon + delta * fraction + 540) % 360) - 180, lat + (endLat - lat) * fraction];
}
