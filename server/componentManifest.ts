/**
 * HTTP 层组件 Manifest 导出（与 src/manifests/componentCatalog.ts 契约一致）。
 * 服务端不引用 @ 别名，此处手写与 catalog 同步的 JSON 结构。
 */

export interface ComponentPropSchema {
  type: string;
  required: boolean;
  bindable: boolean;
  description?: string;
  enum?: string[];
  items?: Record<string, unknown>;
}

export interface ComponentEventSchema {
  description?: string;
  payload: Record<string, string>;
}

export interface ComponentManifest {
  type: string;
  name: string;
  description: string;
  props: Record<string, ComponentPropSchema>;
  events: Record<string, ComponentEventSchema>;
  examples: Record<string, unknown>[];
}

export const metricCardManifest: ComponentManifest = {
  type: "metric-card",
  name: "指标卡片",
  description: "用于展示单个统计指标",
  props: {
    title: { type: "string", required: true, bindable: false, description: "指标标题" },
    value: { type: "number|string", required: true, bindable: true, description: "指标数值" },
    unit: { type: "string", required: false, bindable: false, description: "单位" },
    status: {
      type: "string",
      required: false,
      bindable: true,
      enum: ["normal", "success", "warning", "danger"],
    },
  },
  events: {},
  examples: [
    {
      props: { title: "卫星总数", unit: "颗", status: "normal" },
      bindings: { value: { source: "satelliteOverview", path: "total" } },
    },
  ],
};

export const barChartManifest: ComponentManifest = {
  type: "bar-chart",
  name: "柱状图",
  description: "按分类展示数值型指标",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: { type: "array", required: true, bindable: true, description: "数据行" },
    categoryField: { type: "string", required: true, bindable: false, description: "分类字段名" },
    valueField: { type: "string", required: true, bindable: false, description: "数值字段名" },
    selectedCategory: {
      type: "string",
      required: false,
      bindable: true,
      description: "高亮分类",
    },
  },
  events: {
    "category-click": {
      description: "点击柱子",
      payload: { category: "string", value: "number" },
    },
  },
  examples: [
    {
      props: { title: "卫星类型分布", categoryField: "category", valueField: "count" },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
        selectedCategory: { source: "uiState", path: "selectedType" },
      },
      events: {
        "category-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
  ],
};

export const dataTableManifest: ComponentManifest = {
  type: "data-table",
  name: "数据表格",
  description: "动态列表格",
  props: {
    title: { type: "string", required: true, bindable: false, description: "表格标题" },
    data: { type: "array", required: true, bindable: true, description: "行数据" },
    columns: {
      type: "array",
      required: true,
      bindable: false,
      description: "列定义 { field, label }[]",
    },
    selectedRowId: {
      type: "string",
      required: false,
      bindable: true,
      description: "高亮行 id（勿用 selectedRow）",
    },
    rowKey: { type: "string", required: false, bindable: false, description: "默认 id" },
  },
  events: {
    "row-click": {
      description: "点击行",
      payload: { id: "string", name: "string", type: "string", status: "string" },
    },
    "clear-filter": { description: "清除筛选", payload: {} },
  },
  examples: [
    {
      props: {
        title: "卫星列表",
        rowKey: "id",
        columns: [
          { field: "id", label: "编号" },
          { field: "name", label: "名称" },
          { field: "type", label: "类型" },
          { field: "status", label: "状态" },
        ],
      },
      bindings: {
        data: { source: "satelliteView", path: "filteredSatellites" },
        selectedRowId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "row-click": { action: "selectSatellite", args: { id: "$event.id" } },
        "clear-filter": { action: "clearSatelliteFilter" },
      },
    },
  ],
};

export const componentManifestByType: Record<string, ComponentManifest> = {
  "metric-card": metricCardManifest,
  "bar-chart": barChartManifest,
  "data-table": dataTableManifest,
};