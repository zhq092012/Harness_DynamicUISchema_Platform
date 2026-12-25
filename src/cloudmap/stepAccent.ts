/** 分类色：异常列为浅黄，其余步骤/列统一青色；红方/蓝方业务色与状态色另行编码。 */
export const ANOMALY_ACCENT = "#f5d16b";
export const STEP_ACCENT = "#22d3ee";

/** 列 0 为异常事件，其余列为分析步骤。 */
export function stepAccent(index: number): string {
  return index === 0 ? ANOMALY_ACCENT : STEP_ACCENT;
}
