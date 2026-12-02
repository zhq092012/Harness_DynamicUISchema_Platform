import { tryRepairDeletePie } from "@/schema/schemaDeletePieRepair";
import { tryRepairHorizontalBarOrientation } from "@/schema/schemaHorizontalBarRepair";
import { tryRepairRestorePie } from "@/schema/schemaRestorePieRepair";
import type { UISchema } from "@/schema/uiSchema";

/** 本地结构修补的统一结果。 */
export interface AgentLocalRepairResult {
  repaired: UISchema;
  note: string;
  /** 修补类型，供诊断展示 */
  kind: "horizontal-bar" | "delete-pie" | "restore-pie";
}

/**
 * 在增量 diff 因 Agent 整页结构错误失败时，按用户意图尝试确定性本地修补。
 *
 * @param baseline - 当前页面
 * @param agentSchema - Agent 返回
 * @param userMessage - 用户原文
 */
export function tryAgentLocalStructuralRepair(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): AgentLocalRepairResult | null {
  const horizontal = tryRepairHorizontalBarOrientation(baseline, agentSchema, userMessage);
  if (horizontal) {
    return { ...horizontal, kind: "horizontal-bar" };
  }
  const deletePie = tryRepairDeletePie(baseline, agentSchema, userMessage);
  if (deletePie) {
    return { ...deletePie, kind: "delete-pie" };
  }
  const restorePie = tryRepairRestorePie(baseline, agentSchema, userMessage);
  if (restorePie) {
    return { ...restorePie, kind: "restore-pie" };
  }
  return null;
}