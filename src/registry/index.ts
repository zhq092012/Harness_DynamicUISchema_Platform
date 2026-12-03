import type { Component } from "vue";
import BarChart from "@/components/BarChart.vue";
import DataTable from "@/components/DataTable.vue";
import MetricCard from "@/components/MetricCard.vue";
import LineChart from "@/components/LineChart.vue";
import PieChart from "@/components/PieChart.vue";
import Map2D from "@/components/Map2D.vue";
import GraphView from "@/components/GraphView.vue";
import SimulationTimeline from "@/components/SimulationTimeline.vue";
import { componentCatalog } from "@/manifests/componentCatalog";

/**
 * 已注册 Harness 组件条目的元信息（前端本地使用）。
 */
export interface HarnessComponentRegistration {
  /** Harness 组件类型标识，与 Manifest type 一致 */
  type: string;
  /** 人类可读名称 */
  name: string;
  /** 可渲染的 Vue 组件 */
  component: Component;
}

/**
 * 组件注册表：type -> 注册信息。
 * Harness HTTP 工具返回 Manifest；此处用于前端预览映射。
 */
export const componentRegistry: Record<string, HarnessComponentRegistration> = {
  "metric-card": {
    type: "metric-card",
    name: "指标卡片",
    component: MetricCard,
  },
  "bar-chart": {
    type: "bar-chart",
    name: "柱状图",
    component: BarChart,
  },
  "data-table": {
    type: "data-table",
    name: "数据表格",
    component: DataTable,
  },
  "pie-chart": {
    type: "pie-chart",
    name: "饼图",
    component: PieChart,
  },
  "line-chart": {
    type: "line-chart",
    name: "折线图",
    component: LineChart,
  },
  "map-2d": {
    type: "map-2d",
    name: "二维地图",
    component: Map2D,
  },
  "graph-view": {
    type: "graph-view",
    name: "关系图谱",
    component: GraphView,
  },
  "simulation-timeline": {
    type: "simulation-timeline",
    name: "仿真时间轴",
    component: SimulationTimeline,
  },
  "time-slider": {
    type: "time-slider",
    name: "时间轴",
    component: SimulationTimeline,
  },
};

/** 需要整行宽度的 Schema 组件 type */
export const fullWidthComponentTypes = new Set([
  "bar-chart",
  "pie-chart",
  "line-chart",
  "data-table",
  "map-2d",
  "graph-view",
  "simulation-timeline",
  "time-slider",
]);

/**
 * 按类型解析已注册的 Vue 组件。
 *
 * @param type - Harness 组件类型，例如 `metric-card`
 * @returns 注册条目；未找到时返回 undefined
 */
export function resolveComponent(type: string): HarnessComponentRegistration | undefined {
  return componentRegistry[type];
}

/**
 * 各组件 type 允许通过 bindings 写入的 Prop 名（与 componentCatalog 同步）。
 */
export const componentBindableProps: Record<string, readonly string[]> =
  Object.fromEntries(
    Object.entries(componentCatalog).map(([type, manifest]) => [
      type,
      Object.entries(manifest.props)
        .filter(([, def]) => def.bindable)
        .map(([name]) => name),
    ]),
  );

/**
 * 查询某 type 可绑定的 Prop 列表。
 *
 * @param type - Harness 组件 type
 * @returns 可绑定 prop 名；未配置则空数组
 */
export function getBindablePropsForType(type: string): readonly string[] {
  return componentBindableProps[type] ?? [];
}