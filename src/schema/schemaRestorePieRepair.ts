import { isRestorePieRequest, validateIncrementalEdit } from "@/schema/schemaDiff";
import { validateComponentSemantics } from "@/schema/schemaValidator";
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

/**
 * 在组件列表中把饼图插入柱状图之后、否则插在首个 data-table 之前。
 *
 * @param components - 基准组件列表
 * @param pie - 饼图实例
 */
function insertPieComponent(
  components: UISchemaComponent[],
  pie: UISchemaComponent,
): UISchemaComponent[] {
  const list = [...components];
  const barIndex = list.findIndex(
    (component) => component.id === "bar-chart-type" || component.type === "bar-chart",
  );
  if (barIndex >= 0) {
    list.splice(barIndex + 1, 0, pie);
    return list;
  }
  const tableIndex = list.findIndex((component) => component.type === "data-table");
  if (tableIndex >= 0) {
    list.splice(tableIndex, 0, pie);
    return list;
  }
  list.push(pie);
  return list;
}

/** 本地恢复饼图修补结果。 */
export interface RestorePieRepairResult {
  repaired: UISchema;
  note: string;
}

/**
 * 用户要求「重新增加饼图并恢复表格筛选联动」时，忽略 Agent 多造的非法组件，仅在基准页追加合法饼图。
 *
 * @param baseline - 当前页面（无饼图）
 * @param agentSchema - Agent 返回
 * @param userMessage - 用户原文
 */
export function tryRepairRestorePie(
  baseline: UISchema,
  agentSchema: UISchema,
  userMessage: string,
): RestorePieRepairResult | null {
  if (!isRestorePieRequest(userMessage)) {
    return null;
  }
  if (baseline.components.some((component) => component.type === "pie-chart")) {
    return null;
  }
  const agentPies = agentSchema.components.filter((component) => component.type === "pie-chart");
  if (agentPies.length === 0) {
    return null;
  }

  let pie =
    agentPies.find((component) => component.id === "pie-chart-type") ?? agentPies[0]!;
  const pieErrors = validateComponentSemantics(pie);
  if (pieErrors.length > 0) {
    pie = buildSatelliteTypePieComponent("pie-chart-type");
  } else if (!pie.events?.["segment-click"]) {
    pie = {
      ...pie,
      events: {
        ...pie.events,
        "segment-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    };
  }

  const repaired: UISchema = {
    ...baseline,
    components: insertPieComponent(baseline.components, pie),
  };

  const diff = validateIncrementalEdit(baseline, repaired, userMessage);
  if (!diff.ok) {
    return null;
  }

  const fullErrors = validateComponentSemantics(pie);
  if (fullErrors.length > 0) {
    return null;
  }

  return {
    repaired,
    note:
      "Agent 返回中混入了非法组件（如 metric-fuel），已忽略整页结果，已在基准页上本地恢复卫星类型饼图及 segment-click → setSatelliteTypeFilter 表格筛选联动。",
  };
}