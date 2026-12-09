import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/**
 * 从 bindings 中选取用于生成 id 的 path（优先 value/data）。
 */
function pickBindingPathForId(bindings: Record<string, unknown> | undefined): string | undefined {
  if (!bindings) return undefined;
  for (const key of ["value", "data", "geojson", "tracks", "graph"] as const) {
    const ref = bindings[key];
    if (ref && typeof ref === "object" && "path" in ref) {
      const path = (ref as { path?: unknown }).path;
      if (typeof path === "string" && path.trim()) {
        return path.trim();
      }
    }
  }
  return undefined;
}

/**
 * 为缺少 id 的组件生成稳定且尽量可读的 id（同页内唯一）。
 */
function inferMissingComponentId(
  comp: Record<string, unknown>,
  index: number,
  usedIds: Set<string>,
): string {
  const type = typeof comp.type === "string" && comp.type.trim() ? comp.type.trim() : "component";
  const props =
    comp.props && typeof comp.props === "object"
      ? (comp.props as Record<string, unknown>)
      : undefined;
  const bindingPath = pickBindingPathForId(
    comp.bindings && typeof comp.bindings === "object"
      ? (comp.bindings as Record<string, unknown>)
      : undefined,
  );

  const candidates: string[] = [];
  if (bindingPath) {
    const pathSlug = bindingPath.replace(/\./g, "-").replace(/[^a-zA-Z0-9-]+/g, "");
    if (pathSlug) {
      candidates.push(`${type}-${pathSlug}`);
      if (type === "metric-card") {
        candidates.push(`metric-${pathSlug}`);
      }
    }
  }
  if (props && typeof props.title === "string" && props.title.trim()) {
    const ascii = props.title.match(/[a-zA-Z0-9]+/g)?.join("-")?.toLowerCase();
    if (ascii) {
      candidates.push(`${type}-${ascii}`);
    }
  }
  candidates.push(`${type}-${index}`);

  for (const candidate of candidates) {
    if (!usedIds.has(candidate)) {
      return candidate;
    }
  }
  let fallback = `${type}-${index}`;
  while (usedIds.has(fallback)) {
    fallback = `${type}-${index}-${usedIds.size}`;
  }
  return fallback;
}

/**
 * 修正 Agent 常见结构偏差（name→id、缺 id）后再进入 Zod。
 * 不掩盖非法 JSON；仅修复已知可安全推断的字段。
 *
 * @param json - JSON.parse 结果
 */
export function coerceRawAgentUiSchema(json: unknown): unknown {
  if (!json || typeof json !== "object" || !("components" in json)) {
    return json;
  }
  const root = json as Record<string, unknown>;
  const list = root.components;
  if (!Array.isArray(list)) {
    return json;
  }

  const usedIds = new Set<string>();
  const components = list.map((item, index) => {
    if (!item || typeof item !== "object") {
      return item;
    }
    const comp = { ...(item as Record<string, unknown>) };

    if (typeof comp.name === "string") {
      delete comp.name;
    }

    let id =
      typeof comp.id === "string" && comp.id.trim()
        ? comp.id.trim()
        : typeof comp.componentId === "string" && comp.componentId.trim()
          ? comp.componentId.trim()
          : "";

    if (!id) {
      id = inferMissingComponentId(comp, index, usedIds);
    }
    while (usedIds.has(id)) {
      id = `${id}-${index}`;
    }
    usedIds.add(id);
    comp.id = id;
    delete comp.componentId;

    return comp;
  });

  return { ...root, components };
}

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