/**
 * 7310 本地联调 demo 的「五个流程节点 + 任务链」案例数据。
 *
 * 仅服务于 scripts/cloudmap-local.mts（7310 端口）；7104 端口不读取本模块。
 * 所有正文、表格、图表、图谱均按任务名称确定性 mock，异常列表与轨迹回放
 * 继续复用 scripts/cloudmapLocalDemoData.ts 中的 localAnomalies。
 */
import { localAnomalies } from "./cloudmapLocalDemoData.ts";

export type FlowTaskKind = "normal" | "conflict" | "blue-doc" | "red-doc" | "conclusions";

export type LocalFlowTask = {
  id: string;
  stage: number;
  index: number;
  name: string;
  inputs: string[];
  outputs: string[];
  depends: string[];
  kind: FlowTaskKind;
  /** 输出 key：与 step_done.outputs / presentations 对齐。 */
  outputKey: string;
};

export type LocalFlowStage = {
  step_id: string;
  name: string;
  calls: number;
  outputs: string[];
  requires: string[];
  tasks: LocalFlowTask[];
};

export type LocalConflict = {
  id: string;
  title: string;
  level: "高" | "中" | "低";
  parties: string;
  description: string;
  suggestion: string;
  auto: boolean;
};

export type LocalConclusion = {
  id: string;
  chapter: number;
  chapterTitle: string;
  sourceTask: string;
  text: string;
};

export type LocalPresentation = {
  version: 1;
  revision: number;
  blocks: Array<Record<string, unknown>>;
};

export type LocalStage = {
  step_id: string;
  status: "done";
  outputs: Record<string, string>;
  presentations: Record<string, LocalPresentation>;
  deliverables?: {
    blue_plan: string;
    red_plan: string;
    assessment: Record<string, string>;
  };
};

export type LocalRun = {
  id: string;
  caseName: string;
  anomalies: unknown[];
  revisions: Map<string, number>;
  /** 冲突消解记录：taskId → 已消解冲突 id 列表。 */
  resolvedConflicts: Record<string, string[]>;
  /** 客户勾选写入蓝方方案 18 章节的结论 id。 */
  selectedConclusions: string[];
  /** 蓝方方案是否已完成客户结论写入。 */
  chaptersWritten: boolean;
  createdAt: number;
};

const T = (
  id: string, stage: number, index: number, name: string,
  inputs: string[], outputs: string[], depends: string[] = [], kind: FlowTaskKind = "normal",
): LocalFlowTask => ({
  id, stage, index, name, inputs, outputs, depends, kind,
  outputKey: `${id}.${outputs[0]}`,
});

/** 5 个流程节点与 24 个任务块（竖向链路按 index 顺序连接）。 */
export const localFlowStages: LocalFlowStage[] = [
  {
    step_id: "intent-analysis", name: "意图分析", calls: 5,
    requires: [],
    outputs: ["敌方打击要地候选列表", "敌方意图推断结果列表"],
    tasks: [
      T("intent.track", 0, 1, "敌方行动轨迹分析",
        ["异常输入列表（32 条轨迹异常）", "多源观测：北斗差分 / 视频卡口 / 地面雷达 / 移动端回传"],
        ["敌方打击要地候选列表"]),
      T("intent.site", 0, 2, "敌方打击要地分析",
        ["敌方行动轨迹分析 · 敌方打击要地候选列表", "要地地理与设施属性"],
        ["敌方打击要地候选列表"], ["intent.track"]),
      T("intent.cognitive", 0, 3, "敌方打击要地认知分类与组合",
        ["敌方打击要地分析 · 敌方打击要地候选列表", "认知域分类规则与组合权重"],
        ["敌方打击要地候选列表"], ["intent.site"]),
      T("intent.rank", 0, 4, "打击要地组合与要地目标排序",
        ["敌方打击要地认知分类与组合 · 敌方打击要地候选列表", "目标价值 / 威胁度评分表"],
        ["敌方打击要地候选列表"], ["intent.cognitive"]),
      T("intent.infer", 0, 5, "构想意图推断",
        ["打击要地组合与要地目标排序 · 敌方打击要地候选列表", "作战条令与历史想定样例"],
        ["敌方意图推断结果列表"], ["intent.rank"]),
    ],
  },
  {
    step_id: "blue-action-plan", name: "蓝方行动计划分析", calls: 7,
    requires: ["intent-analysis"],
    outputs: ["需要消解的冲突列表", "蓝方行动计划草案"],
    tasks: [
      T("blue-action.match", 1, 1, "弹目匹配与对象反向补全",
        ["敌方意图推断结果列表", "敌方打击要地候选列表", "弹药 / 平台性能库"],
        ["弹目匹配关系表", "对象反向补全清单"], ["intent.infer"]),
      T("blue-action.package", 1, 2, "任务包计算-冲突消除",
        ["弹目匹配关系表", "对象反向补全清单", "可用兵力与装备台账"],
        ["需要消解的冲突列表", "任务包草案"], ["blue-action.match"], "conflict"),
      T("blue-action.sortie", 1, 3, "架次平衡与空中分配",
        ["任务包草案", "各机型出动上限与战备率"],
        ["架次平衡表", "空中分配方案"], ["blue-action.package"]),
      T("blue-action.wave", 1, 4, "波次与作战节奏",
        ["架次平衡表", "敌方意图推断结果列表"],
        ["波次时序表", "作战节奏基线"], ["blue-action.sortie"]),
      T("blue-action.tanker", 1, 5, "加油保障",
        ["波次时序表", "空中分配方案", "加油机与航线资源"],
        ["加油保障计划", "续航裕度核查表"], ["blue-action.wave"]),
      T("blue-action.sheet", 1, 6, "逐机任务表与空域控制",
        ["加油保障计划", "任务包草案", "空域结构与控制席位"],
        ["逐机任务表", "空域控制方案"], ["blue-action.tanker"]),
      T("blue-action.corridor", 1, 7, "打击通道与进出走廊分析",
        ["逐机任务表", "空域控制方案", "地形与威胁走廊图层"],
        ["打击通道与进出走廊评估"], ["blue-action.sheet"]),
    ],
  },
  {
    step_id: "blue-plan-finalize", name: "蓝方方案定型与成文", calls: 5,
    requires: ["blue-action-plan"],
    outputs: ["需要消解的方案级别冲突列表", "蓝方方案doc"],
    tasks: [
      T("blue-final.maap", 2, 1, "MAAP定型与确认(1:1)",
        ["打击通道与进出走廊评估", "逐机任务表", "空域控制方案"],
        ["MAAP 1:1 定型基线"], ["blue-action.corridor"]),
      T("blue-final.constraint", 2, 2, "约束核查（合格查）",
        ["MAAP 1:1 定型基线", "火力 / 空域 / 保障约束清单"],
        ["约束核查合格表"], ["blue-final.maap"]),
      T("blue-final.conflict", 2, 3, "方案层冲突消除",
        ["约束核查合格表", "MAAP 1:1 定型基线", "配套保障与 C2 约束"],
        ["需要消解的方案级别冲突列表", "方案层消解记录"], ["blue-final.constraint"], "conflict"),
      T("blue-final.support", 2, 4, "配套要点与C2场景裁剪",
        ["方案层消解记录", "C2 场景与指挥关系表"],
        ["配套要点清单", "C2 场景裁剪表"], ["blue-final.conflict"]),
      T("blue-final.document", 2, 5, "蓝方方案文书成文与校验",
        ["配套要点清单", "C2 场景裁剪表", "MAAP 1:1 定型基线", "客户勾选的分析结论"],
        ["蓝方方案doc"], ["blue-final.support"], "blue-doc"),
    ],
  },
  {
    step_id: "red-plan-analysis", name: "红方方案分析", calls: 3,
    requires: ["blue-plan-finalize"],
    outputs: ["红方方案doc"],
    tasks: [
      T("red.defense", 3, 1, "我方要地防护与应对优先级",
        ["蓝方方案doc", "敌方意图推断结果列表", "我方要地防护清单"],
        ["要地防护优先级列表"], ["blue-final.document"]),
      T("red.resource", 3, 2, "红方应对任务与资源门限",
        ["要地防护优先级列表", "红方防空 / 电子对抗资源台账"],
        ["红方应对任务清单", "资源门限表"], ["red.defense"]),
      T("red.document", 3, 3, "多套红方方案文书成文",
        ["红方应对任务清单", "资源门限表", "蓝方方案doc"],
        ["红方方案doc"], ["red.resource"], "red-doc"),
    ],
  },
  {
    step_id: "comprehensive-assessment", name: "综合评估分析", calls: 4,
    requires: ["red-plan-analysis"],
    outputs: ["多蓝×多红结构对照矩阵", "补证建议与结论汇总"],
    tasks: [
      T("assess.matrix", 4, 1, "多蓝×多红结构对照矩阵",
        ["蓝方方案doc", "红方方案doc", "MAAP 1:1 定型基线"],
        ["多蓝×多红结构对照矩阵"], ["red.document"]),
      T("assess.alignment", 4, 2, "时空与态势对齐核查",
        ["多蓝×多红结构对照矩阵", "波次时序表", "轨迹回放与缺测边界"],
        ["时空对齐核查表"], ["assess.matrix"]),
      T("assess.redline", 4, 3, "口径红线与证据缺口复核",
        ["时空对齐核查表", "约束核查合格表", "原始异常台账"],
        ["口径红线与证据缺口清单"], ["assess.alignment"]),
      T("assess.conclusions", 4, 4, "补证建议与结论汇总",
        ["口径红线与证据缺口清单", "多蓝×多红结构对照矩阵", "任务包与方案层消解记录"],
        ["结论清单（供客户勾选写入蓝方方案18章节）", "补证建议"], ["assess.redline"], "conclusions"),
    ],
  },
];

export const flowTaskById = new Map(localFlowStages.flatMap(stage => stage.tasks.map(task => [task.id, task])));
export const flowStageById = new Map(localFlowStages.map(stage => [stage.step_id, stage]));

/** 任务包计算-冲突消除：需要用户选择或自动消解的冲突列表。 */
export const taskPackageConflicts: LocalConflict[] = [
  { id: "CF-PKG-01", title: "同一目标被两个任务包重复分配", level: "高", parties: "任务包 A2 / 任务包 B1",
    description: "要地 T-07 同时进入 A2 与 B1 打击清单，造成弹药与载机双重占用。",
    suggestion: "保留 A2 方案（排序分 92），从 B1 移除该目标并转配备选要地 T-11。", auto: true },
  { id: "CF-PKG-02", title: "载机出动数超出战备上限", level: "高", parties: "第 2 波次 / 机队 S-04",
    description: "第 2 波次计划出动 12 架，机队 S-04 实际可用仅 9 架。",
    suggestion: "将 3 架转入第 3 波次，并由预备机队 S-06 补足 1 架。", auto: true },
  { id: "CF-PKG-03", title: "弹目匹配口径不一致", level: "中", parties: "弹目匹配表 / 对象反向补全清单",
    description: "T-13 在匹配表中登记为压制类弹药，在反向补全清单中登记为精确打击类。",
    suggestion: "按要地认知分类结果统一为精确打击类，回写两条记录。", auto: true },
  { id: "CF-PKG-04", title: "同一空域时段任务重叠", level: "中", parties: "走廊 C-EAST / 走廊 C-NORTH",
    description: "08:20–08:35 两个走廊在交界空域存在 6 分钟重叠占用。",
    suggestion: "将 C-NORTH 进入时刻顺延 6 分钟，保持最小安全间隔。", auto: false },
  { id: "CF-PKG-05", title: "保障资源门限告警", level: "低", parties: "加油保障 / 任务包 B3",
    description: "B3 往返油量裕度 4.2%，低于 6% 的门限要求。",
    suggestion: "为 B3 增加一次空中加油交接点，或将最远目标调整至下一波次。", auto: false },
];

/** 方案层冲突消除：需要用户选择或自动消解的方案级别冲突列表。 */
export const planLevelConflicts: LocalConflict[] = [
  { id: "CF-PLAN-01", title: "MAAP 与约束核查版本不一致", level: "高", parties: "MAAP v1.1 / 约束核查 v1.0",
    description: "MAAP 定型后调整了 2 条进出走廊，约束核查仍引用定型前版本。",
    suggestion: "基于 MAAP v1.1 重跑合格查，并冻结版本引用。", auto: true },
  { id: "CF-PLAN-02", title: "方案文书与 C2 场景裁剪冲突", level: "高", parties: "第 12 章 / C2 裁剪表",
    description: "第 12 章保留联合指挥席位，C2 裁剪表已将该席位降级为协调席位。",
    suggestion: "以 C2 裁剪表为准，同步修订第 12 章表述。", auto: true },
  { id: "CF-PLAN-03", title: "配套要点与加油保障口径不一致", level: "中", parties: "配套要点清单 / 加油保障计划",
    description: "配套要点仍按 2 个加油交接点描述，保障计划已收敛为 3 个。",
    suggestion: "更新配套要点清单为 3 个交接点并补充裕度说明。", auto: true },
  { id: "CF-PLAN-04", title: "证据引用与结论章节编号错位", level: "中", parties: "第 17 章 / 证据缺口清单",
    description: "第 17 章引用缺口编号 G-04，实际缺口清单中对应编号为 G-05。",
    suggestion: "统一为 G-05，并在附录 H 保留旧编号映射。", auto: false },
];

export const conflictsByTask = new Map<string, LocalConflict[]>([
  ["blue-action.package", taskPackageConflicts],
  ["blue-final.conflict", planLevelConflicts],
]);

export const blueChapterTitles = [
  "任务与意图理解", "敌方打击要地与排序", "敌方构想意图判定", "弹目匹配与对象补全",
  "任务包与冲突消解", "架次平衡与空中分配", "波次与作战节奏", "加油与保障安排",
  "逐机任务表与空域控制", "打击通道与进出走廊", "MAAP定型与1:1确认", "约束核查（合格查）",
  "方案层冲突消解", "配套要点与C2场景裁剪", "蓝方方案文书与校验", "红方应对与资源门限对照",
  "综合评估与证据缺口", "结论、补证与签署",
] as const;

/** 18 条可由客户勾选写入蓝方方案对应章节的分析结论。 */
export const flowConclusions: LocalConclusion[] = [
  { id: "CON-01", chapter: 1,  chapterTitle: blueChapterTitles[0],  sourceTask: "intent.infer",
    text: "敌方行动轨迹呈现明显的主攻—牵制双簇特征，主攻方向指向核心走廊东侧，意图在首个波次压制要地 T-01/T-03/T-07。" },
  { id: "CON-02", chapter: 2,  chapterTitle: blueChapterTitles[1],  sourceTask: "intent.rank",
    text: "敌方打击要地候选列表经价值—威胁度联合排序后，T-07、T-03、T-11 位列前三，建议纳入优先防护与反制清单。" },
  { id: "CON-03", chapter: 3,  chapterTitle: blueChapterTitles[2],  sourceTask: "intent.infer",
    text: "构想意图推断结果列表给出两条高置信度想定：A 案为快速压制，B 案为分波次消耗，当前证据更支持 A 案（置信度 0.78）。" },
  { id: "CON-04", chapter: 4,  chapterTitle: blueChapterTitles[3],  sourceTask: "blue-action.match",
    text: "弹目匹配与对象反向补全共闭合 26 组弹目关系，补全 4 个此前未登记的对象实体，命中率约束满足 92%。" },
  { id: "CON-05", chapter: 5,  chapterTitle: blueChapterTitles[4],  sourceTask: "blue-action.package",
    text: "任务包计算识别 5 项冲突，其中 3 项可按默认规则自动消解，2 项需人工确认走廊间隔与加油裕度。" },
  { id: "CON-06", chapter: 6,  chapterTitle: blueChapterTitles[5],  sourceTask: "blue-action.sortie",
    text: "架次平衡后 3 个机队出动率分别为 84%、78%、72%，空中分配无单队过载，预备机队保留 2 架机动余量。" },
  { id: "CON-07", chapter: 7,  chapterTitle: blueChapterTitles[6],  sourceTask: "blue-action.wave",
    text: "波次与作战节奏收敛为 3 个主波次，间隔 18 分钟，首个波次用于压制与通道打开，第二波次完成主目标打击。" },
  { id: "CON-08", chapter: 8,  chapterTitle: blueChapterTitles[7],  sourceTask: "blue-action.tanker",
    text: "加油保障设置 3 个交接点，全部任务往返油量裕度不低于 6.5%，满足门限要求。" },
  { id: "CON-09", chapter: 9,  chapterTitle: blueChapterTitles[8],  sourceTask: "blue-action.sheet",
    text: "逐机任务表与空域控制已完成 31 架次逐机登记，空域席位与走廊时隙无冲突。" },
  { id: "CON-10", chapter: 10, chapterTitle: blueChapterTitles[9],  sourceTask: "blue-action.corridor",
    text: "打击通道与进出走廊分析确认 C-EAST 为主通道、C-NORTH 为备份通道，两通道最小安全间隔 6 分钟。" },
  { id: "CON-11", chapter: 11, chapterTitle: blueChapterTitles[10], sourceTask: "blue-final.maap",
    text: "MAAP 定型与确认(1:1)完成 1:1 校验，31 个架次与 26 组弹目关系均可双向回溯。" },
  { id: "CON-12", chapter: 12, chapterTitle: blueChapterTitles[11], sourceTask: "blue-final.constraint",
    text: "约束核查（合格查）通过 18 项硬约束中的 16 项，剩余 2 项以版本重跑方式闭环。" },
  { id: "CON-13", chapter: 13, chapterTitle: blueChapterTitles[12], sourceTask: "blue-final.conflict",
    text: "方案层冲突消除识别 4 项方案级别冲突，3 项自动消解，1 项证据编号错位需人工确认后归档。" },
  { id: "CON-14", chapter: 14, chapterTitle: blueChapterTitles[13], sourceTask: "blue-final.support",
    text: "配套要点与 C2 场景裁剪将联合指挥席位调整为协调席位，并固化 3 个加油交接点表述。" },
  { id: "CON-15", chapter: 15, chapterTitle: blueChapterTitles[14], sourceTask: "blue-final.document",
    text: "蓝方方案文书成文与校验通过，第 0–18 章及附录 A–H 版本引用与 MAAP v1.1 保持一致。" },
  { id: "CON-16", chapter: 16, chapterTitle: blueChapterTitles[15], sourceTask: "red.resource",
    text: "红方应对任务与资源门限表明，其对核心要地 T-07 的防护优先级最高，可用拦截资源在第三波次后接近门限。" },
  { id: "CON-17", chapter: 17, chapterTitle: blueChapterTitles[16], sourceTask: "assess.redline",
    text: "口径红线与证据缺口复核发现 2 处证据缺口（G-04 走廊间隔、G-05 加油裕度原始报文），均未触及红线。" },
  { id: "CON-18", chapter: 18, chapterTitle: blueChapterTitles[17], sourceTask: "assess.conclusions",
    text: "综合评估建议按 P0/P1 顺序补齐 2 项证据后签署蓝方方案，整体结构对照一致性达到 94%。" },
];

/** 依据任务名称生成稳定伪随机因子，保证同一任务 mock 内容可复现。 */
function seedOf(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return Math.abs(value);
}

const markdownBlock = (id: string, title: string, text: string) => ({
  id, title, type: "markdown", data: { text },
});
const tableBlock = (id: string, title: string, columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>) => ({
  id, title, type: "table", data: { columns, rows },
});
const chartBlock = (id: string, title: string, kind: "bar" | "line", categories: string[], series: Array<{ name: string; values: number[] }>) => ({
  id, title, type: "chart", data: { kind, categories, series },
});
const graphBlock = (id: string, title: string, nodes: Array<{ id: string; label: string; type: string; entityRef?: string }>,
  edges: Array<{ id: string; source: string; target: string; type: string; inferred?: boolean }>) => ({
  id, title, type: "graph", data: { nodes, edges },
});

function conflictRows(conflicts: LocalConflict[], prefix: string) {
  return conflicts.map((item, index) => ({
    id: `${prefix}-R${index + 1}`,
    conflictId: item.id,
    title: item.title,
    level: item.level,
    parties: item.parties,
    suggestion: item.suggestion,
    auto: item.auto ? "可自动消解" : "需人工确认",
  }));
}

/** 按任务名称生成 Markdown 正文与结构化产物块（图表 / 图谱 / 表格 / markdown）。 */
export function buildTaskPresentation(task: LocalFlowTask, revision = 0): LocalPresentation {
  const seed = seedOf(task.name);
  const blocks: Array<Record<string, unknown>> = [];
  const cols = 4 + (seed % 3);
  const dims = ["A 类", "B 类", "C 类", "D 类", "E 类", "F 类"].slice(0, cols);
  const primary = [12 + (seed % 7), 18 + (seed % 9), 9 + (seed % 11), 15 + (seed % 6), 7 + (seed % 8), 11 + (seed % 5)].slice(0, cols);
  const secondary = primary.map((value, index) => Math.max(2, Math.round(value * (0.55 + ((seed >> index) % 4) * 0.12))));
  const kind = /轨迹|走廊|通道|波次|节奏/.test(task.name) ? "line" : "bar";

  blocks.push(markdownBlock(`${task.id}-md`, `${task.name} · 分析说明`, [
    `### ${task.name}`,
    "",
    `**输入**：${task.inputs.join("；")}`,
    "",
    `**产出**：${task.outputs.join("；")}`,
    "",
    `本任务围绕「${task.name}」开展结构化推演，按统一口径对 ${localAnomalies.length} 条异常输入与上游任务产物进行对齐、匹配与校验，形成可回溯的结果清单。`,
    "",
    "| 检验项 | 口径 | 结果 |",
    "| --- | --- | --- |",
    `| 输入完整性 | 上游任务与异常列表全部引用 | ${96 + (seed % 4)}% |`,
    `| 口径一致性 | 时间基准与实体编号统一 | 通过 |`,
    `| 证据可回溯 | 每条结论绑定来源编号 | ${task.depends.length ? `${task.depends.length} 项上游依赖` : "异常输入"} |`,
  ].join("\n")));

  if (task.kind === "conflict") {
    const conflicts = conflictsByTask.get(task.id) ?? [];
    blocks.push(tableBlock(`${task.id}-conflicts`, `${task.name} · 冲突列表`, [
      { key: "id", label: "行号" }, { key: "conflictId", label: "冲突编号" }, { key: "title", label: "冲突事项" },
      { key: "level", label: "级别" }, { key: "parties", label: "冲突双方" },
      { key: "suggestion", label: "消解建议" }, { key: "auto", label: "消解方式" },
    ], conflictRows(conflicts, task.id)));
    blocks.push(graphBlock(`${task.id}-graph`, `${task.name} · 冲突关联图谱`, [
      { id: `${task.id}-root`, label: task.name, type: "任务", entityRef: task.id },
      ...conflicts.map((item, index) => ({
        id: `${task.id}-c${index + 1}`, label: `${item.id} ${item.title}`, type: "冲突项", entityRef: item.id,
      })),
    ], conflicts.map((item, index) => ({
      id: `${task.id}-e${index + 1}`, source: `${task.id}-root`, target: `${task.id}-c${index + 1}`,
      type: item.auto ? "建议自动消解" : "待人工确认", inferred: !item.auto,
    }))));
  } else if (task.kind === "blue-doc" || task.kind === "red-doc") {
    blocks.push(tableBlock(`${task.id}-chapters`, `${task.name} · 章节清单`, [
      { key: "id", label: "序号" }, { key: "chapter", label: "章节" }, { key: "summary", label: "内容要点" },
    ], blueChapterTitles.slice(0, 12).map((title, index) => ({
      id: `${task.id}-ch${index + 1}`, chapter: `第 ${index + 1} 章 · ${title}`,
      summary: `${task.name}按统一模板生成的第 ${index + 1} 章正文与版本引用。`,
    }))));
    blocks.push(chartBlock(`${task.id}-chart`, `${task.name} · 章节完备度`, "bar",
      ["第 1–6 章", "第 7–12 章", "第 13–18 章", "附录 A–H"],
      [{ name: "已校验条目", values: [18, 18, 18, 8] }]));
  } else if (task.kind === "conclusions") {
    blocks.push(tableBlock(`${task.id}-conclusions`, `${task.name} · 结论清单`, [
      { key: "id", label: "行号" }, { key: "conclusionId", label: "结论编号" },
      { key: "chapter", label: "写入章节" }, { key: "text", label: "结论摘要" },
    ], flowConclusions.map((item, index) => ({
      id: `${task.id}-r${index + 1}`, conclusionId: item.id,
      chapter: `第 ${item.chapter} 章 · ${item.chapterTitle}`, text: item.text,
    }))));
    blocks.push(chartBlock(`${task.id}-chart`, `${task.name} · 结论来源分布`, "bar",
      ["意图分析", "蓝方行动计划", "蓝方方案定型", "红方方案分析", "综合评估"],
      [{ name: "结论数", values: [3, 7, 5, 1, 2] }]));
  } else {
    blocks.push(chartBlock(`${task.id}-chart`, `${task.name} · 量化指标`, kind, dims, [
      { name: "主指标", values: primary }, { name: "校核指标", values: secondary },
    ]));
    blocks.push(tableBlock(`${task.id}-table`, `${task.name} · 结果明细`, [
      { key: "id", label: "行号" }, { key: "code", label: "编号" }, { key: "object", label: "对象" },
      { key: "metric", label: "评分" }, { key: "status", label: "状态" },
    ], dims.map((dim, index) => ({
      id: `${task.id}-d${index + 1}`, code: `${task.id.toUpperCase().replace(/\./g, "-")}-${String(index + 1).padStart(2, "0")}`,
      object: `${dim} 样本 ${index + 1}`, metric: primary[index], status: index < 2 ? "已确认" : "待复核",
    }))));
  }

  const graphSuffix = task.kind === "conflict" ? "-conflict" : "";
  if (!graphSuffix) {
    blocks.push(graphBlock(`${task.id}-graph`, `${task.name} · 关联图谱`, [
      { id: `${task.id}-input`, label: task.inputs[0]?.slice(0, 24) || "异常输入", type: "输入", entityRef: `${task.id}-input` },
      { id: `${task.id}-self`, label: task.name, type: "任务", entityRef: task.id },
      ...task.outputs.map((output, index) => ({
        id: `${task.id}-out${index + 1}`, label: output, type: "产出", entityRef: `${task.id}-out${index + 1}`,
      })),
    ], [
      { id: `${task.id}-e-in`, source: `${task.id}-input`, target: `${task.id}-self`, type: "输入" },
      ...task.outputs.map((_, index) => ({
        id: `${task.id}-e-out${index + 1}`, source: `${task.id}-self`, target: `${task.id}-out${index + 1}`,
        type: "产出", inferred: index > 0,
      })),
    ]));
  }
  blocks.push(markdownBlock(`${task.id}-flow-note`, "流程位置与输入输出",
    `**所属流程**：${localFlowStages[task.stage].name}（任务 ${task.index}/${localFlowStages[task.stage].tasks.length}）\n\n` +
    `**上游依赖**：${task.depends.map(id => flowTaskById.get(id)?.name ?? id).join(" → ") || "异常输入列表"}\n\n` +
    `**下游流向**：${stagesOfNext(task.id).map(name => name).join("、") || "最终交付"}`));
  return { version: 1, revision, blocks };
}

function stagesOfNext(taskId: string): string[] {
  return localFlowStages.flatMap(stage => stage.tasks
    .filter(item => item.depends.includes(taskId))
    .map(item => item.name));
}

/** 按任务名称生成 Markdown 正文（供节点属性面板与关系图节点展示）。 */
export function buildTaskMarkdown(task: LocalFlowTask): string {
  const seed = seedOf(task.name);
  return [
    `**${task.name}**`,
    "",
    "## 输入",
    ...task.inputs.map(item => `- ${item}`),
    "",
    "## 产出",
    ...task.outputs.map(item => `- ${item}`),
    "",
    "## 处理要点",
    `围绕「${task.name}」按统一口径完成数据对齐、指标计算与冲突校核；本任务共核验 ${18 + seed % 12} 条记录，通过率 ${96 + seed % 4}%。`,
    task.kind === "conflict"
      ? `识别出 ${(conflictsByTask.get(task.id) ?? []).length} 项待消解冲突，需由用户勾选或执行自动消解。`
      : `结果写入「${task.outputs[0]}」，并绑定上游来源编号供后续任务回溯。`,
    "",
    "## 结论摘要",
    `任务「${task.name}」形成的结果满足下游输入要求，证据链完整；未闭环项已登记在证据缺口清单中。`,
  ].join("\n");
}

/** 生成蓝方方案 18 章节正文；客户勾选的结论按章节号写入对应章节。 */
export function buildBluePlan(selectedConclusionIds: readonly string[] = [], resolved: Record<string, string[]> = {}): string {
  const selected = new Set(selectedConclusionIds);
  const resolvedCount = Object.values(resolved).reduce((sum, list) => sum + list.length, 0);
  const chapters: string[] = [
    "## 第 0 章 · 报告总则与执行摘要",
    "本蓝方方案基于 5 个流程节点、24 个任务块与 32 条轨迹异常输入生成，覆盖意图分析、蓝方行动计划分析、蓝方方案定型与成文、红方方案分析、综合评估分析全链路。",
    `当前客户已勾选 ${selected.size} / ${flowConclusions.length} 条结论写入第 1–18 章；累计消解 ${resolvedCount} 项冲突，所有结论均可回溯到具体任务与异常编号。`,
  ];
  for (let chapter = 1; chapter <= 18; chapter += 1) {
    const title = blueChapterTitles[chapter - 1];
    const conclusion = flowConclusions.find(item => item.chapter === chapter);
    const lines = [
      `## 第 ${chapter} 章 · ${title}`,
      `本章对应流程任务「${conclusion?.sourceTask ? flowTaskById.get(conclusion.sourceTask)?.name ?? conclusion.sourceTask : title}」的分析结论与版本引用，按统一口径引用上游产物。`,
    ];
    if (conclusion && selected.has(conclusion.id)) {
      lines.push(`【客户勾选结论 · ${conclusion.id}】 ${conclusion.text}`);
    } else {
      lines.push("（客户尚未勾选本章结论；可在「综合评估分析 → 补证建议与结论汇总」中勾选后写入。）");
    }
    chapters.push(lines.join("\n\n"));
  }
  chapters.push(
    "## 附录 A · 术语与缩略语",
    "MAAP：多用途空中任务计划；C2：指挥与控制；T-xx：打击要地编号；CF-PKG / CF-PLAN：任务包 / 方案层冲突编号；CON-xx：客户可勾选结论编号。",
    "## 附录 B · 数据源与字段字典",
    "异常输入保留 id、type、time、object、desc、source、regionId、severity 与 mapReplay 字段；任务产物保留输出 key、输入依赖与版本修订号。",
    "## 附录 C · 五流程 24 任务对照",
    localFlowStages.map(stage => `${stage.name}（${stage.tasks.length} 项）：${stage.tasks.map(task => task.name).join("、")}`).join("\n\n"),
    "## 附录 D · 冲突消解台账",
    [...taskPackageConflicts, ...planLevelConflicts].map(item => {
      const done = Object.values(resolved).some(list => list.includes(item.id));
      return `| ${item.id} | ${item.title} | ${item.level} | ${done ? "已消解" : "待确认"} |`;
    }).join("\n"),
    "## 附录 E · 轨迹回放与缺测边界说明",
    "每条异常均附带 MapReplay 轨迹（分段插值或 GeoJSON 多线段），回放保留原始采样时间戳与缺测边界，不做隐式连接。",
    "## 附录 F · 自动核验与人工复核分界",
    "自动核验覆盖格式、时标、去重、弹目匹配与版本一致性；人工复核覆盖冲突选择、证据缺口与结论勾选。",
    "## 附录 G · 处置任务与责任人",
    "P0 由任务包计算席位完成高等级冲突消解；P1 由方案定型席位完成方案层冲突与 C2 场景裁剪；P2 由综合评估席位完成补证与结论归档。",
    "## 附录 H · 修订与版本记录",
    "v1.0：基于 5 流程 24 任务生成蓝方方案底稿；客户勾选结论写入后生成 v1.1 并保留 v1.0 引用。",
  );
  return chapters.join("\n\n");
}

export function buildRedPlan(): string {
  return [
    "## 第 0 章 · 独立复核视角",
    "本红方方案从对抗视角审视蓝方 MAAP 与要地防护优先级，重点检验波次间隔、通道重叠与加油保障裕度的稳健性。",
    "## 第 1 章 · 我方要地防护与应对优先级",
    "红方将 T-07、T-03、T-01 列为一级防护要地，优先配置拦截与电子对抗资源；对蓝方第一波次压制方向设置前置警示。",
    "## 第 2 章 · 红方应对任务与资源门限",
    "按 3 个波次分配拦截资源，第三波次后可用拦截弹接近 62% 门限，需在第二波次末完成补给或轮换。",
    "## 第 3 章 · 多套红方方案文书成文",
    "形成 R-A（重点防护）、R-B（机动拦截）、R-C（电子压制优先）三套红方应对方案，供综合评估进行多蓝×多红结构对照。",
    "## 第 4 章 · 复核通过条件",
    "在走廊间隔与加油裕度原始报文补齐前，红方对蓝方第一波次成功率保持区间估计，不采用单点结论。",
  ].join("\n\n");
}

export function buildAssessment(): Record<string, string> {
  return {
    consistency: "蓝方 5 流程 24 任务产出与 MAAP v1.1、约束核查合格表及 18 章节引用一致；2 项需人工确认的冲突已显式标记。",
    adversary: "红方三套方案覆盖重点防护、机动拦截与电子压制；指出 C-EAST 走廊间隔与 B3 加油裕度需在第三波次前补证。",
    summary: "建议先完成 2 项证据缺口补证，再由客户勾选分析结论写入蓝方方案第 1–18 章并签署归档。",
  };
}

/** 构建某个流程节点的 step_done 结果（outputs + presentations + 最终交付物）。 */
export function buildFlowStage(stepId: string,
  run: Pick<LocalRun, "revisions" | "resolvedConflicts" | "selectedConclusions" | "chaptersWritten">,
  revisionOverride?: number): LocalStage {
  const stage = flowStageById.get(stepId);
  if (!stage) throw new Error(`未知流程节点：${stepId}`);
  const revision = revisionOverride ?? run.revisions.get(stepId) ?? 0;
  const outputs: Record<string, string> = {};
  const presentations: Record<string, LocalPresentation> = {};

  for (const task of stage.tasks) {
    const key = task.outputKey;
    outputs[key] = buildTaskMarkdown(task);
    const presentation = buildTaskPresentation(task, revision);
    if (task.kind === "conflict" && run.resolvedConflicts[task.id]?.length) {
      const resolved = new Set(run.resolvedConflicts[task.id]);
      const table = presentation.blocks.find(block => block.id === `${task.id}-conflicts`) as
        | { type: "table"; data: { rows: Array<Record<string, unknown>> } } | undefined;
      if (table?.type === "table" && Array.isArray(table.data.rows)) {
        table.data.rows = table.data.rows.map(row => ({
          ...row,
          auto: resolved.has(String(row.conflictId)) ? "已消解" : "待消解",
        }));
      }
    }
    if (task.kind === "blue-doc" && run.chaptersWritten) {
      outputs[key] = buildTaskMarkdown(task) + `\n\n## 客户勾选写入结果\n\n已写入 ${run.selectedConclusions.length} 条结论至蓝方方案第 1–18 章。`;
    }
    presentations[key] = presentation;
  }

  const isLast = stepId === localFlowStages.at(-1)?.step_id;
  return {
    step_id: stepId, status: "done", outputs, presentations,
    ...(isLast ? { deliverables: {
      blue_plan: buildBluePlan(run.selectedConclusions, run.resolvedConflicts),
      red_plan: buildRedPlan(),
      assessment: buildAssessment(),
    } } : {}),
  };
}

export function flowStatus(id: string, run: LocalRun) {
  const current = localFlowStages.find(stage => !run.revisions.has(stage.step_id));
  return {
    run_id: id, case_name: run.caseName, anomalies: run.anomalies,
    status: current ? "ready" : "done", current_step: current?.step_id ?? "",
    done_calls: run.revisions.size, total_calls: localFlowStages.length,
    steps: localFlowStages.map(stage => ({
      step_id: stage.step_id, name: stage.name, calls: stage.calls,
      outputs: stage.outputs, requires: stage.requires,
      tasks: stage.tasks,
      status: run.revisions.has(stage.step_id) ? "done" : "pending",
    })),
  };
}

/** 7310 专属交互状态快照：冲突消解与结论勾选。 */
export function flowInteractionState(run: LocalRun) {
  return {
    runId: run.id,
    resolvedConflicts: run.resolvedConflicts,
    selectedConclusions: run.selectedConclusions,
    chaptersWritten: run.chaptersWritten,
    conclusions: flowConclusions,
    conflicts: Object.fromEntries([...conflictsByTask].map(([taskId, list]) => [taskId, list])),
    bluePlan: buildBluePlan(run.selectedConclusions, run.resolvedConflicts),
    redPlan: buildRedPlan(),
  };
}
