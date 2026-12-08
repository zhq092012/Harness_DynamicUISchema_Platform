import type { UISchemaComponent } from "@/schema/uiSchema";

/**
 * 恢复卫星类型饼图 + 表格筛选联动的标准组件（供 Schema Operation 使用）。
 *
 * @param id - 组件 id，默认 `pie-chart-type`
 */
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