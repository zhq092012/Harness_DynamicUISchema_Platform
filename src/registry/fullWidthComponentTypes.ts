/**
 * 未配置显式 layout 时，在 1.0 自动栅格中占满整行的组件 type。
 * 与 ComponentRegistry 注册表同步；勿在测试侧 import 含 .vue 的 registry/index。
 */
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