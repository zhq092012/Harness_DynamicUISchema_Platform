import { SATELLITE_OPERATIONS_REPORT_JSON } from "../../src/examples/reports/satelliteOperationsReport.ts";
import { DEFAULT_UI_SCHEMA_JSON } from "../../src/schema/uiSchema.ts";
import { businessReportManifest } from "../../server/businessReportManifest.ts";

/**
 * 标准 Harness chat 完成响应：字符串 final_answer（UI Schema）。
 * 字段与项目 agentProxy / extractUiSchemaText 联调一致：status、final_answer、tool_calls、steps、elapsed、messages。
 */
export const HARNESS_UI_SCHEMA_DONE = {
  status: "done",
  steps: 6,
  tool_calls: 4,
  elapsed: 18.2,
  final_answer: DEFAULT_UI_SCHEMA_JSON,
  messages: [
    { role: "user", content: "生成默认页" },
    { role: "assistant", content: DEFAULT_UI_SCHEMA_JSON },
  ],
  trace: [],
  usage: {},
} as const;

/**
 * 标准报告完成响应。
 */
export const HARNESS_REPORT_DONE = {
  status: "done",
  steps: 10,
  tool_calls: 7,
  elapsed: 92.1,
  final_answer: SATELLITE_OPERATIONS_REPORT_JSON,
  messages: [
    { role: "user", content: "生成卫星运行情况分析报告" },
    { role: "assistant", content: "```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```" },
  ],
  trace: [
    { tool: "get_business_report_definition" },
    { tool: "get_ui_data_sources" },
  ],
} as const;

/**
 * final_answer 为说明文字 + 不完整围栏；完整 JSON 在本轮 assistant message（来自真实联调形态）。
 */
export function buildHarnessReportMessagesFallbackResponse() {
  const reportInMessage = "```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```";
  return {
    status: "done",
    steps: 11,
    tool_calls: 8,
    elapsed: 52.07,
    final_answer: "说明如下。\n```json\n",
    messages: [
      { role: "user", content: "上一轮" },
      { role: "assistant", content: "旧内容" },
      { role: "user", content: "生成卫星运行情况分析报告" },
      { role: "assistant", content: reportInMessage },
    ],
    trace: [{ tool_name: "get_business_report_definition" }],
  };
}

/**
 * final_answer 为对象形式（部分上游可能直接返回 JSON 对象）。
 */
export function buildHarnessReportObjectFinalAnswerResponse() {
  return {
    status: "done",
    tool_calls: 5,
    final_answer: JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON),
    messages: [],
  };
}

/**
 * 多轮会话：历史 assistant 带旧报告，本轮仅工具 Manifest，不得误取历史报告。
 */
/**
 * 真实形态：无根级 final_answer，产物在 turns[].fullContent。
 */
export function buildHarnessReportTurnsFullContentResponse() {
  const reportInTurn =
    "```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```";
  return {
    conversationId: "conv_turns_report",
    title: "卫星运行情况分析报告",
    messageCount: 2,
    turns: [
      {
        messageId: "msg_a96fe439e84c",
        role: "assistant",
        status: "done",
        toolCalls: 0,
        trace: [],
        fullContent: reportInTurn,
        userGoalPreview: "生成卫星运行情况分析报告",
      },
    ],
  };
}

/**
 * conv_a618c1467639 形态：metric-group 使用 value:null 表示缺失数据。
 */
export function buildHarnessReportNullMetricTurnsResponse() {
  const doc = JSON.parse(SATELLITE_OPERATIONS_REPORT_JSON) as Record<string, unknown>;
  const sections = doc.sections as Array<Record<string, unknown>>;
  const overview = sections[0];
  const blocks = overview!.blocks as Array<Record<string, unknown>>;
  const metricGroup = blocks.find((b) => b.type === "metric-group");
  if (metricGroup && Array.isArray(metricGroup.items)) {
    metricGroup.items = (metricGroup.items as Array<Record<string, unknown>>).map((item) => ({
      ...item,
      value: null,
    }));
  }
  const reportInTurn = "```json\n" + JSON.stringify(doc) + "\n```";
  return {
    status: "done",
    conversationId: "conv_a618c1467639",
    messageCount: 2,
    turns: [
      {
        messageId: "msg_8f792f793fcd",
        role: "assistant",
        status: "done",
        toolCalls: 8,
        trace: [],
        fullContent: reportInTurn,
        userGoalPreview: "请生成一份卫星态势分析报告",
      },
    ],
  };
}

/**
 * turns[]：最新 turn 无有效 JSON，不得回退 user 文本。
 */
export function buildHarnessReportTurnsNoJsonResponse() {
  return {
    conversationId: "conv_no_json",
    turns: [
      { role: "user", fullContent: "请生成报告" },
      {
        role: "assistant",
        status: "done",
        fullContent: "好的，正在处理",
      },
    ],
  };
}

/**
 * turns[]：UI Schema 在 fullContent。
 */
export function buildHarnessUiSchemaTurnsResponse() {
  return {
    status: "done",
    turns: [
      {
        role: "assistant",
        status: "done",
        fullContent: DEFAULT_UI_SCHEMA_JSON,
      },
    ],
  };
}

/**
 * turns[] 多轮：不得误取旧报告。
 */
export function buildHarnessReportTurnsStaleTrapResponse() {
  return {
    conversationId: "conv_turns_stale",
    turns: [
      {
        role: "assistant",
        status: "done",
        fullContent: "```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```",
      },
      { role: "user", fullContent: "生成新报告" },
      {
        role: "assistant",
        status: "done",
        fullContent: "```json\n" + JSON.stringify(businessReportManifest, null, 2) + "\n```",
      },
    ],
  };
}

export function buildHarnessStaleReportTrapResponse() {
  return {
    status: "done",
    tool_calls: 3,
    final_answer: "已完成工具调用。",
    messages: [
      { role: "user", content: "第一次要报告" },
      {
        role: "assistant",
        content: "```json\n" + SATELLITE_OPERATIONS_REPORT_JSON + "\n```",
      },
      { role: "user", content: "生成卫星运行情况分析报告" },
      {
        role: "assistant",
        content: "```json\n" + JSON.stringify(businessReportManifest, null, 2) + "\n```",
      },
    ],
  };
}