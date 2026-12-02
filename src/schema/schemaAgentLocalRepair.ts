import { repairAgentSchema } from "@/schema/schemaRepairEngine";
import type { UISchema } from "@/schema/uiSchema";

/** 本地结构修补的统一结果（兼容旧调用方）。 */
export interface AgentLocalRepairResult {
  repaired: UISchema;
  note: string;
  kind: "horizontal-bar" | "vertical-bar" | "delete-pie" | "restore-pie";
}

const KIND_MAP: Record<string, AgentLocalRepairResult["kind"]> = {
  "horizontal-bar": "horizontal-bar",
  "vertical-bar": "vertical-bar",
  "delete-pie": "delete-pie",
  "restore-pie": "restore-pie",
};

/**
 * @deprecated 请使用 repairAgentSchema；保留供旧测试与逐步迁移。
 */
export function tryAgentLocalStructuralRepair(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): AgentLocalRepairResult | null {
  const result = repairAgentSchema({
    baseline,
    agentSchema,
    userMessage,
  });
  if (!result.success || !result.schema || !result.diagnostics.repairApplied) {
    return null;
  }
  const strategy = result.diagnostics.repairStrategy;
  const kind = strategy ? KIND_MAP[strategy] : undefined;
  if (!kind) {
    return null;
  }
  const note =
    result.warnings.find((w) => /Agent|Repair|未授权/.test(w)) ?? result.warnings[0] ?? "";
  return { repaired: result.schema, note, kind };
}