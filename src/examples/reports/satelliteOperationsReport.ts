import type { ReportDocument } from "@/schema/reportSchema";

/**
 * 第一阶段示例：卫星运行情况业务报告（含文本块与嵌入图表/表格/图谱组件）。
 */
export const SATELLITE_OPERATIONS_REPORT: ReportDocument = {
  version: "1.0",
  type: "business-report",
  metadata: {
    id: "satellite-ops-2025-q1",
    title: "卫星运行情况报告",
    subtitle: "一季度态势与通信链路评估",
    reportNo: "SAT-OPS-2025-Q1-001",
    reportDate: "2025-03-31",
    author: "态势分析组",
    organization: "Harness 动态 UI 演示中心",
    subject: "在轨卫星健康与测控通信",
    tags: ["卫星", "态势", "通信"],
  },
  summary: {
    title: "执行摘要",
    content:
      "本季度在轨卫星整体运行平稳，测控与数传链路可用率保持在预期水平，个别载荷出现异常已纳入跟踪处置。",
    keyFindings: [
      "在轨总数 120 颗，正常率约 90%",
      "通信与测控链路无大规模中断",
      "星间链路利用率提升，需持续关注骨干节点负载",
    ],
    conclusion: "建议下一季度加强异常卫星专题跟踪，并扩展通信关系图谱监控覆盖面。",
  },
  settings: {
    locale: "zh-CN",
    theme: "light",
  },
  sections: [
    {
      id: "overview",
      title: "运行概况",
      description: "核心指标与类型分布",
      blocks: [
        {
          id: "overview-intro",
          type: "paragraph",
          content:
            "本节汇总卫星总体在轨数量、健康状态与类型结构，数据来自 mock DataSource，可与平台 BindingEngine 联动。",
        },
        {
          id: "overview-metrics",
          type: "metric-group",
          title: "关键指标",
          items: [
            {
              label: "在轨总数",
              value: 120,
              unit: "颗",
              status: "normal",
            },
            {
              label: "正常卫星",
              value: 108,
              unit: "颗",
              status: "success",
            },
            {
              label: "异常卫星",
              value: 12,
              unit: "颗",
              status: "warning",
            },
          ],
        },
        {
          id: "overview-metric-total",
          type: "component",
          component: {
            id: "report-metric-total",
            type: "metric-card",
            props: {
              title: "卫星总数",
              unit: "颗",
              status: "normal",
            },
            bindings: {
              value: { source: "satelliteOverview", path: "total" },
            },
          },
        },
        {
          id: "overview-type-chart",
          type: "component",
          component: {
            id: "report-type-bar",
            type: "bar-chart",
            props: {
              title: "卫星类型分布",
              categoryField: "category",
              valueField: "count",
            },
            bindings: {
              data: { source: "satelliteTypeStats", path: "rows" },
            },
          },
        },
        {
          id: "overview-divider",
          type: "divider",
        },
      ],
    },
    {
      id: "inventory",
      title: "在轨清单",
      blocks: [
        {
          id: "inventory-callout",
          type: "callout",
          tone: "info",
          title: "说明",
          content: "表格数据绑定 satelliteView.filteredSatellites，可与柱状图筛选联动。",
        },
        {
          id: "inventory-table",
          type: "component",
          component: {
            id: "report-inventory-table",
            type: "data-table",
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
            },
          },
        },
      ],
    },
    {
      id: "topology",
      title: "通信拓扑",
      blocks: [
        {
          id: "topology-list",
          type: "list",
          ordered: false,
          items: [
            "星地测控链路以北京、天津地面站为主",
            "态势数据中心汇聚两站回传数据",
            "星间链路连接侦察与通信卫星",
          ],
        },
        {
          id: "topology-graph",
          type: "component",
          component: {
            id: "report-topology-graph",
            type: "graph-view",
            props: {
              title: "卫星通信关系图",
              layout: "force",
              height: 480,
              fitView: true,
              showNodeLabels: true,
              showEdgeLabels: true,
            },
            bindings: {
              data: { source: "satelliteTopologyGraph", path: "graph" },
            },
            events: {
              "node-click": {
                action: "selectGraphNode",
                args: { id: "$event.nodeId" },
              },
            },
          },
        },
      ],
    },
  ],
};

/** 示例 JSON 文本（供测试与 Agent 参考） */
export const SATELLITE_OPERATIONS_REPORT_JSON = JSON.stringify(
  SATELLITE_OPERATIONS_REPORT,
  null,
  2,
);