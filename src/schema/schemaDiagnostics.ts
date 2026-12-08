/**
 * Schema 诊断工具。
 */
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/** 组件 id 与 type 摘要 */
export interface ComponentSummary {
  /** 实例 id */
  id: string;
  /** 注册表 type */
  type: string;
}

/**
 * 列出 Schema 中各组件 id 与 type。
 *
 * @param schema - UI Schema
 */
export function summarizeComponents(schema: UISchema): ComponentSummary[] {
  return schema.components.map((component) => ({
    id: component.id,
    type: component.type,
  }));
}

/**
 * 收集 Schema 中出现的 bindings.source 去重列表。
 *
 * @param schema - UI Schema
 */
export function collectBindingSources(schema: UISchema): string[] {
  const sources = new Set<string>();
  for (const component of schema.components) {
    if (!component.bindings) continue;
    for (const binding of Object.values(component.bindings)) {
      sources.add(binding.source);
    }
  }
  return [...sources].sort();
}

/**
 * 稳定序列化组件（用于判断本轮是否修改）。
 *
 * @param component - 组件
 */
export function stableComponent(component: UISchemaComponent): string {
  return JSON.stringify({
    type: component.type,
    props: sortJson(component.props),
    bindings: component.bindings ? sortJson(component.bindings) : undefined,
    events: component.events ? sortJson(component.events) : undefined,
  });
}

/**
 * 递归排序对象键，保证稳定比较。
 *
 * @param value - JSON 值
 */
function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJson);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortJson(record[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * 对比前后 Schema，得到新增/删除/修改的组件 id。
 *
 * @param previous - 修改前
 * @param next - 修改后
 */
export function diffComponentIds(
  previous: UISchema,
  next: UISchema,
): { added: string[]; removed: string[]; changed: string[]; unchanged: string[] } {
  const prevMap = new Map(previous.components.map((component) => [component.id, component]));
  const nextMap = new Map(next.components.map((component) => [component.id, component]));

  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  const unchanged: string[] = [];

  for (const id of nextMap.keys()) {
    if (!prevMap.has(id)) {
      added.push(id);
    }
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      removed.push(id);
    }
  }
  for (const id of nextMap.keys()) {
    if (!prevMap.has(id)) continue;
    const before = prevMap.get(id)!;
    const after = nextMap.get(id)!;
    if (stableComponent(before) !== stableComponent(after)) {
      changed.push(id);
    } else {
      unchanged.push(id);
    }
  }

  return {
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
    unchanged: unchanged.sort(),
  };
}