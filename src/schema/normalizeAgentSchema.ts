import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/** 时间轴类组件：Agent 常用别名 → Manifest 标准 prop 名 */
const TIMELINE_BINDING_ALIASES: Record<string, string> = {
  min: "startTime",
  max: "endTime",
  value: "currentTime",
  current: "currentTime",
  playing: "isPlaying",
  speed: "playbackSpeed",
};

const TIMELINE_TYPES = new Set(["time-slider", "simulation-timeline"]);

/**
 * 对单组件移除 props 与 bindings 的重复键（保留 bindings）。
 *
 * @param comp - Schema 组件
 * @returns 是否发生修改
 */
function stripDuplicateBindingProps(comp: UISchemaComponent): boolean {
  if (!comp.bindings) return false;
  let changed = false;
  for (const key of Object.keys(comp.bindings)) {
    if (key in comp.props) {
      delete comp.props[key];
      changed = true;
    }
  }
  return changed;
}

/**
 * 将时间轴 bindings 的别名键规范为标准 prop（按 type 保留 time-slider 的 min/max 命名）。
 *
 * @param comp - Schema 组件
 */
function normalizeTimelineBindings(comp: UISchemaComponent): void {
  if (!TIMELINE_TYPES.has(comp.type) || !comp.bindings) return;

  const next: UISchemaComponent["bindings"] = {};

  for (const [key, ref] of Object.entries(comp.bindings)) {
    if (comp.type === "time-slider") {
      next[key] = ref;
      continue;
    }
    const canonical = TIMELINE_BINDING_ALIASES[key] ?? key;
    next[canonical] = ref;
  }

  comp.bindings = next;
}

/**
 * 动态场景：若页面含时间轴，Map2D 的 geojson/tracks 应绑定 simulationMapView。
 *
 * @param schema - UI Schema
 */
function ensureDynamicMapBindings(schema: UISchema): void {
  const hasTimeline = schema.components.some((c) => TIMELINE_TYPES.has(c.type));
  if (!hasTimeline) return;

  for (const comp of schema.components) {
    if (comp.type !== "map-2d") continue;
    if (!comp.bindings) comp.bindings = {};
    const geo = comp.bindings.geojson;
    const tracks = comp.bindings.tracks;
    if (geo?.source === "satelliteMapData") {
      comp.bindings.geojson = {
        source: "simulationMapView",
        path: "featureCollection",
      };
    }
    if (tracks?.source === "satelliteMapData") {
      comp.bindings.tracks = {
        source: "simulationMapView",
        path: "trackCollection",
      };
    }
    if (comp.props.showSatelliteTracks !== true) {
      comp.props.showSatelliteTracks = true;
    }
  }
}

/**
 * 规范化 Agent 输出的 UI Schema（就地修改副本）。
 *
 * @param raw - 解析后的 Schema 对象
 * @returns 规范化后的 Schema（新对象）
 */
export function normalizeAgentUiSchema(raw: UISchema): UISchema {
  const schema = JSON.parse(JSON.stringify(raw)) as UISchema;

  for (const comp of schema.components) {
    stripDuplicateBindingProps(comp);
    normalizeTimelineBindings(comp);
  }

  ensureDynamicMapBindings(schema);
  return schema;
}