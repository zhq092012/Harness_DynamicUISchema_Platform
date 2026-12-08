/**
 * 根据用户自然语言与 baseline 生成本轮授权操作，无法明确目标时不猜测。
 */
import { pickBarChartTargetIds } from "@/schema/schemaBarChartTargets";
import {
  isDeletePieRequest,
  isHorizontalBarRequest,
  isRestorePieRequest,
  isVerticalBarRequest,
} from "@/schema/schemaDiff";
import type { AuthorizedOperationPlan, SchemaOperation } from "@/schema/schemaOperation";
import { buildSatelliteTypePieComponent } from "@/schema/schemaPieChartTemplates";
import {
  planGraphViewUpdate,
  shouldPreferGraphViewIntent,
} from "@/schema/schemaGraphViewRepair";
import {
  planRegionMapUpdate,
  shouldPreferRegionMapIntent,
} from "@/schema/schemaRegionMapRepair";
import type { UISchema } from "@/schema/uiSchema";

/**
 * 根据用户自然语言与 baseline 生成本轮授权操作；无法明确目标时不猜测。
 *
 * @param userMessage - 用户原文
 * @param baseline - 当前生效 Schema
 */
export function resolveAuthorizedOperations(
  userMessage: string,
  baseline: UISchema,
): AuthorizedOperationPlan {
  if (isHorizontalBarRequest(userMessage)) {
    return planBarOrientation(baseline, "horizontal", "horizontal-bar");
  }
  if (isVerticalBarRequest(userMessage)) {
    return planBarOrientation(baseline, "vertical", "vertical-bar");
  }
  if (isDeletePieRequest(userMessage)) {
    return planDeletePie(baseline);
  }
  if (isRestorePieRequest(userMessage)) {
    return planRestorePie(baseline);
  }
  if (shouldPreferRegionMapIntent(userMessage)) {
    return planRegionMapUpdate(baseline);
  }
  if (shouldPreferGraphViewIntent(userMessage)) {
    return planGraphViewUpdate(baseline);
  }
  return { intent: "unspecified", operations: [] };
}
/**
 * 计划调整柱状图方向的操作。
 * @param baseline - 基准 Schema
 * @param orientation - 方向
 * @param intent - 意图
 * @returns 授权操作计划
 */
function planBarOrientation(
  baseline: UISchema,
  orientation: "horizontal" | "vertical",
  intent: string,
): AuthorizedOperationPlan {
  const pick = pickBarChartTargetIds(baseline);
  if (!pick.ok) {
    return { intent, operations: [], errors: pick.errors };
  }
  const operations: SchemaOperation[] = pick.ids.map((targetId) => ({
    type: "UPDATE",
    targetId,
    changes: { props: { orientation } },
  }));
  return { intent, operations };
}

/**
 * 计划删除饼图的操作。
 * @param baseline - 基准 Schema
 * @returns 授权操作计划
 */
function planDeletePie(baseline: UISchema): AuthorizedOperationPlan {
  const pies = baseline.components.filter((component) => component.type === "pie-chart");
  if (pies.length === 0) {
    return { intent: "delete-pie", operations: [], errors: ["当前页面没有饼图"] };
  }
  return {
    intent: "delete-pie",
    operations: [{ type: "REMOVE", removeComponentType: "pie-chart" }],
  };
}

/**
 * 计划恢复饼图的操作。
 * @param baseline - 基准 Schema
 * @returns 授权操作计划
 */
function planRestorePie(baseline: UISchema): AuthorizedOperationPlan {
  if (baseline.components.some((component) => component.type === "pie-chart")) {
    return { intent: "restore-pie", operations: [], errors: ["当前页面已有饼图"] };
  }
  const pie = buildSatelliteTypePieComponent("pie-chart-type");
  return {
    intent: "restore-pie",
    operations: [
      {
        type: "ADD",
        component: pie,
        insertAfterId: baseline.components.find(
          (c) => c.id === "bar-chart-type" || c.type === "bar-chart",
        )?.id,
      },
    ],
  };
}