import { z } from "zod";
import { getDataSource } from "@/data/dataSources";
import { getActionManifest, registeredActionNames } from "@/manifests/actionCatalog";
import { componentCatalog } from "@/manifests/componentCatalog";
import {
  getBindablePathsForSource,
  isDeclaredDataSourcePath,
  isRegisteredDataSource,
} from "@/manifests/dataSourceCatalog";
import { readDataPath } from "@/runtime/readDataPath";
import { ALLOWED_EVENT_ARG_REFS } from "@/runtime/EventEngine";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/**
 * UI Schema 语义校验结果。
 */
export interface SchemaSemanticValidationResult {
  success: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * 校验组件属性。
 *
 * @param comp - Schema 组件
 * @param manifest - 组件 Manifest
 * @param errors - 错误列表
 */
function validateProps(
  comp: UISchemaComponent,
  manifest: (typeof componentCatalog)[string],
  errors: string[],
): void {
  for (const key of Object.keys(comp.props)) {
    const propDef = manifest.props[key];
    if (!propDef) {
      errors.push(
        `组件 ${comp.id} (${comp.type}): props."${key}" 不是合法 Prop，参见组件 Manifest`,
      );
      continue;
    }
    if (propDef.enum && propDef.enum.length > 0) {
      const value = comp.props[key];
      if (typeof value !== "string" || !propDef.enum.includes(value)) {
        errors.push(
          `组件 ${comp.id} (${comp.type}): props."${key}" 只能是 ${propDef.enum.join(" 或 ")}`,
        );
      }
    }
  }

  for (const [propName, propDef] of Object.entries(manifest.props)) {
    if (propDef.required && propDef.bindable) {
      const bound = comp.bindings?.[propName];
      if (!bound && !(propName in comp.props)) {
        errors.push(
          `组件 ${comp.id}: 必填且可绑定 Prop "${propName}" 需在 bindings 或 props 中提供`,
        );
      }
    } else if (propDef.required && !propDef.bindable) {
      if (!(propName in comp.props)) {
        errors.push(`组件 ${comp.id}: 缺少必填 Prop "${propName}"`);
      }
    }
  }
}

/**
 * 校验绑定引用。
 *
 * @param comp - Schema 组件
 * @param errors - 错误列表
 */
function validateBindings(comp: UISchemaComponent, errors: string[]): void {
  const manifest = componentCatalog[comp.type];
  if (!manifest || !comp.bindings) return;

  for (const [propKey, binding] of Object.entries(comp.bindings)) {
    const propManifest = manifest.props[propKey];
    if (!propManifest) {
      errors.push(
        `组件 ${comp.id}: bindings."${propKey}" 不是合法 Prop（metric-card 用 value 而非 data；data-table 用 selectedRowId 而非 selectedRow）`,
      );
      continue;
    }
    if (!propManifest.bindable) {
      errors.push(`组件 ${comp.id}: Prop "${propKey}" 不允许通过 bindings 绑定，应放在 props`);
      continue;
    }
    if (!isRegisteredDataSource(binding.source)) {
      errors.push(
        `组件 ${comp.id}: 数据源 "${binding.source}" 不存在（合法名称见 GET /api/harness/data-sources）`,
      );
      continue;
    }
    if (!isDeclaredDataSourcePath(binding.source, binding.path)) {
      const allowed = getBindablePathsForSource(binding.source).join(", ");
      errors.push(
        `组件 ${comp.id}: ${binding.source}.${binding.path} 不是合法 path（可选: ${allowed || "无"}）`,
      );
      continue;
    }

    const root = getDataSource(binding.source);
    if (!root) {
      errors.push(
        `组件 ${comp.id}: 数据源 "${binding.source}" 未在运行时注册（请检查 src/data/dataSources.ts 是否包含该 source）`,
      );
      continue;
    }

    const read = readDataPath(root, binding.path);
    if (!read.ok) {
      errors.push(`组件 ${comp.id}: 无法读取 ${binding.source}.${binding.path}: ${read.error}`);
    }
  }
}

/**
 * 校验事件引用。
 *
 * @param comp - Schema 组件
 * @param errors - 错误列表
 */
function validateEventRefs(
  comp: UISchemaComponent,
  errors: string[],
): void {
  const manifest = componentCatalog[comp.type];
  if (!manifest?.events || !comp.events) return;

  for (const [eventName, eventCfg] of Object.entries(comp.events)) {
    if (!manifest.events[eventName]) {
      errors.push(`组件 ${comp.id}: 事件 "${eventName}" 未在组件 Manifest 中声明`);
      continue;
    }
    if (!registeredActionNames.has(eventCfg.action)) {
      errors.push(`组件 ${comp.id}: Action "${eventCfg.action}" 未注册`);
      continue;
    }

    const actionManifest = getActionManifest(eventCfg.action);
    if (!actionManifest) continue;

    const args = eventCfg.args ?? {};
    for (const [paramKey, raw] of Object.entries(args)) {
      if (!(paramKey in actionManifest.params)) {
        errors.push(`组件 ${comp.id}: Action ${eventCfg.action} 不存在参数 "${paramKey}"`);
      }
      if (typeof raw === "string" && raw.startsWith("$event")) {
        if (!ALLOWED_EVENT_ARG_REFS.has(raw)) {
          errors.push(`组件 ${comp.id}: 不支持的事件参数引用 "${raw}"`);
        }
      }
    }

    for (const [paramKey, paramDef] of Object.entries(actionManifest.params)) {
      if (paramDef.required && !(paramKey in args)) {
        errors.push(
          `组件 ${comp.id}: 事件 ${eventName} 缺少 Action 必填参数 "${paramKey}"`,
        );
      }
    }
  }
}

/**
 * 校验 line-chart 的 series 配置。
 *
 * @param comp - Schema 组件
 * @param errors - 错误列表
 */
function validateLineChartSeries(comp: UISchemaComponent, errors: string[]): void {
  if (comp.type !== "line-chart") return;
  const series = comp.props.series;
  if (!Array.isArray(series)) {
    errors.push(`组件 ${comp.id}: series 必须为数组`);
    return;
  }
  if (series.length < 1) {
    errors.push(`组件 ${comp.id}: series 至少包含一个系列`);
    return;
  }
  const seriesSchema = z.array(
    z.object({
      field: z.string().min(1),
      name: z.string().min(1),
    }),
  );
  const parsed = seriesSchema.safeParse(series);
  if (!parsed.success) {
    errors.push(`组件 ${comp.id}: series 须为 { field, name }[]`);
  }
}

/**
 * 校验数据表格列。
 *
 * @param comp - Schema 组件
 * @param errors - 错误列表
 */
function validateColumns(comp: UISchemaComponent, errors: string[]): void {
  if (comp.type !== "data-table") return;
  const columns = comp.props.columns;
  if (!Array.isArray(columns)) {
    errors.push(`组件 ${comp.id}: columns 必须为数组`);
    return;
  }
  const columnSchema = z.array(
    z.object({
      field: z.string().min(1),
      label: z.string().min(1),
    }),
  );
  const parsed = columnSchema.safeParse(columns);
  if (!parsed.success) {
    errors.push(`组件 ${comp.id}: columns 须为 { field, label }[]`);
  }
}

/**
 * 对单个组件做完整 Manifest 语义校验。
 *
 * @param comp - Schema 组件实例
 * @returns 该组件的错误列表；无错误时为空数组
 */
export function validateComponentSemantics(comp: UISchemaComponent): string[] {
  const errors: string[] = [];
  const manifest = componentCatalog[comp.type];
  if (!manifest) {
    errors.push(`组件 ${comp.id}: type "${comp.type}" 未在 ComponentRegistry / Manifest 注册`);
    return errors;
  }

  // 校验组件属性
  validateProps(comp, manifest, errors);
  // 校验绑定引用
  validateBindings(comp, errors);
  // 校验事件引用
  validateEventRefs(comp, errors);
  // 校验数据表格列
  validateColumns(comp, errors);
  // 校验折线图系列
  validateLineChartSeries(comp, errors);
  // 返回错误列表
  return errors;
}

/**
 * 按组件 id 收集语义错误。
 *
 * @param schema - UI Schema
 * @returns 组件 id → 错误列表
 */
export function collectSemanticsErrorsByComponent(
  schema: UISchema,
): Record<string, string[]> {
  const byId: Record<string, string[]> = {};
  for (const comp of schema.components) {
    const errors = validateComponentSemantics(comp);
    if (errors.length > 0) {
      byId[comp.id] = errors;
    }
  }
  return byId;
}

/**
 * 在 Zod 结构校验之后，进行契约一致性语义校验。
 */
export function validateUISchemaSemantics(schema: UISchema): SchemaSemanticValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const comp of schema.components) {
    errors.push(...validateComponentSemantics(comp));
  }

  return {
    success: errors.length === 0,
    errors,
    warnings,
  };
}