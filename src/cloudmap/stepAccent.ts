/** 分类色：异常列为浅黄，其余步骤/列统一青色；红方/蓝方业务色与状态色另行编码。 */
export const ANOMALY_ACCENT = "#f5d16b";
export const STEP_ACCENT = "#22d3ee";

/** 7310 本地演示业务色：蓝方 / 红方 / 评估报告。 */
export const BLUE_SIDE_ACCENT = "#409eff";
export const RED_SIDE_ACCENT = "#f56c6c";
export const ASSESSMENT_ACCENT = "#67c23a";

const localFlowDemoEnabled = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_CLOUDMAP_LOCAL_DEMO === "1";

/** 7310 五流程节点对应的业务分类色。 */
export const LOCAL_FLOW_STAGE_ACCENTS: Record<string, string> = {
  "intent-analysis": ASSESSMENT_ACCENT,
  "blue-action-plan": BLUE_SIDE_ACCENT,
  "blue-plan-finalize": BLUE_SIDE_ACCENT,
  "red-plan-analysis": RED_SIDE_ACCENT,
  "comprehensive-assessment": ASSESSMENT_ACCENT,
};

/** 7310 五流程节点对应的 data-kind 分类（供主题语义色与图谱样式使用）。 */
export const LOCAL_FLOW_STAGE_KINDS: Record<string, string> = {
  "intent-analysis": "assessment",
  "blue-action-plan": "blue",
  "blue-plan-finalize": "blue",
  "red-plan-analysis": "red",
  "comprehensive-assessment": "assessment",
};

/** 列 0 为异常事件，其余列为分析步骤；7310 本地演示按业务分类着色，7104 保持一致。 */
export function stepAccent(index: number, stepId?: string): string {
  if (localFlowDemoEnabled) {
    if (stepId && LOCAL_FLOW_STAGE_ACCENTS[stepId]) return LOCAL_FLOW_STAGE_ACCENTS[stepId];
    return index === 0 ? ANOMALY_ACCENT : STEP_ACCENT;
  }
  return index === 0 ? ANOMALY_ACCENT : STEP_ACCENT;
}

/** 取 7310 流程节点的业务分类色；非本地演示或未匹配时回退默认步骤色。 */
export function localFlowStageAccent(stepId: string): string {
  return localFlowDemoEnabled ? LOCAL_FLOW_STAGE_ACCENTS[stepId] ?? STEP_ACCENT : STEP_ACCENT;
}
