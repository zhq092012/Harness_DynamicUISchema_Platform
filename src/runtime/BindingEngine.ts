import { computed, type ComputedRef } from "vue";
import { getDataSource } from "@/data/dataSources";
import {
  getBindablePathsForSource,
  isDeclaredDataSourcePath,
  isRegisteredDataSource,
} from "@/manifests/dataSourceCatalog";
import { componentCatalog } from "@/manifests/componentCatalog";
import { getBindablePropsForType } from "@/registry";
import type { BindingReference, UISchemaComponent } from "@/schema/uiSchema";

export type { BindingReference };

/**
 * 合并静态 props 与绑定值后的结果。
 */
export interface BoundPropsResult {
  /** 传给 Vue 组件的最终 props */
  props: Record<string, unknown>;
  /** 绑定解析错误（数据源缺失、path 无效、非法 prop 名等） */
  errors: string[];
}

/** path 合法字符：简单点分路径，不用 eval */
const SAFE_PATH_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;

/**
 * 在非表达式前提下，按点分 path 读取对象字段。
 *
 * @param root - 数据源根对象（通常为 reactive）
 * @param path - 例如 `total` 或 `nested.count`
 */
export function readDataPath(
  root: unknown,
  path: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!path) {
    return { ok: false, error: "path 不能为空" };
  }
  if (!SAFE_PATH_PATTERN.test(path)) {
    return { ok: false, error: `path 格式非法: ${path}` };
  }

  const segments = path.split(".");
  let current: unknown = root;

  for (const segment of segments) {
    if (current === null || typeof current !== "object") {
      return { ok: false, error: `路径不存在: ${path}` };
    }
    const record = current as Record<string, unknown>;
    if (!(segment in record)) {
      return { ok: false, error: `路径不存在: ${path}（缺少 ${segment}）` };
    }
    current = record[segment];
  }

  return { ok: true, value: current };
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
  }

  return value;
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

    merged[propKey] = trackDeepReactive(read.value);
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