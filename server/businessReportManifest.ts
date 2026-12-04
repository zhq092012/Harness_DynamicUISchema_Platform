import { SATELLITE_OPERATIONS_REPORT } from "../src/examples/reports/satelliteOperationsReport.js";

/**
 * ReportDocument 生成契约（供 get_business_report_definition / HTTP Manifest 使用）。
 */
export const businessReportManifest = {
  tool: "get_business_report_definition",
  version: "1.0",
  artifactType: "business-report",
  description:
    "业务报告根协议；输出 type=business-report 的 ReportDocument JSON，由 ReportRenderer 渲染，不是 UI Schema 页面。",
  root: {
    version: "1.0",
    type: "business-report",
    metadata: {
      required: ["id", "title"],
      optional: [
        "subtitle",
        "reportNo",
        "reportDate",
        "author",
        "organization",
        "subject",
        "tags",
      ],
    },
    optional: ["summary", "settings"],
    sections: {
      required: ["id", "title", "blocks"],
      blockTypes: [
        "paragraph",
        "list",
        "callout",
        "metric-group",
        "component",
        "divider",
      ],
    },
  },
  blockRules: {
    paragraph: { fields: ["id", "type", "content"] },
    list: { fields: ["id", "type", "ordered", "items"] },
    callout: { fields: ["id", "type", "tone", "title?", "content"] },
    "metric-group": {
      fields: ["id", "type", "title?", "items[]"],
      note: "仅用于已提供的摘要指标；不得虚构运行数据；缺失值用 value: null，禁止用 0 代替。",
    },
    component: {
      fields: ["id", "type", "component"],
      note:
        "component 必须是完整 UISchemaComponent；Schema type 使用 Manifest 注册名（如 data-table，禁止使用 table）；bindings/events 遵守 UI Schema 协议。",
    },
    divider: { fields: ["id", "type"] },
  },
  companionTools: [
    "get_ui_actions",
    "get_metric_card_definition",
    "get_bar_chart_definition",
    "get_pie_chart_definition",
    "get_line_chart_definition",
    "get_data_table_definition",
    "get_map_2d_definition",
    "get_graph_view_definition",
  ],
  dataDiscipline: [
    "DataSource 契约已编入用户 goal（或 MCP get_data_source_catalog）；勿调用 get_ui_data_sources。业务数值由运行时 MCP/registry 加载，不得在 Schema 内联大 JSON。",
    "Agent 只能看到 DataSource Manifest 中的字段定义，不等于已读取业务数值。",
    "metric-group 中禁止编造未在对话或数据源中出现的统计数。",
    "component block 必须通过 bindings 绑定已注册 source，禁止内联伪造统计数组冒充实时结果。",
    "数据不足时在 paragraph/callout 中说明缺失，不得用猜测填充。",
  ],
  validation: {
    structure: "parseReportDocumentStructure (Zod)",
    semantics: "validateReportDocumentSemantics（嵌入组件走 UI Schema 语义校验）",
    repair: "平台可在服务端/前端执行有限轮次 reportRepairEngine",
  },
  outputFormat:
    "最终只输出一份完整 ReportDocument JSON，放在一对闭合的 ```json 代码块内，JSON 前后勿追加说明文字。",
  example: SATELLITE_OPERATIONS_REPORT,
} as const;