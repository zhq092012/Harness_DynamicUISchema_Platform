import { isDeletePieRequest, validateIncrementalEdit } from "@/schema/schemaDiff";
import type { UISchema } from "@/schema/uiSchema";

/** 本地删除饼图修补结果。 */
export interface DeletePieRepairResult {
  /** 以基准页为准、仅移除 pie-chart 的 Schema */
  repaired: UISchema;
  /** 说明 Agent 整页输出被丢弃 */
  note: string;
}

/**
 * Agent 删增组件混乱但已不再包含 pie-chart 时，在基准页上本地删除全部饼图组件。
 *
 * @param baseline - 当前生效页面
 * @param agentSchema - Agent 结构校验通过的 Schema
 * @param userMessage - 用户自然语言
 */
export function tryRepairDeletePie(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): DeletePieRepairResult | null {
  if (!isDeletePieRequest(userMessage)) {
    return null;
  }

  const pies = baseline.components.filter((component) => component.type === "pie-chart");
  if (pies.length === 0) {
    return null;
  }

  if (agentSchema.components.some((component) => component.type === "pie-chart")) {
    return null;
  }

  const repaired: UISchema = {
    ...baseline,
    components: baseline.components.filter((component) => component.type !== "pie-chart"),
  };

  const diff = validateIncrementalEdit(baseline, repaired, userMessage);
  if (!diff.ok) {
    return null;
  }

  return {
    repaired,
    note:
      "Agent 返回的整页 Schema 未通过增量对比（多造组件等），已忽略该结果，已在基准页上本地删除饼图并保留其余组件。",
  };
}