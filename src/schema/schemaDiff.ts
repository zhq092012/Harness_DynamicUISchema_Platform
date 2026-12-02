import { pickBarChartTargetIds } from "@/schema/schemaBarChartTargets";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/** 增量修改对比结果。 */
export interface SchemaDiffResult {
  /** 是否允许提交 */
  ok: boolean;
  /** 拒绝原因；通过时为空 */
  errors: string[];
}

/**
 * 稳定序列化，避免键顺序造成误判。
 *
 * @param value - 任意 JSON 值
 */
function stable(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

/**
 * 递归按键名排序。
 *
 * @param value - 任意 JSON 值
 */
function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortValue(record[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * 判断用户是否要求把柱状图改成横向，并保持其余内容不变。
 *
 * @param message - 用户原文
 */
export function isHorizontalBarRequest(message: string): boolean {
  return /横向/.test(message) && /柱状图/.test(message) && /保持不变|其他组件/.test(message);
}

/**
 * 在增量修改「类型柱状图改横向」时，选出应修改的 bar-chart 组件 id。
 *
 * @param schema - 当前页面
 */
export function pickBarChartIdsForHorizontalRequest(schema: UISchema): string[] {
  const pick = pickBarChartTargetIds(schema);
  return pick.ok ? pick.ids : [];
}

/**
 * 判断用户是否要求把柱状图改回竖向/纵向。
 *
 * @param message - 用户原文
 */
export function isVerticalBarRequest(message: string): boolean {
  if (!/柱状图|柱图/.test(message)) {
    return false;
  }
  if (isHorizontalBarRequest(message)) {
    return false;
  }
  const vertical =
    /(竖向|纵向|垂直)/.test(message) ||
    (/改回|恢复|默认/.test(message) && /(排列|方向|柱状图|柱图)/.test(message));
  return vertical;
}

/** 任意柱状图方向修改（横/竖），用于工具调用诊断。 */
export function isBarOrientationRequest(message: string): boolean {
  return isHorizontalBarRequest(message) || isVerticalBarRequest(message);
}

/**
 * 判断用户是否要求删除饼图并保留其余组件。
 *
 * @param message - 用户原文
 */
export function isDeletePieRequest(message: string): boolean {
  return /删除|去掉|移除/.test(message) && /饼图/.test(message) && /保留|其他/.test(message);
}

/**
 * 用户要求重新增加饼图并恢复与表格的筛选联动。
 *
 * @param message - 用户原文
 */
export function isRestorePieRequest(message: string): boolean {
  return (
    /(增加|添加|恢复|重新加入|重新增加)/.test(message) &&
    /饼图/.test(message) &&
    /(表格|联动|筛选)/.test(message)
  );
}

/**
 * 比较除 orientation 以外的柱状图字段，并校验目标 orientation。
 *
 * @param previous - 修改前组件
 * @param next - 修改后组件
 * @param expectedOrientation - 期望方向
 * @param errors - 错误列表
 */
function assertBarOrientationChanged(
  previous: UISchemaComponent,
  next: UISchemaComponent,
  expectedOrientation: "vertical" | "horizontal",
  errors: string[],
): void {
  if (next.type !== previous.type) {
    errors.push(`组件 ${previous.id} 的 type 被改成 ${next.type}`);
  }
  const previousProps = { ...previous.props };
  const nextProps = { ...next.props };
  delete previousProps.orientation;
  delete nextProps.orientation;
  if (stable(previousProps) !== stable(nextProps)) {
    errors.push(`组件 ${previous.id} 除 orientation 外的 props 发生了变化`);
  }
  const actual = next.props.orientation ?? "vertical";
  if (actual !== expectedOrientation) {
    errors.push(`组件 ${previous.id} 的 orientation 不是 ${expectedOrientation}`);
  }
  if (stable(previous.bindings ?? {}) !== stable(next.bindings ?? {})) {
    errors.push(`组件 ${previous.id} 的 bindings 发生了变化`);
  }
  if (stable(previous.events ?? {}) !== stable(next.events ?? {})) {
    errors.push(`组件 ${previous.id} 的 events 发生了变化`);
  }
}

/**
 * 要求两个组件的类型、属性和交互完全一致。
 *
 * @param previous - 修改前组件
 * @param next - 修改后组件
 * @param errors - 错误列表
 */
function assertComponentUnchanged(
  previous: UISchemaComponent,
  next: UISchemaComponent,
  errors: string[],
): void {
  if (next.type !== previous.type) {
    errors.push(`组件 ${previous.id} 的 type 从 ${previous.type} 变成 ${next.type}`);
  }
  if (stable(previous.props) !== stable(next.props)) {
    errors.push(`组件 ${previous.id} 的 props 发生了变化`);
  }
  if (stable(previous.bindings ?? {}) !== stable(next.bindings ?? {})) {
    errors.push(`组件 ${previous.id} 的 bindings 发生了变化`);
  }
  if (stable(previous.events ?? {}) !== stable(next.events ?? {})) {
    errors.push(`组件 ${previous.id} 的 events 发生了变化`);
  }
}

/**
 * 按 id 查找组件。
 *
 * @param schema - UI Schema
 * @param id - 组件 id
 */
function findComponent(schema: UISchema, id: string): UISchemaComponent | undefined {
  return schema.components.find((component) => component.id === id);
}

/**
 * 柱状图仅改 orientation、其余组件不变的通用 diff。
 *
 * @param previous - 基准页
 * @param next - 修改后
 * @param expectedOrientation - 目标方向
 */
function assertBarOrientationEdit(
  previous: UISchema,
  next: UISchema,
  expectedOrientation: "vertical" | "horizontal",
): SchemaDiffResult {
  const errors: string[] = [];
  const pick = pickBarChartTargetIds(previous);
  if (!pick.ok) {
    return { ok: false, errors: pick.errors };
  }
  const changingIds = new Set(pick.ids);

  if (next.components.length !== previous.components.length) {
    errors.push(
      `组件数量从 ${previous.components.length} 变成 ${next.components.length}`,
    );
  }

  for (const component of previous.components) {
    const updated = findComponent(next, component.id);
    if (!updated) {
      errors.push(`组件 ${component.id} 被意外删除`);
      continue;
    }
    if (changingIds.has(component.id)) {
      assertBarOrientationChanged(component, updated, expectedOrientation, errors);
    } else {
      assertComponentUnchanged(component, updated, errors);
    }
  }

  for (const component of next.components) {
    if (!findComponent(previous, component.id)) {
      errors.push(`出现了原来没有的组件 ${component.id}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

/** 校验柱状图改横向，其余不变。 */
function assertHorizontalBar(previous: UISchema, next: UISchema): SchemaDiffResult {
  return assertBarOrientationEdit(previous, next, "horizontal");
}

/** 校验柱状图改竖向，其余不变。 */
function assertVerticalBar(previous: UISchema, next: UISchema): SchemaDiffResult {
  return assertBarOrientationEdit(previous, next, "vertical");
}

/**
 * 校验“删除饼图，其余组件保持原样”。
 *
 * @param previous - 当前页面
 * @param next - Agent 返回
 */
function assertDeletePie(previous: UISchema, next: UISchema): SchemaDiffResult {
  const errors: string[] = [];
  const pies = previous.components.filter((component) => component.type === "pie-chart");
  if (pies.length === 0) {
    return { ok: false, errors: ["当前页面没有饼图"] };
  }
  const removedIds = new Set(pies.map((component) => component.id));
  for (const id of removedIds) {
    if (findComponent(next, id)) {
      errors.push(`饼图 ${id} 没有被删除`);
    }
  }

  const kept = previous.components.filter((component) => !removedIds.has(component.id));
  if (next.components.length !== kept.length) {
    errors.push(`删除饼图后组件数量应为 ${kept.length}，实际是 ${next.components.length}`);
  }
  for (const component of kept) {
    const updated = findComponent(next, component.id);
    if (!updated) {
      errors.push(`组件 ${component.id} 被意外删除`);
      continue;
    }
    assertComponentUnchanged(component, updated, errors);
  }
  for (const component of next.components) {
    if (removedIds.has(component.id)) continue;
    if (!findComponent(previous, component.id)) {
      errors.push(`出现了原来没有的组件 ${component.id}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 校验「重新增加饼图，其余组件不变，且仅新增一个饼图」。
 *
 * @param previous - 当前页面
 * @param next - Agent 返回
 */
function assertRestorePie(previous: UISchema, next: UISchema): SchemaDiffResult {
  const errors: string[] = [];
  if (previous.components.some((component) => component.type === "pie-chart")) {
    return { ok: false, errors: ["当前页面已有饼图，无需重新增加"] };
  }

  const pies = next.components.filter((component) => component.type === "pie-chart");
  if (pies.length !== 1) {
    errors.push(`应恰好新增 1 个饼图组件，实际为 ${pies.length}`);
  }

  const allowedNewIds = new Set(pies.map((component) => component.id));
  for (const component of next.components) {
    if (findComponent(previous, component.id)) {
      continue;
    }
    if (!allowedNewIds.has(component.id)) {
      errors.push(`出现了不该新增的组件 ${component.id}`);
    }
  }

  if (next.components.length !== previous.components.length + 1) {
    errors.push(
      `增加饼图后组件数量应为 ${previous.components.length + 1}，实际是 ${next.components.length}`,
    );
  }

  for (const component of previous.components) {
    const updated = findComponent(next, component.id);
    if (!updated) {
      errors.push(`组件 ${component.id} 被意外删除`);
      continue;
    }
    assertComponentUnchanged(component, updated, errors);
  }

  const pie = pies[0];
  if (pie) {
    const click = pie.events?.["segment-click"];
    if (!click || click.action !== "setSatelliteTypeFilter") {
      errors.push("饼图须配置 segment-click → setSatelliteTypeFilter 以联动表格筛选");
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * 按用户原话对比修改前后的 Schema。无法识别的修改不额外拦截。
 *
 * @param previous - 当前已生效 Schema
 * @param next - Agent 返回并通过结构校验的 Schema
 * @param userMessage - 本轮用户输入
 */
export function validateIncrementalEdit(
  previous: UISchema,
  next: UISchema,
  userMessage: string,
): SchemaDiffResult {
  if (isHorizontalBarRequest(userMessage)) {
    return assertHorizontalBar(previous, next);
  }
  if (isVerticalBarRequest(userMessage)) {
    return assertVerticalBar(previous, next);
  }
  if (isDeletePieRequest(userMessage)) {
    return assertDeletePie(previous, next);
  }
  if (isRestorePieRequest(userMessage)) {
    return assertRestorePie(previous, next);
  }
  return { ok: true, errors: [] };
}
