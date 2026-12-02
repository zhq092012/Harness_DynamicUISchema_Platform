import { tryAgentLocalStructuralRepair } from "@/schema/schemaAgentLocalRepair";
import type { UISchema } from "@/schema/uiSchema";

/** @deprecated 由 Schema Repair Engine 接管 */
export interface HorizontalBarRepairResult {
  repaired: UISchema;
  note: string;
}

/** @deprecated 请使用 repairAgentSchema */
export function tryRepairHorizontalBarOrientation(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): HorizontalBarRepairResult | null {
  const legacy = tryAgentLocalStructuralRepair(baseline, agentSchema, userMessage);
  if (!legacy || legacy.kind !== "horizontal-bar") {
    return null;
  }
  return { repaired: legacy.repaired, note: legacy.note };
}