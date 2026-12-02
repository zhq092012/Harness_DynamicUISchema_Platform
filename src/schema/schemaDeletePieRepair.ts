import { tryAgentLocalStructuralRepair } from "@/schema/schemaAgentLocalRepair";
import type { UISchema } from "@/schema/uiSchema";

/** @deprecated 由 Schema Repair Engine 接管 */
export interface DeletePieRepairResult {
  repaired: UISchema;
  note: string;
}

/** @deprecated 请使用 repairAgentSchema */
export function tryRepairDeletePie(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): DeletePieRepairResult | null {
  const legacy = tryAgentLocalStructuralRepair(baseline, agentSchema, userMessage);
  if (!legacy || legacy.kind !== "delete-pie") {
    return null;
  }
  return { repaired: legacy.repaired, note: legacy.note };
}