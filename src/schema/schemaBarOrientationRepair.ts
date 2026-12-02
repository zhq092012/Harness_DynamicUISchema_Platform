import { pickBarChartTargetIds } from "@/schema/schemaBarChartTargets";
import { validateIncrementalEdit } from "@/schema/schemaDiff";
import type { UISchema } from "@/schema/uiSchema";

/**
 * 在基准页深拷贝上，仅把目标柱状图的 orientation 设为指定值。
 *
 * @param baseline - 基准页
 * @param orientation - vertical | horizontal
 */
export function applyBarOrientationOnBaseline(
  baseline: UISchema,
  orientation: "vertical" | "horizontal",
): { schema: UISchema | null; pickErrors: string[] } {
  const pick = pickBarChartTargetIds(baseline);
  if (!pick.ok) {
    return { schema: null, pickErrors: pick.errors };
  }

  const repaired = JSON.parse(JSON.stringify(baseline)) as UISchema;
  for (const id of pick.ids) {
    const component = repaired.components.find((item) => item.id === id);
    if (!component || component.type !== "bar-chart") {
      continue;
    }
    component.props = { ...component.props, orientation };
  }
  return { schema: repaired, pickErrors: [] };
}

/**
 * Agent 相对 baseline 多出来的组件 id（用于诊断）。
 *
 * @param baseline - 基准页
 * @param agentSchema - Agent 返回
 */
export function listUnauthorizedAgentComponentIds(
  baseline: UISchema,
  agentSchema: UISchema,
): string[] {
  const baseIds = new Set(baseline.components.map((component) => component.id));
  return agentSchema.components
    .filter((component) => !baseIds.has(component.id))
    .map((component) => component.id);
}

/**
 * 校验基准页方向修补是否满足增量规则。
 *
 * @param baseline - 基准
 * @param repaired - 修补结果
 * @param userMessage - 用户原文
 */
export function validateRepairedBarOrientation(
  baseline: UISchema,
  repaired: UISchema,
  userMessage: string,
): boolean {
  return validateIncrementalEdit(baseline, repaired, userMessage).ok;
}