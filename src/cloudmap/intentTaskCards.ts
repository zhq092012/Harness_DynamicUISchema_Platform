/**
 * 7310「分析关系图」意图分析列 5 个任务节点的业务卡片 mock 数据。
 * 仅在 VITE_CLOUDMAP_LOCAL_DEMO=1 时由 CloudMapWorkspace 使用，7104 不受影响。
 */
export interface IntentTaskCard {
  tone: "slate" | "orange-dashed" | "orange" | "purple";
  ordinal?: string;
  tag: string;
  status: string;
  statusTone: "muted" | "warning" | "accent" | "success";
  title: string;
  subtitle: string;
  metrics: Array<{ label: string; value: string; tone?: "danger" | "accent" }>;
  fields: Array<{ label: string; value: string }>;
  subTitle: string;
  subItems: Array<{ done: boolean; text: string }>;
  subFoot?: string;
  footer?: string;
}

/** 键为意图分析阶段任务 id，与节点 outputKey 前缀（如 intent.track）对应。 */
export const intentTaskCards: Record<string, IntentTaskCard> = {
  "intent.track": {
    tone: "slate", tag: "异常簇输入", status: "簇已确认", statusTone: "muted",
    title: "扎哈尔-纳里曼设施监视簇",
    subtitle: "2个异常成员 · 关键设施 / 战前侦察节律 / 电磁特征前移",
    metrics: [
      { label: "成员", value: "2 个" },
      { label: "簇置信度", value: "78%", tone: "danger" },
      { label: "最高威胁", value: "高 86", tone: "danger" },
    ],
    fields: [
      { label: "共同特征", value: "关键设施 / 战前侦察节律 / 电磁特征前移" },
      { label: "主异常", value: "ANO-20261021-002 · 扎哈尔空域 ISR 高频侦察" },
      { label: "簇依据", value: "同源 / 同区域 / 同时间窗 / 同对象" },
    ],
    subTitle: "异常侧 P0 结果 · 3/3",
    subItems: [
      { done: true, text: "P0-1/2 接入与聚簇 · 关键设施 / 战前侦察节律 / 电磁特征前移" },
      { done: true, text: "P0-3 征候初判 · 对关键设施实施战前侦察与目标确认" },
      { done: true, text: "P0-4/5 属性与编组 · 装备 无人机航空器系统（UAS）· 小型侦…" },
    ],
  },
  "intent.site": {
    tone: "orange-dashed", ordinal: "①", tag: "打击要地候选", status: "候选", statusTone: "muted",
    title: "F-STG-01 · 我方战略要地 01",
    subtitle: "可能性 高 · 系统主判 K · 战略要地",
    metrics: [
      { label: "可能性", value: "高", tone: "danger" },
      { label: "认知", value: "K", tone: "accent" },
    ],
    fields: [
      { label: "要地类型", value: "战略要地" },
      { label: "主判依据", value: "证据交叉印证" },
    ],
    subTitle: "子分析 · 2/4",
    subItems: [
      { done: true, text: "1.1 敌方行动轨迹分析" },
      { done: true, text: "1.2 敌方打击要地分析" },
      { done: false, text: "1.3 敌方打击要地认知分类与组合" },
    ],
    subFoot: "余 2 项待执行",
    footer: "◇ 待确认组合",
  },
  "intent.cognitive": {
    tone: "orange", ordinal: "①", tag: "打击要地组合", status: "已确认", statusTone: "muted",
    title: "战略主链 · 4 个要地",
    subtitle: "3 类阵地/资产 · 4 个要地 · 认知 K/K/K/K · 关联 5 条",
    metrics: [
      { label: "要地", value: "4 个" },
      { label: "认知", value: "K/K/K/K" },
      { label: "关联", value: "5 条" },
    ],
    fields: [
      { label: "组内排序", value: "待 1.4 自动排序" },
      { label: "覆盖", value: "3 类阵地/资产 · 4 个要地" },
    ],
    subTitle: "子分析 · 3/5",
    subItems: [
      { done: true, text: "1.1 敌方行动轨迹分析" },
      { done: true, text: "1.2 敌方打击要地分析" },
      { done: true, text: "1.3 敌方打击要地认知分类与组合" },
      { done: false, text: "1.4 打击要地组合与要地目标排序" },
    ],
    subFoot: "余 1 项待执行",
  },
  "intent.rank": {
    tone: "orange", ordinal: "①", tag: "打击要地组合", status: "已排序", statusTone: "accent",
    title: "战略主链 · 4 个要地",
    subtitle: "3 类阵地/资产 · 4 个要地 · 认知 K/K/K/K · 关联 5 条",
    metrics: [
      { label: "要地", value: "4 个" },
      { label: "认知", value: "K/K/K/K" },
      { label: "关联", value: "5 条" },
    ],
    fields: [
      { label: "组内排序", value: "F-POS-04→F-POS-12→F-STG-01…" },
      { label: "覆盖", value: "3 类阵地/资产 · 4 个要地" },
    ],
    subTitle: "子分析 · 4/5",
    subItems: [
      { done: true, text: "1.1 敌方行动轨迹分析" },
      { done: true, text: "1.2 敌方打击要地分析" },
      { done: true, text: "1.3 敌方打击要地认知分类与组合" },
      { done: true, text: "1.4 打击要地组合与要地目标排序" },
      { done: false, text: "1.5 构想意图推断" },
    ],
  },
  "intent.infer": {
    tone: "purple", ordinal: "①", tag: "构想意图", status: "已完成", statusTone: "success",
    title: "构想意图 A · 战略主链",
    subtitle: "构想意图已确立 · 待进入行动计划",
    metrics: [
      { label: "排序", value: "4 项" },
      { label: "认知", value: "K" },
      { label: "MAAP", value: "待生成" },
    ],
    fields: [
      { label: "组内排序", value: "F-POS-04→F-POS-12→F-STG-01…" },
      { label: "认知选用", value: "未选用" },
    ],
    subTitle: "子分析 · 5/5",
    subItems: [
      { done: true, text: "1.1 敌方行动轨迹分析" },
      { done: true, text: "1.2 敌方打击要地分析" },
      { done: true, text: "1.3 敌方打击要地认知分类与组合" },
      { done: true, text: "1.4 打击要地组合与要地目标排序" },
      { done: true, text: "1.5 构想意图推断" },
    ],
  },
};
