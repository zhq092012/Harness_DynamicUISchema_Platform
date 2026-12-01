import type { BarChartRow } from "@/components/BarChart.vue";
import type { DataTableColumn, DataTableRow } from "@/components/DataTable.vue";
import { satelliteInventory, satelliteTypeStats } from "@/data/mockData";

/** 柱状图 Mock 数据（引用 DataSource 中的 rows） */
export const mockBarChartData: BarChartRow[] = satelliteTypeStats.rows as BarChartRow[];

/** DataTable Mock 列定义 */
export const mockTableColumns: DataTableColumn[] = [
  { field: "id", label: "编号" },
  { field: "name", label: "名称" },
  { field: "type", label: "类型" },
  { field: "status", label: "状态" },
];

/** DataTable Mock 行数据（引用 DataSource 中的 rows） */
export const mockTableRows: DataTableRow[] = satelliteInventory.rows as DataTableRow[];