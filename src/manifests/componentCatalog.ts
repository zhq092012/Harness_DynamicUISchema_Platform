import type { ComponentTypeManifest } from "@/manifests/types";

/**
 * 与 Vue 组件 defineProps / defineEmits 一致的组件 Manifest 目录。
 * 供 HTTP API、SchemaValidator、Qwen3 工具对齐契约。
 */
export const componentCatalog: Record<string, ComponentTypeManifest> = {
  "metric-card": {
    type: "metric-card",
    name: "指标卡片",
    description: "用于展示单个统计指标",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "指标标题",
      },
      value: {
        type: "number|string",
        required: true,
        bindable: true,
        description: "指标数值",
      },
      unit: {
        type: "string",
        required: false,
        bindable: false,
        description: "指标单位",
      },
      status: {
        type: "string",
        required: false,
        bindable: true,
        enum: ["normal", "success", "warning", "danger"],
        description: "状态样式",
      },
    },
    events: {},
    examples: [
      {
        props: { title: "卫星总数", unit: "颗", status: "normal" },
        bindings: {
          value: { source: "satelliteOverview", path: "total" },
        },
      },
    ],
  },
  "bar-chart": {
    type: "bar-chart",
    name: "柱状图",
    description: "按分类展示数值型指标的柱状图",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "图表标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "柱状图数据行",
        items: { type: "object" },
      },
      categoryField: {
        type: "string",
        required: true,
        bindable: false,
        description: "数据中分类字段名",
      },
      valueField: {
        type: "string",
        required: true,
        bindable: false,
        description: "数据中数值字段名",
      },
      selectedCategory: {
        type: "string",
        required: false,
        bindable: true,
        description: "当前高亮的分类",
      },
    },
    events: {
      "category-click": {
        description: "点击柱子",
        payload: {
          category: "string",
          value: "number",
        },
      },
    },
    examples: [
      {
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
        },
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
  },
  "data-table": {
    type: "data-table",
    name: "数据表格",
    description: "动态列表格，支持行点击与高亮",
    props: {
      title: {
        type: "string",
        required: true,
        bindable: false,
        description: "表格标题",
      },
      data: {
        type: "array",
        required: true,
        bindable: true,
        description: "表格行数据",
      },
      columns: {
        type: "array",
        required: true,
        bindable: false,
        description: "列配置",
        items: {
          type: "object",
          properties: {
            field: { type: "string" },
            label: { type: "string" },
          },
          required: ["field", "label"],
        },
      },
      selectedRowId: {
        type: "string",
        required: false,
        bindable: true,
        description: "当前高亮行的 rowKey 值（注意不是 selectedRow）",
      },
      rowKey: {
        type: "string",
        required: false,
        bindable: false,
        description: "行唯一键字段名，默认 id",
      },
    },
    events: {
      "row-click": {
        description: "点击行；载荷为完整行对象，Action 参数可使用 $event.id",
        payload: {
          id: "string",
          name: "string",
          type: "string",
          status: "string",
        },
      },
      "clear-filter": {
        description: "点击清除筛选",
        payload: {},
      },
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
          "row-click": {
            action: "selectSatellite",
            args: { id: "$event.id" },
          },
          "clear-filter": { action: "clearSatelliteFilter" },
        },
      },
    ],
  },
};

/** 已注册的组件 type 列表 */
export const registeredComponentTypes = Object.keys(componentCatalog);