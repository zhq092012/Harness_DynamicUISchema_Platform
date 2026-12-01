import type { DataSourceManifestEntry } from "@/manifests/types";

/**
 * 与 src/data/dataSources.ts 注册表一致的数据源 Manifest。
 * 禁止使用 satelliteTypeDistribution、satelliteList 等未注册别名。
 */
export const dataSourceCatalog: DataSourceManifestEntry[] = [
  {
    id: "satelliteOverview",
    name: "卫星态势概览",
    description: "MetricCard 数值来源",
    fields: [
      { path: "total", type: "number", bindable: true, description: "卫星总数" },
      { path: "normal", type: "number", bindable: true, description: "正常数量" },
      { path: "abnormal", type: "number", bindable: true, description: "异常数量" },
      { path: "coverage", type: "number", bindable: true, description: "覆盖率" },
    ],
  },
  {
    id: "satelliteTypeStats",
    name: "卫星类型统计",
    description: "BarChart.data 来源",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "分类统计行，含 category、count 字段",
      },
    ],
  },
  {
    id: "satelliteTrend",
    name: "卫星趋势",
    description: "LineChart.data 来源，多系列时间序列",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "时间序列行，含 time、normal、abnormal 等字段",
      },
    ],
  },
  {
    id: "satelliteInventory",
    name: "卫星台账",
    description: "原始卫星列表（未筛选）",
    fields: [
      {
        path: "rows",
        type: "array",
        bindable: true,
        description: "卫星行，含 id、name、type、status",
      },
    ],
  },
  {
    id: "satelliteView",
    name: "卫星视图",
    description: "派生视图数据",
    fields: [
      {
        path: "filteredSatellites",
        type: "array",
        bindable: true,
        description: "按 uiState.selectedType 筛选后的列表，供 DataTable.data",
      },
    ],
  },
  {
    id: "uiState",
    name: "UI 交互状态",
    description: "ActionEngine 写入，BindingEngine 读取",
    fields: [
      {
        path: "selectedType",
        type: "string|null",
        bindable: true,
        description: "当前筛选的卫星类型，对应 BarChart.selectedCategory",
      },
      {
        path: "selectedSatelliteId",
        type: "string|null",
        bindable: true,
        description: "当前选中卫星 id，对应 DataTable.selectedRowId",
      },
    ],
  },
];

const fieldIndex = new Map<string, Set<string>>();
for (const ds of dataSourceCatalog) {
  fieldIndex.set(
    ds.id,
    new Set(ds.fields.map((f) => f.path)),
  );
}

/**
 * 校验数据源与 path 是否在 Manifest 中声明。
 */
export function isDeclaredDataSourcePath(sourceId: string, path: string): boolean {
  const paths = fieldIndex.get(sourceId);
  if (!paths) return false;
  return paths.has(path);
}

/**
 * 返回可绑定的 path 列表。
 */
export function getBindablePathsForSource(sourceId: string): string[] {
  const entry = dataSourceCatalog.find((d) => d.id === sourceId);
  if (!entry) return [];
  return entry.fields.filter((f) => f.bindable).map((f) => f.path);
}

export function isRegisteredDataSource(sourceId: string): boolean {
  return fieldIndex.has(sourceId);
}