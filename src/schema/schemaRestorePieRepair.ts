import { tryAgentLocalStructuralRepair } from "@/schema/schemaAgentLocalRepair";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/** 恢复卫星类型饼图 + 表格筛选联动的标准组件。 */
export function buildSatelliteTypePieComponent(id = "pie-chart-type"): UISchemaComponent {
  return {
    id,
    type: "pie-chart",
    props: {
      title: "卫星类型分布（饼图）",
      categoryField: "category",
      valueField: "count",
      showLegend: true,
      showLabel: false,
      showPercentage: true,
      innerRadius: 0,
      height: 280,
    },
    bindings: {
      data: { source: "satelliteTypeStats", path: "rows" },
    },
    events: {
      "segment-click": {
        action: "setSatelliteTypeFilter",
        args: { type: "$event.category" },
      },
    },
  };
}

/** @deprecated 由 Schema Repair Engine 接管 */
export interface RestorePieRepairResult {
  repaired: UISchema;
  note: string;
}

/** @deprecated 请使用 repairAgentSchema */
export function tryRepairRestorePie(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): RestorePieRepairResult | null {
  const legacy = tryAgentLocalStructuralRepair(baseline, agentSchema, userMessage);
  if (!legacy || legacy.kind !== "restore-pie") {
    return null;
  }
  return { repaired: legacy.repaired, note: legacy.note };
}