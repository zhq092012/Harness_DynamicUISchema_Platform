/**
 * 是否像「业务报告」类自然语言请求（非单一图表/页面建站）。
 *
 * @param message - 用户原文
 */
export function isBusinessReportRequest(message: string): boolean {
  const text = message.trim();
  if (!text) {
    return false;
  }
  if (
    /生成页面|建站|仪表盘|监控大屏|做大屏|画个图|单独.*图|只要.*柱状图|只要.*饼图/.test(
      text,
    ) &&
    !/报告/.test(text)
  ) {
    return false;
  }
  return /报告|汇总成文|整理成.*报告|运行情况分析|态势.*报告|卫星态势报告|风险评估|任务执行.*总结|对比.*方案.*报告|business-report/i.test(
    text,
  );
}

/**
 * 报告意图是否优先于图谱等特殊 UI 意图。
 * 用户同时提到「报告」与「关系图」时仍走报告路径。
 *
 * @param message - 用户原文
 */
export function shouldPreferBusinessReportIntent(message: string): boolean {
  return isBusinessReportRequest(message);
}