/**
 * 7310「分析关系图」蓝方方案定型与成文 / 红方方案分析 / 综合评估分析三列任务节点的业务卡片 mock 数据。
 * 每个阶段共用同一套基础设计，仅任务内容、状态与子分析进度不同。
 * 仅在 VITE_CLOUDMAP_LOCAL_DEMO=1 时由 CloudMapWorkspace 使用，7104 不受影响。
 */
export interface StageTaskCard {
  tone: "blue" | "red" | "slate";
  ordinal: string;
  tag: string;
  status: string;
  statusTone: "muted" | "warning" | "accent" | "success";
  title: string;
  subtitle: string;
  metrics: Array<{ label: string; value: string; tone?: "danger" | "accent" | "warning" }>;
  fields: Array<{ label: string; value: string }>;
  subTitle: string;
  subItems: Array<{ done: boolean; text: string }>;
  actions?: string[];
}

const done = (text: string) => ({ done: true, text });
const todo = (text: string) => ({ done: false, text });

/** ③ 蓝方方案定型与成文：5 个子任务 */
const BLUE_FINAL_SUBS = [
  "3.1 MAAP 定型与确认（1:1）",
  "3.2 约束核查（含约束合格查收口）",
  "3.3 方案层冲突消除（成文前收口）",
  "3.4 SPINS、防御待命、TST、配套要点与 C2 场景裁剪",
  "3.5 蓝方方案文书成文与合规校验",
];
const BLUE_ACTIONS = ["查看方案文书", "地图态势", "红蓝对照"];

function blueFinalCard(
  progress: number, status: string, statusTone: StageTaskCard["statusTone"],
  subtitle: string, document: string, maap: string, conflict: string, conflictTone: "danger" | "accent" | undefined,
  constraint: string,
): StageTaskCard {
  return {
    tone: "blue", ordinal: "③", tag: "蓝方最终方案", status, statusTone,
    title: "构想意图 A · 战略主链",
    subtitle,
    metrics: [
      { label: "文书", value: document },
      { label: "定型 MAAP", value: maap },
      { label: "方案冲突", value: conflict, tone: conflictTone },
    ],
    fields: [
      { label: "定型对应", value: "v0.7.1 · 1:1:1" },
      { label: "约束核查", value: constraint },
    ],
    subTitle: `子分析 · ${progress}/5`,
    subItems: BLUE_FINAL_SUBS.map((text, index) => index < progress ? done(text) : todo(text)),
    actions: BLUE_ACTIONS,
  };
}

/** ④ 红方方案分析：3 个子任务 */
const RED_PLAN_SUBS = [
  "4.1 我方要地防护与应对优先级排序",
  "4.2 红方应对任务与资源门限生成",
  "4.3 多套红方方案文书成文",
];

function redPlanCard(
  progress: number, status: string, statusTone: StageTaskCard["statusTone"],
  subtitle: string, priority: string, document: string, documentTone: "warning" | "accent",
  point: string,
): StageTaskCard {
  return {
    tone: "red", ordinal: "④", tag: "红方最终方案", status, statusTone,
    title: "构想意图 A · 战略主链",
    subtitle,
    metrics: [
      { label: "防护优先级", value: priority, tone: "accent" },
      { label: "文书状态", value: document, tone: documentTone },
    ],
    fields: [{ label: "防护要点", value: point }],
    subTitle: `子分析 · ${progress}/3`,
    subItems: RED_PLAN_SUBS.map((text, index) => index < progress ? done(text) : todo(text)),
    actions: BLUE_ACTIONS,
  };
}

/** ⑤ 综合评估分析：4 个子任务 */
const ASSESS_SUBS = [
  "5.1 多蓝 × 多红结构对照矩阵",
  "5.2 时空与态势对齐核查",
  "5.3 口径红线与证据缺口复核",
  "5.4 补证建议与结论汇总",
];
const ASSESS_CONCLUSION = "`AssessmentMatrix.cell[]`; 对表 26 (5:...";

function assessCard(
  progress: number, status: string, statusTone: StageTaskCard["statusTone"],
  subtitle: string, gaps: string, blocks: string, conclusion: string,
): StageTaskCard {
  return {
    tone: "slate", ordinal: "⑤", tag: "综合评估", status, statusTone,
    title: "多蓝 × 多红结构对照",
    subtitle,
    metrics: [
      { label: "对照", value: "4 蓝 × 4 红" },
      { label: "缺口", value: gaps, tone: "accent" },
      { label: "阻断", value: blocks, tone: "accent" },
    ],
    fields: [{ label: "评估结论", value: conclusion }],
    subTitle: `子分析 · ${progress}/4`,
    subItems: ASSESS_SUBS.map((text, index) => index < progress ? done(text) : todo(text)),
  };
}

/** 键为对应阶段任务 outputKey 的两段前缀，例如 blue-final.maap。 */
export const stageTaskCards: Record<string, StageTaskCard> = {
  "blue-final.maap": blueFinalCard(1, "进行中", "accent",
    "MAAP 1:1 定型基线已锁定", "编制中", "v0.7.1", "待核查", undefined, "待收口"),
  "blue-final.constraint": blueFinalCard(2, "进行中", "accent",
    "火力 / 空域 / 保障约束合格查收口", "16 章草稿", "v0.7.1", "核查中", "danger", "收口中"),
  "blue-final.conflict": blueFinalCard(3, "进行中", "accent",
    "方案层冲突已消解 · 成文前收口", "16 章拟稿", "v0.7.1", "已消解", "accent", "已合格"),
  "blue-final.support": blueFinalCard(4, "进行中", "accent",
    "配套要点与 C2 场景裁剪完成", "16 章 + 附录", "v0.7.1", "已消解", "accent", "已收口"),
  "blue-final.document": blueFinalCard(5, "已完成", "success",
    "16 章 + 附录已成文 · 校验通过", "16 章 + 附录", "v0.7.1", "已消解", "accent", "已收口"),

  "red.defense": redPlanCard(1, "进行中", "accent",
    "我方要地防护与应对优先级排序中", "排序中", "待生成", "warning",
    "我方要地防护与应对优先级按套号对齐中"),
  "red.resource": redPlanCard(2, "进行中", "accent",
    "防护优先级已排序 · 应对任务与资源门限生成", "已排序", "生成中", "warning",
    "我方要地防护与应对优先级已按套号对齐"),
  "red.document": redPlanCard(3, "已完成", "success",
    "防护优先级已排序 · 按套号逐套成文", "已排序", "待授权", "warning",
    "我方要地防护与应对优先级已按套号对齐"),

  "assess.matrix": assessCard(1, "进行中", "accent",
    "4 蓝 × 4 红 · 结构对照矩阵构建中", "核查中", "核查中", "`AssessmentMatrix.cell[]`; 对表 26 构建中"),
  "assess.alignment": assessCard(2, "进行中", "accent",
    "4 蓝 × 4 红 · 缺口 2 类 · 阻断 0 项", "2 类", "0 项", ASSESS_CONCLUSION),
  "assess.redline": assessCard(3, "进行中", "accent",
    "4 蓝 × 4 红 · 口径红线与证据缺口已复核", "0 类", "0 项", ASSESS_CONCLUSION),
  "assess.conclusions": assessCard(4, "已完成", "success",
    "4 蓝 × 4 红 · 缺口 0 类 · 阻断 0 项", "0 类", "0 项", ASSESS_CONCLUSION),
};
