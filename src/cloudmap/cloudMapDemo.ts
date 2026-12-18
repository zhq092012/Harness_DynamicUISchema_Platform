import { z } from "zod";
import { floodObservations } from "@/cloudmap/cloudMapFloodFixtures";

export const demoStages = [
  { id: "target-profile", label: "目标判性", question: "本次分组依据和反证是什么？", action: "执行目标判性" },
  { id: "corridor", label: "通道分析", question: "这些观测在何处、何时重合？", action: "生成通道摘要" },
  { id: "plan-analysis", label: "作战计划分析", question: "哪些演示前提还需核验？", action: "分析预置想定" },
  { id: "converge", label: "意图汇聚", question: "为什么归入同一个想定？", action: "汇聚候选想定" },
  { id: "blue", label: "蓝方方案生成", question: "蓝方草案采用了哪些证据和假设？", action: "生成蓝方方案" },
  { id: "red", label: "红方方案生成", question: "红方草案对应哪一版蓝方草案？", action: "生成红方方案" },
  { id: "assessment", label: "综合评估", question: "综合评估还有哪些待确认事项？", action: "生成综合评估" },
] as const;

const field = z.tuple([z.string().min(1), z.string().min(1)]);
const child = z.strictObject({
  id: z.string(), type: z.string(), section: z.string(), name: z.string(), fields: z.array(field),
});
const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const sample = z.strictObject({ time: z.number().int(), coordinate: position });
const anomaly = z.strictObject({
  id: z.string(), name: z.string(), type: z.string(), regionId: z.string(), summary: z.string(),
  source: z.string(), window: z.string(), equipment: z.array(z.string()),
  coordinate: position, segments: z.array(z.array(sample).min(2)).optional(),
  track: z.array(position).min(2).optional(),
});
const node = z.strictObject({
  id: z.string(), type: z.string(), name: z.string(), anomaly: z.string(),
  summary: z.string(), status: z.string(), level: z.string(), fields: z.array(field),
  children: z.array(child), gap: z.string(), source: z.string(),
  fromGroups: z.array(z.string()).optional(), fromCorridors: z.array(z.string()).optional(),
  fromPlans: z.array(z.string()).optional(), equipment: z.array(z.string()).optional(),
  competitors: z.array(z.string()).optional(),
});
const revision = node.extend({
  stage: z.number().int().min(0).max(6), version: z.number().int().positive(),
  ref: z.string(), sourceRefs: z.array(z.string()).min(1), stale: z.boolean(), querySnapshotId: z.string().optional(),
});
export const demoSessionSchema = z.strictObject({
  schemaVersion: z.literal(1), run: z.number().int().positive(), serial: z.number().int().nonnegative(),
  batch: z.array(z.string()), selected: z.array(z.string()), artifacts: z.array(revision),
});

export type DemoArtifact = z.infer<typeof revision>;
export type DemoSession = z.infer<typeof demoSessionSchema>;
export type DemoObservation = z.infer<typeof anomaly>;
type DemoNode = z.infer<typeof node>;

const startTime = Date.UTC(2026, 1, 28, 8, 0);
const samples = (points: [number, number, number][]) => points.map(([minute, lon, lat]) => ({
  time: startTime + minute * 60_000, coordinate: [lon, lat],
}));

// Synthetic field values in the reference's id/type/name/fields/children and upstream-reference format.
export const demoAnomalies = z.array(anomaly).parse([
  { id: "AN-DEMO-01", name: "浮标巡检记录时间偏移", type: "观测异常", regionId: "AREA-A",
    summary: "两路演示日志的时间标记相差两个采样周期，位置变化仍与巡检登记一致。",
    source: "演示数据包 / 浮标巡检日志", window: "08:00–08:50 UTC",
    equipment: ["EQ-01 巡检平台", "EQ-02 浮标终端"], coordinate: [-33.25, 29.55],
    segments: [samples([[0, -33.25, 29.55], [5, -33.12, 29.68], [10, -33, 29.78]]),
      samples([[25, -32.75, 29.78], [35, -32.58, 29.71], [50, -32.4, 29.66]])] },
  { id: "AN-DEMO-02", name: "水文终端上报中断", type: "覆盖缺口", regionId: "AREA-A",
    summary: "样例终端在巡检时段暂停上报，邻近设备仍连续记录，需核验终端时钟。",
    source: "演示数据包 / 水文终端状态", window: "08:10–08:25 UTC",
    equipment: ["EQ-02 浮标终端"], coordinate: [-32.88, 29.49] },
  { id: "AN-DEMO-03", name: "外海测绘回线重复", type: "活动复核", regionId: "AREA-B",
    summary: "两份测绘日志的部分路线重合，登记表提供了常规复测这一解释。",
    source: "演示数据包 / 测绘班次登记", window: "08:05–08:40 UTC",
    equipment: ["EQ-03 测绘平台"], coordinate: [-32.9, 30.14],
    track: [[-32.9, 30.14], [-32.65, 30.24], [-32.35, 30.29], [-32.24, 30.18]] },
  { id: "AN-DEMO-04", name: "联合记录标识不一致", type: "来源冲突", regionId: "AREA-B",
    summary: "测绘登记与回传索引对同一批次使用了不同标识，需要查阅原始台账。",
    source: "演示数据包 / 回传索引", window: "08:30–08:45 UTC",
    equipment: ["EQ-03 测绘平台", "EQ-04 回传终端"], coordinate: [-32.44, 30.08] },
]);

const [buoy, terminal, survey, index] = demoAnomalies;
const seed = (id: string, type: string, name: string, level: string, summary: string, gap: string,
  rootIds: string[], fields: [string, string][], children: [string, string, string][],
): DemoNode => node.parse({
  id, type, name, level, summary, gap, anomaly: rootIds.join(","), status: "待复核",
  source: "内置演示案例 · 北大西洋观测复核",
  fields, children: children.map(([section, label, value], i) => ({
    id: `${id}-${i + 1}`, type: "review-item", section, name: label, fields: [[label, value]],
  })),
});

const targetGroups = [
  { ...seed("TG-01", "target-group", "巡检与终端异常编组", "编组 · 关注异常",
    "记录缺口与时间偏移在同一观测时段出现，建议联合复核。",
    "需核实两路日志时间基准是否独立。", [buoy.id, terminal.id],
    [["假设性质", "时钟偏移或采样暂停"], ["关联装备", "EQ-01 / EQ-02"], ["互斥假设", "终端配置差异"]],
    [["装备判性", "主要成员", "巡检平台与浮标终端"], ["编组补全", "反证", "邻近终端同步记录"]]),
    equipment: ["EQ-01", "EQ-02"], competitors: ["终端配置差异"] },
  { ...seed("TG-02", "target-group", "测绘复线与索引编组", "编组 · 常规活动待确认",
    "复线符合常规复测登记，批次标识需要补证。",
    "回传索引与原始测绘批次尚未对齐。", [survey.id, index.id],
    [["假设性质", "常规复测"], ["关联装备", "EQ-03 / EQ-04"], ["互斥假设", "索引重复"]],
    [["装备判性", "主要成员", "测绘平台与回传终端"], ["编组补全", "反证", "批次标识不一致"]]),
    equipment: ["EQ-03", "EQ-04"], competitors: ["索引重复"] },
];

const corridors = [
  { ...seed("CG-01", "corridor-group", "跨区域观测窗口", "通道分析组 · 时段重合",
    "两组观测在部分历史时段重合，可用于比较两种记录口径。",
    "观测重合不代表两组活动存在因果联系。", [], [["覆盖区域", "AREA-A、AREA-B"], ["时间范围", "08:05–08:40 UTC"]],
    [["区域", "观测窗口", "以样例的日志记录为准"], ["覆盖缺口", "未观测区段", "08:10–08:25 UTC"]]),
    fromGroups: ["TG-01", "TG-02"] },
  { ...seed("CG-02", "corridor-group", "巡检记录与缺测区段", "通道分析组 · 单域复核",
    "巡检轨迹分为两段，段间保留观测空窗。",
    "两段之间没有演示样点。", [], [["覆盖区域", "AREA-A"], ["轨迹口径", "分段插值"]],
    [["轨迹", "区段表示", "保留原始观测区段和缺测边界"]]),
    fromGroups: ["TG-01"] },
];

const plans = [
  { ...seed("PG-01", "plan-group", "想定审查 · 时间基准复核", "作战计划组 · 教学审查",
    "从两个观测摘要检查日志时基、来源和缺测影响。", "需补两份原始时钟校准记录。", [],
    [["想定前提", "同一时基可比较"], ["证据缺口", "校准记录待补"]],
    [["前提审查", "支持依据", "共同时间窗"], ["替代解释", "竞争假设", "可能源于终端配置"], ["复核", "验收条件", "两份独立时间记录一致"]]),
    fromCorridors: ["CG-01", "CG-02"] },
  { ...seed("PG-02", "plan-group", "想定审查 · 记录身份复核", "作战计划组 · 教学审查",
    "用已登记的例行活动校验记录对象和批次关联。", "需补原始批次台账。", [],
    [["想定前提", "跨来源指向同一批次"], ["替代解释", "登记和回传编号独立"]],
    [["前提审查", "支持依据", "测绘登记与复线重合"], ["复核", "验收条件", "匹配批次和采集时段"]]),
    fromCorridors: ["CG-01"] },
];

const intents = plans.map((plan, index) => ({
  ...seed(`C-0${index + 1}`, "intent-cluster", index ? "记录身份复核想定" : "时间基准复核想定",
    "汇聚 · 候选想定", plan.summary, plan.gap, [],
    [["汇聚主题", index ? "记录身份" : "时间基准"], ["入选条件", "保留原始引用与竞争解释"]],
    [["汇聚结果", "待确认事项", plan.gap]]), fromPlans: [plan.id],
}));

const upstreamIds = (item: DemoNode) => item.fromGroups ?? item.fromCorridors ?? item.fromPlans ?? item.anomaly.split(",");
export const demoEvidence = (ids: string[]) => [...demoAnomalies, ...floodObservations].filter((item) => ids.includes(item.id));
export const demoRootIds = (item: DemoNode) => item.anomaly.split(",").filter(Boolean);

export function createDemoSession(run = 1, batch = demoAnomalies.map((item) => item.id)): DemoSession {
  return { schemaVersion: 1, run, serial: 0, batch, selected: [], artifacts: [] };
}

export function restoreDemoSession(value: string | null): DemoSession {
  try {
    const result = demoSessionSchema.safeParse(JSON.parse(value ?? "null"));
    if (result.success) {
      const session = result.data;
      const roots = new Set(demoAnomalies.map((item) => item.id));
      const refs = new Map(session.artifacts.map((item) => [item.ref, item]));
      if (session.batch.every((id) => roots.has(id)) && refs.size === session.artifacts.length
        && session.selected.every((ref) => refs.has(ref)) && session.artifacts.every((item) =>
          item.version <= session.serial && item.sourceRefs.every((ref) => item.stage === 0
            ? roots.has(ref) : refs.get(ref)?.stage === item.stage - 1))) return session;
    }
  } catch {
    // A missing or damaged local snapshot falls back to the bundled case.
  }
  return createDemoSession();
}

export const activeArtifacts = (session: DemoSession, stage: number) =>
  session.artifacts.filter((item) => item.stage === stage && !item.stale);

export function stageInputs(session: DemoSession, stage: number) {
  return activeArtifacts(session, stage - 1).filter((item) => session.selected.includes(item.ref));
}

function invalidate(session: DemoSession, removed: string[]) {
  const stale = new Set(removed);
  for (let stage = 0; stage < demoStages.length; stage++) {
    for (const item of activeArtifacts(session, stage)) {
      if (stale.has(item.ref) || item.sourceRefs.some((ref) => stale.has(ref))) {
        item.stale = true;
        stale.add(item.ref);
      }
    }
  }
  session.selected = session.selected.filter((id) => !stale.has(id));
}

export function setDemoBatch(session: DemoSession, id: string, included: boolean) {
  if (included) {
    if (session.batch.includes(id)) return;
    session.batch.push(id);
    const groups = new Set(targetGroups.filter((group) => demoRootIds(group).includes(id)).map((group) => group.id));
    invalidate(session, activeArtifacts(session, 0).filter((item) => groups.has(item.id)).map((item) => item.ref));
  } else {
    session.batch = session.batch.filter((value) => value !== id);
    invalidate(session, [id]);
  }
}

export function selectDemoArtifact(session: DemoSession, item: DemoArtifact, checked: boolean) {
  if (item.stale || item.stage === 6) return;
  const replaced = stageInputs(session, item.stage + 1).filter((entry) =>
    entry.ref === item.ref ? !checked : checked && item.stage >= 3);
  invalidate(session, session.artifacts.filter((entry) =>
    entry.sourceRefs.some((ref) => replaced.some((previous) => previous.ref === ref))).map((entry) => entry.ref));
  session.selected = session.selected.filter((ref) => !replaced.some((entry) => entry.ref === ref));
  if (checked && !session.selected.includes(item.ref)) session.selected.push(item.ref);
}

export function runDemoStage(session: DemoSession, stage: number, querySnapshotId?: string): DemoArtifact[] {
  const inputs = stageInputs(session, stage);
  if (!demoStages[stage] || (stage === 0 ? !session.batch.length : !inputs.length)) return [];
  const fixtures = [targetGroups, corridors, plans, intents][stage];
  const candidates = fixtures ?? inputs.map((parent) => {
    const { label, id } = demoStages[stage];
    const summary = stage === 4 ? "审阅预置想定的观测证据、竞争解释和教学限制。"
      : stage === 5 ? "记录独立核验、监测告警和应急协调的建议。"
      : "核对蓝红版本、证据质量和待复核项。";
    return { ...seed(`${parent.id}-${id.toUpperCase()}`, id, label.replace("生成", "") + " · " + parent.name.split(" · ")[0],
      "文书 · 虚构演示", summary, parent.gap, [], [["关联版本", parent.ref], ["审阅状态", "待人工确认"]],
      [["文书字段", "版本绑定", parent.ref], ["复核范围", "待确认事项", parent.gap]]),
      fromPlans: [parent.id] };
  });
  const usable = stage === 0 ? session.batch.map((id) => ({ id, ref: id, anomaly: id })) : inputs;
  const latest = candidates.flatMap((candidate) => {
    const parents = usable.filter((item) => upstreamIds(candidate).includes(item.id));
    if (!parents.length) return [];
    const version = ++session.serial;
    return [revision.parse({ ...candidate, stage, version, ref: `${candidate.id}@${version}`,
      sourceRefs: parents.map((item) => item.ref), stale: false,
      querySnapshotId: stage === 0 ? querySnapshotId : undefined,
      anomaly: [...new Set(parents.flatMap((item) => item.anomaly.split(",")))].join(","),
    })];
  });
  invalidate(session, activeArtifacts(session, stage).map((item) => item.ref));
  session.artifacts.push(...latest);
  if (stage < 3 || (stage < 6 && latest.length === 1)) session.selected.push(...latest.map((item) => item.ref));
  return latest;
}

export function archiveDemoRun(session: DemoSession) {
  invalidate(session, session.artifacts.map((item) => item.ref));
  session.run++;
  session.batch = demoAnomalies.map((item) => item.id);
}
