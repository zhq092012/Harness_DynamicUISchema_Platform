/**
 * BindingEngine：合并静态 props 与绑定值后的结果。
 */
import type { FeatureCollection } from "geojson";
import {
  cloneGraphViewDataSnapshot,
  normalizeGraphViewData,
} from "@/services/graphViewData";
import { computed, toRaw, type ComputedRef } from "vue";
import { getDataSource } from "@/data/dataSources";
import {
  getBindablePathsForSource,
  isDeclaredDataSourcePath,
  isRegisteredDataSource,
} from "@/manifests/dataSourceCatalog";
import { componentCatalog } from "@/manifests/componentCatalog";
import { getBindablePropsForType } from "@/registry";
import { summarizeSat001, traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { readDataPath } from "@/runtime/readDataPath";
import type { BindingReference, UISchemaComponent } from "@/schema/uiSchema";

export type { BindingReference };
export { readDataPath };

/**
 * 合并静态 props 与绑定值后的结果。
 */
export interface BoundPropsResult {
  /** 传给 Vue 组件的最终 props */
  props: Record<string, unknown>;
  /** 绑定解析错误（数据源缺失、path 无效、非法 prop 名等） */
  errors: string[];
}

/**
 * 建立对 GeoJSON Feature 列表的依赖（坐标、属性变更需触发 map-2d 重绑）。
 *
 * @param features - FeatureCollection.features
 */
function trackGeoJsonFeatures(features: unknown): void {
  if (!Array.isArray(features)) return;
  const length = features.length;
  void length;
  for (let i = 0; i < length; i++) {
    const feature = features[i];
    if (feature === null || typeof feature !== "object") continue;
    const fr = feature as Record<string, unknown>;
    void fr.id;
    void fr.type;
    const geometry = fr.geometry;
    if (geometry !== null && typeof geometry === "object") {
      const g = geometry as Record<string, unknown>;
      void g.type;
      const coordinates = g.coordinates;
      if (Array.isArray(coordinates)) {
        for (let c = 0; c < coordinates.length; c++) {
          void coordinates[c];
        }
      }
    }
    const properties = fr.properties;
    if (properties !== null && typeof properties === "object") {
      const pr = properties as Record<string, unknown>;
      for (const key of Object.keys(pr)) {
        void pr[key];
      }
    }
  }
}

/**
 * 在 computed 内访问绑定值，建立对数组/对象深层字段的依赖，便于 in-place 更新触发重渲染。
 *
 * @param value - 从 DataSource 读出的值
 */
function trackDeepReactive(value: unknown): unknown {
  if (Array.isArray(value)) {
    const length = value.length;
    void length;
    for (let i = 0; i < length; i++) {
      const item = value[i];
      if (item !== null && typeof item === "object") {
        const record = item as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          void record[key];
        }
      }
    }
    return value;
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      void record[key];
    }
    if (record.type === "FeatureCollection") {
      trackGeoJsonFeatures(record.features);
    }
  }

  return value;
}

/**
 * map-2d.geojson 每次绑定传递新快照，确保子组件与 MapLibre setData 感知变更。
 *
 * @param value - DataSource 读出的值
 */
function cloneFeatureCollectionSnapshot(
  propKey: string,
  value: unknown,
): FeatureCollection | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const fc = value as FeatureCollection;
  if (fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
    return undefined;
  }
  const raw = toRaw(fc) as FeatureCollection;
  const cloned = JSON.parse(JSON.stringify(raw)) as FeatureCollection;
  if (propKey === "geojson") {
    traceMapMockPipeline(4, "BindingEngine geojson 快照", {
      sat001: summarizeSat001(cloned),
      featureCount: cloned.features.length,
    });
  }
  if (propKey === "tracks") {
    traceMapMockPipeline(4, "BindingEngine tracks 快照", {
      featureCount: cloned.features.length,
    });
  }
  return cloned;
}

/**
 * map-2d.geojson / map-2d.tracks 每次绑定传递新快照，确保 MapLibre setData 感知变更。
 * graph-view 的 data 单独规范化为图谱结构；bar-chart / data-table 等仍保留数组/行对象。
 *
 * @param componentType - Schema 组件 type
 * @param propKey - 组件 Prop 名
 * @param value - DataSource 读出的值
 */
function cloneBoundValueForProps(
  componentType: string,
  propKey: string,
  value: unknown,
): unknown {
  if (propKey === "geojson" || propKey === "tracks" || propKey === "regions") {
    const cloned = cloneFeatureCollectionSnapshot(propKey, value);
    if (cloned) return cloned;
  }
  if (propKey === "data" && componentType === "graph-view") {
    const normalized = normalizeGraphViewData(value);
    return cloneGraphViewDataSnapshot(normalized);
  }
  return trackDeepReactive(value);
}

/**
 * 单次合并静态 props 与 bindings（在 computed 内调用以建立响应式依赖）。
 *
 * @param type - 组件 type
 * @param staticProps - Schema 中的静态 props
 * @param bindings - Schema 中的 bindings，可选
 */
export function mergeBoundProps(
  type: string,
  staticProps: Record<string, unknown>,
  bindings?: Record<string, BindingReference>,
): BoundPropsResult {
  const errors: string[] = [];
  const merged: Record<string, unknown> = { ...staticProps };
  const allowed = getBindablePropsForType(type);

  if (!bindings) {
    return { props: merged, errors };
  }

  const typeManifest = componentCatalog[type];

  for (const [propKey, binding] of Object.entries(bindings)) {
    if (!typeManifest?.props[propKey]) {
      errors.push(
        `绑定目标 "${propKey}" 不是组件 "${type}" 的合法 Prop（不存在于组件 Manifest）`,
      );
      continue;
    }
    if (!typeManifest.props[propKey].bindable) {
      errors.push(
        `Prop "${propKey}" 不可绑定，应写在 props 中（允许绑定: ${allowed.join(", ") || "无"}）`,
      );
      continue;
    }
    if (!allowed.includes(propKey)) {
      errors.push(
        `绑定目标 "${propKey}" 未在 Registry 注册为可绑定（允许: ${allowed.join(", ") || "无"}）`,
      );
      continue;
    }

    if (!isRegisteredDataSource(binding.source)) {
      errors.push(
        `数据源不存在: "${binding.source}"（参见 GET /api/harness/data-sources；勿用 satelliteTypeDistribution / satelliteList）`,
      );
      continue;
    }

    if (!isDeclaredDataSourcePath(binding.source, binding.path)) {
      const paths = getBindablePathsForSource(binding.source).join(", ");
      errors.push(`路径 "${binding.source}.${binding.path}" 非法（可选 path: ${paths}）`);
      continue;
    }

    const root = getDataSource(binding.source);
    if (!root) {
      errors.push(`数据源运行时未注册: "${binding.source}"`);
      continue;
    }

    const read = readDataPath(root, binding.path);
    if (!read.ok) {
      errors.push(`${binding.source}.${binding.path}: ${read.error}`);
      continue;
    }

    void trackDeepReactive(read.value);
    merged[propKey] = cloneBoundValueForProps(type, propKey, read.value);
  }

  return { props: merged, errors };
}

/**
 * 为单条 Schema 组件实例创建响应式「最终 props」计算属性。
 * 数据源变更时会自动重新计算，无需改写 Schema。
 *
 * @param instance - UI Schema 组件条目
 */
export function useBoundPropsForInstance(
  instance: UISchemaComponent,
): ComputedRef<BoundPropsResult> {
  return computed(() =>
    mergeBoundProps(
      instance.type,
      instance.props,
      instance.bindings as Record<string, BindingReference> | undefined,
    ),
  );
}