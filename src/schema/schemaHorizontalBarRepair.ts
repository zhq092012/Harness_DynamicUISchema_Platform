import {
  isHorizontalBarRequest,
  pickBarChartIdsForHorizontalRequest,
  validateIncrementalEdit,
} from "@/schema/schemaDiff";
import type { UISchema } from "@/schema/uiSchema";

/** 本地修补横向柱状图的结果。 */
export interface HorizontalBarRepairResult {
  /** 以基准页为准、仅写入 orientation 的 Schema */
  repaired: UISchema;
  /** 说明 Agent 整页输出被丢弃 */
  note: string;
}

/**
 * Agent 返回的整页 Schema 若删增组件，但其中有目标柱状图且 props.orientation 为 horizontal，
 * 则以当前页面为基准仅施加 orientation，忽略 Agent 其余结构变更。
 *
 * @param baseline - 当前生效页面
 * @param agentSchema - Agent 结构校验通过的 Schema
 * @param userMessage - 用户自然语言
 */
export function tryRepairHorizontalBarOrientation(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): HorizontalBarRepairResult | null {
  if (!isHorizontalBarRequest(userMessage)) {
    return null;
  }

  const targetIds = pickBarChartIdsForHorizontalRequest(baseline);
  if (targetIds.length === 0) {
    return null;
  }

  const agentBars = agentSchema.components.filter((component) => component.type === "bar-chart");
  const agentShowsHorizontal = agentBars.some(
    (component) => component.props.orientation === "horizontal",
  );
  if (!agentShowsHorizontal) {
    return null;
  }

  const repaired = JSON.parse(JSON.stringify(baseline)) as UISchema;
  for (const id of targetIds) {
    const component = repaired.components.find((item) => item.id === id);
    if (!component || component.type !== "bar-chart") {
      continue;
    }
    component.props = { ...component.props, orientation: "horizontal" };
  }

  const diff = validateIncrementalEdit(baseline, repaired, userMessage);
  if (!diff.ok) {
    return null;
  }

  return {
    repaired,
    note:
      "Agent 返回的整页 Schema 未通过增量对比（删增组件等），已忽略该结果，仅根据 Agent 中柱状图的 orientation=horizontal 在基准页上本地修补。",
  };
}