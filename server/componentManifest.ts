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

export const pieChartManifest: ComponentManifest = {
  type: "pie-chart",
  name: "饼图",
  description:
    "饼图/环形图；绑定 satelliteTypeStats.rows 等数组数据源；EventEngine 仅支持 args 使用 $event.category",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: {
      type: "array",
      required: true,
      bindable: true,
      description: "数据行数组",
      items: { type: "object" },
    },
    categoryField: {
      type: "string",
      required: false,
      bindable: false,
      description: "分类字段，默认 category",
    },
    valueField: {
      type: "string",
      required: false,
      bindable: false,
      description: "数值字段，默认 count",
    },
    showLegend: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "显示图例，默认 true",
    },
    showLabel: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "显示扇区标签，默认 false",
    },
    showPercentage: {
      type: "boolean",
      required: false,
      bindable: false,
      description: "标签含百分比，默认 true",
    },
    innerRadius: {
      type: "string|number",
      required: false,
      bindable: false,
      description: "内半径，0 为饼图，40 等为环形图",
    },
    height: {
      type: "number",
      required: false,
      bindable: false,
      description: "高度 px，默认 280",
    },
  },
  events: {
    "segment-click": {
      description: "点击扇区",
      payload: { category: "string", value: "number" },
    },
  },
  examples: [
    {
      props: {
        title: "卫星类型分布（饼图）",
        categoryField: "category",
        valueField: "count",
        showLegend: true,
        showLabel: true,
        showPercentage: true,
        innerRadius: 0,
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
    },
  ],
};

export const lineChartManifest: ComponentManifest = {
  type: "line-chart",
  name: "折线图",
  description:
    "时间趋势与多系列对比；绑定 satelliteTrend.rows；series 为 props 内 { field, name }[]；第一版无 events",
  props: {
    title: { type: "string", required: true, bindable: false, description: "图表标题" },
    data: {
      type: "array",
      required: true,
      bindable: true,
      description: "数据行",
      items: { type: "object" },
    },
    xField: { type: "string", required: false, bindable: false, description: "默认 time" },
    series: {
      type: "array",
      required: true,
      bindable: false,
      description: "{ field, name }[]",
      items: {
        type: "object",
        properties: { field: { type: "string" }, name: { type: "string" } },
        required: ["field", "name"],
      },
    },
    showLegend: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    showTooltip: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    smooth: { type: "boolean", required: false, bindable: false, description: "默认 false" },
    showSymbol: { type: "boolean", required: false, bindable: false, description: "默认 true" },
    height: { type: "number", required: false, bindable: false, description: "默认 280" },
    xAxisName: { type: "string", required: false, bindable: false, description: "X 轴名" },
    yAxisName: { type: "string", required: false, bindable: false, description: "Y 轴名" },
  },
  events: {},
  examples: [
    {
      props: {
        title: "卫星数量趋势",
        xField: "time",
        series: [
          { field: "normal", name: "正常卫星" },
          { field: "abnormal", name: "异常卫星" },
        ],
        smooth: true,
        xAxisName: "时间",
        yAxisName: "数量",
      },
      bindings: { data: { source: "satelliteTrend", path: "rows" } },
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
  "pie-chart": pieChartManifest,
  "line-chart": lineChartManifest,
  "data-table": dataTableManifest,
};