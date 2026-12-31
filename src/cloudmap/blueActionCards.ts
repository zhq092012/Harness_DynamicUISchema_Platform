/**
 * 7310「分析关系图」蓝方行动计划分析列 7 个任务节点的业务卡片 mock 数据。
 * 仅在 VITE_CLOUDMAP_LOCAL_DEMO=1 时由 CloudMapWorkspace 使用，7104 不受影响。
 */
export interface BlueActionCard {
  ordinal: string;
  tag: string;
  status: string;
  statusTone: "muted" | "accent" | "success";
  title: string;
  subtitle: string;
  metrics: Array<{ label: string; value: string; tone?: "danger" | "accent" }>;
  gap: string;
  subTitle: string;
  subItems: Array<{ done: boolean; text: string }>;
  subFoot?: string;
}

const SUB_1 = "2.1 弹目匹配与蓝方编组对象反向补全";
const SUB_2 = "2.2 任务包计算 · 重复努力与冲突消除";
const SUB_3 = "2.3 架次平衡与空中分配";
const SUB_4 = "2.4 波次与作战节奏";
const SUB_5 = "2.5 加油保障";
const SUB_6 = "2.6 ATO 逐机任务表（航路卡）与空域控制";
const SUB_61 = "2.6.1 打击通道与进出空域走廊分析（孙子级）";

const done = (text: string) => ({ done: true, text });
const todo = (text: string) => ({ done: false, text });

function makeCard(
  version: string, resolved: boolean, status: string, statusTone: BlueActionCard["statusTone"],
  gap: string, subTitle: string, subItems: BlueActionCard["subItems"], subFoot?: string,
): BlueActionCard {
  return {
    ordinal: "②", tag: "行动计划", status, statusTone,
    title: "构想意图 A · 战略主链",
    subtitle: `唯一 MAAP ${version} · ${resolved ? "任务包冲突已消解" : "待确认任务包冲突"}`,
    metrics: [
      { label: "MAAP", value: version },
      { label: "任务包冲突", value: resolved ? "已消解" : "待确认", tone: resolved ? "accent" : "danger" },
      { label: "约束核查", value: "待核查" },
    ],
    gap, subTitle, subItems, subFoot,
  };
}

/** 键为蓝方行动计划分析阶段节点 outputKey 前缀。 */
export const blueActionCards: Record<string, BlueActionCard> = {
  "blue-action.match": makeCard("v0.0", false, "未开始", "muted", "无缺口与阻断", "子分析 · 0/2", [todo(SUB_1)], "余 6 项待执行"),
  "blue-action.package": makeCard("v0.2", false, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 1/3", [done(SUB_1), todo(SUB_2)], "余 5 项待执行"),
  "blue-action.sortie": makeCard("v0.3", true, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 2/4", [done(SUB_1), done(SUB_2), todo(SUB_3)], "余 4 项待执行"),
  "blue-action.wave": makeCard("v0.4", true, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 3/5", [done(SUB_1), done(SUB_2), done(SUB_3), todo(SUB_4)], "余 3 项待执行"),
  "blue-action.tanker": makeCard("v0.5", true, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 4/6", [done(SUB_1), done(SUB_2), done(SUB_3), done(SUB_4), todo(SUB_5)], "余 2 项待执行"),
  "blue-action.sheet": makeCard("v0.6", true, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 5/7", [done(SUB_1), done(SUB_2), done(SUB_3), done(SUB_4), done(SUB_5), todo(SUB_6)], "余 1 项待执行"),
  "blue-action.corridor": makeCard("v0.7", true, "进行中", "accent", "缺口 6 类 · 阻断 0 项", "子分析 · 6/7", [done(SUB_1), done(SUB_2), done(SUB_3), done(SUB_4), done(SUB_5), done(SUB_6), todo(SUB_61)]),
  /** 截图第 8 张完成态快照，保留供后续切换使用。 */
  "blue-action.completed": makeCard("v0.7.1", true, "已完成", "success", "缺口 6 类 · 阻断 0 项", "子分析 · 7/7",
    [done(SUB_1), done(SUB_2), done(SUB_3), done(SUB_4), done(SUB_5), done(SUB_6), done(SUB_61)]),
};
