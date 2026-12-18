import { z } from "zod";
import { createDemoSession, demoAnomalies, demoSessionSchema, restoreDemoSession } from "@/cloudmap/cloudMapDemo";
import { floodBounds, floodDatasetVersion, floodObservations, floodWindow } from "@/cloudmap/cloudMapFloodFixtures";

export const defaultFocusAreas = ["态势变化", "异常征候", "设施与装备动态", "通航与港口动态", "情报汇总"];
export const topicTypes = ["例行观察", "异常复核", "专题汇总", "其他"] as const;
export const windowUnits = { hour: "小时", day: "天", week: "周" } as const;
const durations = { hour: 3_600_000, day: 86_400_000, week: 604_800_000 };
export const anomalyQuestion = "在所选战场与主题的约束下，演示记录中有哪些态势异常？";
const datasetVersion = "north-atlantic-demo-20260228";
const units = z.enum(["hour", "day", "week"]);
const duration = z.strictObject({ amount: z.number().int().positive().max(999), unit: units });
const draftDuration = duration.extend({ amount: z.number().nullable() });
const bbox = z.strictObject({ west: z.number().nullable(), south: z.number().nullable(), east: z.number().nullable(), north: z.number().nullable() });
const areaSchema = z.strictObject({ west: z.number().min(-180).max(180), south: z.number().min(-90).max(90),
  east: z.number().min(-180).max(180), north: z.number().min(-90).max(90) })
  .refine((a) => a.west < a.east && a.south < a.north);
const interval = z.strictObject({ start: z.iso.datetime(), end: z.iso.datetime() })
  .refine((value) => value.start < value.end);
const tags = z.array(z.string().min(1));
const topic = z.strictObject({
  id: z.string(), battlefieldId: z.string(), name: z.string(), purpose: z.string(), type: z.enum(topicTypes),
  focusAreas: tags, keywords: tags, participants: z.strictObject({ red: tags, blue: tags }), observationWindow: draftDuration,
});
const battlefield = z.strictObject({
  id: z.string(), name: z.string(), bounds: bbox, focusAreas: tags, keywords: tags,
  scenario: z.literal("flood").optional(),
  /** SDK 预设案例 id（japan_exercise / epic_roar），用于深度分析自动选中案例。 */
  presetId: z.string().optional(),
  timeRange: z.strictObject({ mode: z.enum(["absolute", "recent"]), start: z.string(), end: z.string(), recent: draftDuration }),
  topics: z.array(topic), selectedTopicId: z.string().nullable(),
  locked: z.strictObject({ at: z.iso.datetime(), window: interval }).nullable(),
});
const snapshotSchema = z.strictObject({
  id: z.string(), battlefieldId: z.string(), topicId: z.string(), submittedAt: z.iso.datetime(),
  battlefield, topic, window: interval, question: z.literal(anomalyQuestion), datasetVersion: z.string(),
  status: z.enum(["loading", "success", "empty", "error"]), anomalyIds: tags, error: z.string(),
  attempt: z.number().int().positive(),
});
const runSchema = z.strictObject({ snapshot: snapshotSchema, analysis: demoSessionSchema });
const storeSchema = z.strictObject({
  version: z.literal(2), battlefields: z.array(battlefield), runs: z.array(runSchema), legacy: demoSessionSchema.nullable(),
  current: z.union([z.string(), z.null()]), nextRun: z.number().int().positive(),
});

export type DemoBounds = z.infer<typeof areaSchema>;
export type DemoBattlefield = z.infer<typeof battlefield>;
export type DemoTopic = z.infer<typeof topic>;
export type DemoQuerySnapshot = z.infer<typeof snapshotSchema>;
export type DemoPreparation = z.infer<typeof storeSchema>;

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function splitDemoTags(value: string) {
  return [...new Set(value.split(/[,，]/).map((item) => item.trim()).filter(Boolean))];
}

export function validDemoBounds(value: DemoBattlefield["bounds"]): DemoBounds | null {
  const result = areaSchema.safeParse(value);
  return result.success ? result.data : null;
}

function localInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function createBattlefield(): DemoBattlefield {
  return { id: newId(), name: "", bounds: { west: null, south: null, east: null, north: null },
    timeRange: { mode: "recent", start: "", end: "", recent: { amount: 24, unit: "hour" } },
    focusAreas: [], keywords: [], topics: [], selectedTopicId: null, locked: null };
}

export function addDemoTopic(area: DemoBattlefield): DemoTopic | undefined {
  if (area.locked) return;
  const item: DemoTopic = { id: newId(), battlefieldId: area.id, name: "", purpose: "", type: topicTypes[0],
    focusAreas: [], keywords: [], participants: { red: [], blue: [] }, observationWindow: { amount: 2, unit: "hour" } };
  area.topics.push(item);
  area.selectedTopicId = item.id;
  return item;
}

/** SDK preset.case_name 与战场案例一一对应。 */
export const exerciseBattlefields = [
  { id: "japan_exercise", name: "铁穹-2026 IRON DOME（演习虚构）· 蓝方=日美 / 红方=朝鲜（防御）",
    bounds: { west: -33.5, south: 29.3, east: -32, north: 30.5 },
    red: ["朝鲜"], blue: ["日本", "美国"],
    topics: [
      { name: "空中与导弹异常复核", purpose: "复核空中目标与导弹活动征候", focusAreas: ["异常征候"], keywords: ["浮标"] },
      { name: "通道与情报汇总复核", purpose: "核验通道动态与情报回传记录", focusAreas: ["通航与港口动态"], keywords: ["测绘"] },
    ] },
  { id: "epic_roar", name: "史诗怒吼 EPIC ROAR（演习虚构）· 蓝方=美以 / 红方=伊朗（防御）",
    bounds: { west: -33.5, south: 29.3, east: -32, north: 30.5 },
    red: ["伊朗"], blue: ["美国", "以色列"],
    topics: [
      { name: "空中与导弹异常复核", purpose: "复核空中目标与导弹活动征候", focusAreas: ["异常征候"], keywords: ["浮标"] },
      { name: "通道与情报汇总复核", purpose: "核验通道动态与情报回传记录", focusAreas: ["通航与港口动态"], keywords: ["测绘"] },
    ] },
] as const;

/** 加载 SDK 预设对应的战场案例：写入 case_name、参演方，并联动 SDK preset id。 */
export function loadExerciseBattlefield(area: DemoBattlefield, presetId: string) {
  if (area.locked) return;
  const exercise = exerciseBattlefields.find((item) => item.id === presetId) ?? exerciseBattlefields[0];
  delete area.scenario;
  const example = createBattlefield();
  Object.assign(area, example, { id: area.id, presetId: exercise.id, name: exercise.name,
    bounds: { ...exercise.bounds },
    focusAreas: ["异常征候", "通航与港口动态"],
    timeRange: { ...example.timeRange, mode: "absolute",
      start: localInput(new Date("2026-02-28T08:00:00Z")), end: localInput(new Date("2026-02-28T09:00:00Z")) } });
  for (const topicDef of exercise.topics) {
    Object.assign(addDemoTopic(area)!, { ...topicDef, type: "异常复核",
      participants: { red: [...exercise.red], blue: [...exercise.blue] } });
  }
  area.selectedTopicId = area.topics[0].id;
}

/** 兼容既有演示入口：默认加载铁穹-2026。 */
export function loadDemoBattlefield(area: DemoBattlefield) {
  loadExerciseBattlefield(area, "japan_exercise");
}

export function loadIronDomeBattlefield(area: DemoBattlefield) {
  loadExerciseBattlefield(area, "japan_exercise");
}

export function loadEpicRoarBattlefield(area: DemoBattlefield) {
  loadExerciseBattlefield(area, "epic_roar");
}

export function loadFloodBattlefield(area: DemoBattlefield) {
  if (area.locked) return;
  const example = createBattlefield();
  Object.assign(area, example, {
    id: area.id, scenario: "flood", name: "青溪镇 · 虚构洪涝应急演练", bounds: { ...floodBounds },
    timeRange: { ...example.timeRange, mode: "absolute", start: localInput(new Date(floodWindow.start)),
      end: localInput(new Date(floodWindow.end)) },
  });
  Object.assign(addDemoTopic(area)!, { name: "道路积水复核", purpose: "复核模拟道路通行记录", keywords: ["道路"] });
  Object.assign(addDemoTopic(area)!, { name: "安置点登记复核", purpose: "复核模拟安置容量", keywords: ["安置"] });
  area.selectedTopicId = area.topics[0].id;
}

/**
 * 只保留 SDK 预设对应的两个案例：按 presetId 去重，丢弃洪涝/草稿/旧版演示记录。
 * 旧存档中同一案例可能存在多份（含已锁定副本），优先保留有运行记录的那个。
 */
function normalizeExerciseStore(state: DemoPreparation): DemoPreparation {
  const hasRun = (id: string) => state.runs.some(({ snapshot }) => snapshot.battlefieldId === id);
  const rank = (area: DemoBattlefield) => (area.locked ? 2 : 0) + (hasRun(area.id) ? 1 : 0);
  const candidates = [...state.battlefields].sort((a, b) => rank(b) - rank(a));
  const kept: DemoBattlefield[] = [];
  const used = new Set<string>();

  for (const exercise of exerciseBattlefields) {
    const match = candidates.find((area) => !used.has(area.id) && (
      area.presetId === exercise.id || area.name === exercise.name
      || area.name.startsWith(exercise.id === "japan_exercise" ? "铁穹" : "史诗怒吼")
      || (area.name === "北大西洋历史观测演示" && exercise.id === "japan_exercise")
    ));
    if (match) {
      match.name = exercise.name;
      match.presetId = exercise.id;
      delete match.scenario;
      used.add(match.id);
      kept.push(match);
    } else {
      const area = createBattlefield();
      loadExerciseBattlefield(area, exercise.id);
      used.add(area.id);
      kept.push(area);
    }
  }

  const keepIds = new Set(kept.map((area) => area.id));
  const presetById = new Map(kept.map((area) => [area.id, area]));
  state.runs = state.runs.filter(({ snapshot }) => {
    if (!keepIds.has(snapshot.battlefieldId)) return false;
    const area = presetById.get(snapshot.battlefieldId)!;
    snapshot.battlefield.name = area.name;
    snapshot.battlefield.presetId = area.presetId;
    delete snapshot.battlefield.scenario;
    return true;
  });
  state.battlefields = kept;
  state.current = state.current && keepIds.has(state.current) ? state.current : kept[0].id;
  state.legacy = null;
  return state;
}

export function restoreDemoPreparation(value: string | null, legacyValue: string | null): DemoPreparation {
  try {
    const state = storeSchema.parse(JSON.parse(value ?? "null"));
    return normalizeExerciseStore(state);
  } catch {
    const battlefields = exerciseBattlefields.map((exercise) => {
      const area = createBattlefield();
      loadExerciseBattlefield(area, exercise.id);
      return area;
    });
    // 旧版演示记录不再作为可选战场展示，仅保留运行编号连续性。
    const legacyRun = legacyValue ? restoreDemoSession(legacyValue)?.run ?? 0 : 0;
    return { version: 2, battlefields, current: battlefields[0].id, runs: [], legacy: null, nextRun: legacyRun + 1 };
  }
}

function areaWindow(area: DemoBattlefield, now: number) {
  if (area.locked) return area.locked.window;
  const range = area.timeRange;
  const recent = range.mode === "recent" ? duration.safeParse(range.recent) : null;
  if (recent && !recent.success) throw new Error("最近时长须为 1 至 999 的整数。");
  const end = recent ? now : Date.parse(range.end);
  const start = recent ? end - recent.data.amount * durations[recent.data.unit] : Date.parse(range.start);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) throw new Error("请选择有效时间，且开始时间须早于结束时间。");
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

export function validateDemoBattlefield(area: DemoBattlefield) {
  if (!area.name.trim()) throw new Error("请填写战场名称。");
  if (!validDemoBounds(area.bounds)) throw new Error("请填写合法经纬度。西界须小于东界，南界须小于北界。");
  areaWindow(area, Date.now());
}

export function prepareDemoQuery(store: DemoPreparation, area: DemoBattlefield, topicId: string, now = Date.now()) {
  const existing = store.runs.find(({ snapshot }) => snapshot.battlefieldId === area.id && snapshot.topicId === topicId);
  if (existing) return { run: existing, created: false };
  validateDemoBattlefield(area);
  const selected = area.topics.find((item) => item.id === topicId);
  if (!selected || selected.battlefieldId !== area.id || !selected.name.trim() || !selected.purpose.trim()) {
    throw new Error("请选择主题，并填写名称和关注目的。");
  }
  if (area.topics.some((item) => !item.name.trim() || !item.purpose.trim() || !duration.safeParse(item.observationWindow).success)) {
    throw new Error("请补全本战场下所有主题的名称、关注目的和观察窗口，或移除未完成的主题。");
  }
  const observation = duration.parse(selected.observationWindow);
  const submittedAt = new Date(now).toISOString();
  const window = areaWindow(area, now);
  const observationStart = Math.max(Date.parse(window.start), Date.parse(window.end) - observation.amount * durations[observation.unit]);
  const locked = area.locked ?? { at: submittedAt, window };
  const snapshot = snapshotSchema.parse({
    id: newId(), battlefieldId: area.id, topicId, submittedAt,
    battlefield: { ...area, selectedTopicId: topicId, locked },
    topic: selected, window: { start: new Date(observationStart).toISOString(), end: window.end },
    question: anomalyQuestion, datasetVersion: area.scenario === "flood" ? floodDatasetVersion : datasetVersion,
    status: "loading", anomalyIds: [], error: "", attempt: 1,
  });
  area.locked = locked;
  area.selectedTopicId = topicId;
  store.runs.push({ snapshot, analysis: createDemoSession(store.nextRun++, []) });
  return { run: store.runs[store.runs.length - 1], created: true };
}

// Metadata for the bundled fictional civil-observation fixtures, independent of display text.
const fixtureEdits = [
  { focus: ["异常征候", "设施与装备动态"], keywords: ["浮标", "巡检", "时间基准"], start: "08:00", end: "08:50" },
  { focus: ["异常征候", "设施与装备动态"], keywords: ["浮标", "水文", "观测缺口"], start: "08:10", end: "08:25" },
  { focus: ["通航与港口动态", "态势变化"], keywords: ["测绘", "复线", "通航公告"], start: "08:05", end: "08:40" },
  { focus: ["通航与港口动态", "情报汇总"], keywords: ["测绘", "登记", "回传"], start: "08:30", end: "08:45" },
];
const matches = (filters: string[], values: string[]) => !filters.length
  || filters.some((filter) => values.includes(filter.toLocaleLowerCase()));

export function matchDemoAnomalies(snapshot: DemoQuerySnapshot): string[] {
  const { battlefield: area, topic: theme, window } = snapshot;
  const bounds = areaSchema.parse(area.bounds);
  if (snapshot.datasetVersion === floodDatasetVersion) {
    return floodObservations.filter((item) => {
      const [lon, lat] = item.coordinate;
      return lon >= bounds.west && lon <= bounds.east && lat >= bounds.south && lat <= bounds.north
        && item.observedAt.start <= window.end && item.observedAt.end >= window.start
        && matches(area.focusAreas, [item.category]) && matches(theme.focusAreas, [item.category])
        && matches(area.keywords, item.keywords) && matches(theme.keywords, item.keywords);
    }).map((item) => item.id);
  }
  return demoAnomalies.filter((item, index) => {
    const [lon, lat] = item.coordinate;
    const fixture = fixtureEdits[index];
    return lon >= bounds.west && lon <= bounds.east && lat >= bounds.south && lat <= bounds.north
      && `2026-02-28T${fixture.start}:00.000Z` <= window.end && `2026-02-28T${fixture.end}:00.000Z` >= window.start
      && matches(area.focusAreas, fixture.focus) && matches(theme.focusAreas, fixture.focus)
      && matches(area.keywords, fixture.keywords) && matches(theme.keywords, fixture.keywords);
  }).map((item) => item.id);
}

export async function executeDemoQuery(snapshot: DemoQuerySnapshot, simulateFailure = false) {
  const attempt = snapshot.attempt;
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (snapshot.status !== "loading" || snapshot.attempt !== attempt) return;
  try {
    if (simulateFailure) throw new Error("演示查询失败，可按已锁定条件重试。");
    snapshot.anomalyIds = matchDemoAnomalies(snapshot);
    snapshot.status = snapshot.anomalyIds.length ? "success" : "empty";
  } catch (error) {
    snapshot.status = "error";
    snapshot.error = error instanceof Error ? error.message : "查询失败。";
  }
}
