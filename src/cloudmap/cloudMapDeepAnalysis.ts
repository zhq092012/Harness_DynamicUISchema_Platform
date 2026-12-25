/**
 * 云图接入 deep-analysis SDK 的领域适配层。
 *
 * SDK 只负责 HTTP + SSE + 事件归约；这里负责：
 * 1. 把现有云图的异常/产物映射成 SDK 的 anomalies 入参；
 * 2. 把 SDK 的 15 步映射到现有 7 步分析流程（含前置「异常输入」列）；
 * 3. 把 step_done 的 key → 正文映射回现有关系图节点；
 * 4. 把 deliverables 交给现有文书模板与 DOCX 导出。
 */
import "../../agent/deep-analysis-sdk.js";
import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, type ComputedRef } from "vue";
import { z } from "zod";
import { parseCloudMapNodeInspectorContent } from "@/cloudmap/cloudMapNodeInspectorParse";
import { mergeCloudMapPresentations, readCloudMapPresentations, type CloudMapPresentation } from "../../shared/cloudMapPresentation";
import { businessFetch, businessJson } from "@/cloudmap/businessApi";

/** SDK 15 步的固定顺序（来自 bootstrap.contract.step_ids）。 */
export const DEEP_ANALYSIS_STEP_ORDER = [
  "s0",
  "s1",
  "s2",
  "s3a",
  "s3b",
  "s3c",
  "s4",
  "s5_role",
  "blue_chapters",
  "s5_check",
  "red_role",
  "red_chapters",
  "red_check",
  "assess",
  "total",
] as const;

export type DeepAnalysisStepId = (typeof DEEP_ANALYSIS_STEP_ORDER)[number];

/**
 * SDK 步骤与现有云图设计的绑定关系。
 * localStage = -1 表示前置「异常输入」列；0–6 对应 demoStages。
 */
export interface DeepAnalysisStepBinding {
  /** SDK step_id。 */
  id: string;
  /** 现有流程中的归属列：-1 前置，0–6 七步。 */
  localStage: number;
  /** 在现有设计里的展示名。 */
  localLabel: string;
  /** 本步输入如何由现有云图数据组成。 */
  inputMapping: string;
  /** 本步输出如何落入现有云图设计。 */
  outputMapping: string;
}

/** 15 步 → 7 步的输入/输出映射表。 */
export const DEEP_ANALYSIS_STEP_BINDINGS: Record<DeepAnalysisStepId, DeepAnalysisStepBinding> = {
  s0: {
    id: "s0", localStage: -1, localLabel: "异常输入",
    inputMapping: "分析栏勾选的异常 → anomalies[{id, source, time, object, desc}]",
    outputMapping: "S0.snapshot / S0.validate → 查询快照、证据口径（知识溯源面板）",
  },
  s1: {
    id: "s1", localStage: 0, localLabel: "目标判性",
    inputMapping: "S0.snapshot + 本次异常 ID",
    outputMapping: "S1.rol_air / rol_ground / rol_rocket / rol_ew / characterize → 目标判性产物",
  },
  s2: {
    id: "s2", localStage: 1, localLabel: "通道分析",
    inputMapping: "S0.snapshot、S1.characterize、S1.rol_air",
    outputMapping: "S2.corridor / validate / rol_sea → 通道摘要节点",
  },
  s3a: {
    id: "s3a", localStage: 2, localLabel: "作战计划分析",
    inputMapping: "S1.characterize、S2.corridor、S2.validate",
    outputMapping: "S3a.intent → 意图候选",
  },
  s3b: {
    id: "s3b", localStage: 2, localLabel: "作战计划分析",
    inputMapping: "S1.rol_ground、S1.rol_rocket、S3a.intent",
    outputMapping: "S3b.weapon_target → 装备/目标对应关系",
  },
  s3c: {
    id: "s3c", localStage: 2, localLabel: "作战计划分析",
    inputMapping: "S1.rol_air、S1.rol_ew、S2.rol_sea、S3b.weapon_target",
    outputMapping: "S3c.support → 保障条件",
  },
  s4: {
    id: "s4", localStage: 3, localLabel: "意图汇聚",
    inputMapping: "S3a.intent、S3b.weapon_target、S3c.support",
    outputMapping: "S4.aggregate / validate → 汇聚想定，作为蓝红方案输入",
  },
  s5_role: {
    id: "s5_role", localStage: 4, localLabel: "蓝方方案生成",
    inputMapping: "S4.aggregate、S4.validate",
    outputMapping: "S5.rol_chapter → 蓝方参谋章节",
  },
  blue_chapters: {
    id: "blue_chapters", localStage: 4, localLabel: "蓝方方案生成",
    inputMapping: "S5.rol_chapter + S4 汇聚版本",
    outputMapping: "BLUE.ch.0–18 / A–H、S5.plan_doc → 蓝方方案文书",
  },
  s5_check: {
    id: "s5_check", localStage: 4, localLabel: "蓝方方案生成",
    inputMapping: "S5.plan_doc、S0.snapshot",
    outputMapping: "S5.rebuild → 校验重建版本，供红方引用",
  },
  red_role: {
    id: "red_role", localStage: 5, localLabel: "红方方案生成",
    inputMapping: "S5.plan_doc、S4.aggregate、S5.rebuild",
    outputMapping: "RED.role.* → 红方参谋判断",
  },
  red_chapters: {
    id: "red_chapters", localStage: 5, localLabel: "红方方案生成",
    inputMapping: "红方 4 参谋 + S5.plan_doc",
    outputMapping: "RED.ch.0–18 / A–H、RED.response_doc → 红方方案文书",
  },
  red_check: {
    id: "red_check", localStage: 5, localLabel: "红方方案生成",
    inputMapping: "RED.response_doc",
    outputMapping: "RED.validate → 红方校验版本",
  },
  assess: {
    id: "assess", localStage: 6, localLabel: "综合评估",
    inputMapping: "S5.rebuild、S0.snapshot、RED.response_doc、S4.validate、RED.validate",
    outputMapping: "ASSESS.consistency / adversary、TOTAL.summary → 综合评估",
  },
  total: {
    id: "total", localStage: 6, localLabel: "综合评估",
    inputMapping: "各阶段汇总 key",
    outputMapping: "deliverables.blue_plan / red_plan / assessment → 文书预览与下载",
  },
};

/** bootstrap 返回的单个步骤定义。 */
const sdkStepSchema = z.object({
  step_id: z.string(),
  name: z.string(),
  note: z.string().optional(),
  stage: z.string().optional(),
  calls: z.number().optional(),
  waves: z.number().optional(),
  parallel: z.number().optional(),
  requires: z.array(z.string()).default([]),
  outputs: z.array(z.string()).default([]),
  status: z.string().optional(),
});
export type DeepAnalysisSdkStep = z.infer<typeof sdkStepSchema>;

/** bootstrap 契约（只读取联调需要的字段）。 */
const sdkBootstrapSchema = z.object({
  service: z.string().optional(),
  api_prefix: z.string().optional(),
  health: z.object({
    status: z.string().optional(),
    model: z.string().nullable().optional(),
    llm_connected: z.object({ ok: z.boolean() }).nullable().optional(),
  }).passthrough().optional(),
  presets: z.array(z.object({ id: z.string(), case_name: z.string().optional(), count: z.number().optional() })).default([]),
  steps: z.array(sdkStepSchema).default([]),
  runs: z.array(z.object({ run_id: z.string(), status: z.string().optional() }).passthrough()).default([]),
  contract: z.object({
    total_steps: z.number().optional(),
    total_calls: z.number().optional(),
    step_ids: z.array(z.string()).optional(),
  }).passthrough(),
});
export type DeepAnalysisBootstrap = z.infer<typeof sdkBootstrapSchema>;

/** SDK ViewModel 的只读快照。 */
export interface DeepAnalysisViewState {
  runId: string;
  status: string;
  currentStep: string;
  doneCalls: number;
  totalCalls: number;
  progress: number;
  steps: Array<{ step_id: string; name: string; status: string; calls: number; waves: number; parallel: number }>;
  calls: Record<string, { code?: string; key: string; status: string; elapsed?: number; attempts?: number; error?: string; answer?: string }>;
  outputs: Record<string, string>;
  deliverables: { blue_plan: string; red_plan: string; assessment: Record<string, string> };
  events: Array<Record<string, unknown> & { type: string }>;
  lastEvent: (Record<string, unknown> & { type: string }) | null;
  autoRunning: boolean;
  stoppedAt: string;
  reason: string;
  elapsed: number;
}

/** SDK 预设案例中的异常，直接作为关系图的异常输入节点。 */
export interface SdkPresetAnomaly {
  id: string;
  source: string;
  time: string;
  object: string;
  desc: string;
  mapReplay?: unknown;
}

/** 单步执行结果（来自 step_done）。 */
export interface DeepAnalysisStepResult {
  stepId: string;
  name: string;
  status: string;
  outputs: Record<string, string>;
  presentations?: Record<string, CloudMapPresentation>;
  failed: Array<{ key: string; error: string }>;
  missing: string[];
  calls: Array<{ code?: string; key: string; status: string; elapsed?: number; attempts?: number; answer?: string }>;
  elapsed: number;
  nextStep: string;
  progress: number;
  at: number;
}

/** SDK 产出在现有关系图上的节点（一个输出 key 对应一个节点）。 */
export interface DeepAnalysisGraphArtifact {
  /** 与 DemoArtifact.id 对齐，便于复用现有聚焦逻辑。 */
  id: string;
  ref: string;
  stepId: string;
  /** SDK 输出 key，例如 S1.rol_air。 */
  outputKey: string;
  /** 15 步中的序号（0..14），用于关系图逐阶段分列。 */
  stepIndex: number;
  stage: number;
  type: string;
  name: string;
  level: string;
  summary: string;
  gap: string;
  source: string;
  status: string;
  stale: boolean;
  version: number;
  anomaly: string;
  sourceRefs: string[];
  fields: Array<[string, string]>;
  children: Array<{ id: string; type: string; section: string; name: string; fields: Array<[string, string]> }>;
  /** Markdown 解析后的正文分节，供节点详情渲染。 */
  sections: Array<{ title: string; content: string }>;
  outputs: Record<string, string>;
  presentation?: CloudMapPresentation;
}

type SdkClient = {
  abortAll(): void;
  bootstrap(): Promise<unknown>;
  preset(id: string): Promise<{ anomalies?: unknown[]; case_name?: string }>;
  createRun(anomalies: unknown[], caseName: string): Promise<{ run_id: string }>;
  createRunFromPreset(id: string): Promise<{ run_id: string }>;
  nextStep(runId: string, opts: unknown): Promise<unknown>;
  runStep(runId: string, stepId: string, opts: unknown): Promise<unknown>;
  runAll(runId: string, opts: unknown): Promise<unknown>;
  retryStep(runId: string, stepId: string, opts: unknown): Promise<unknown>;
  cancel(runId: string): Promise<unknown>;
  getRun(runId: string): Promise<unknown>;
  getResult(runId: string): Promise<unknown>;
};
type SdkViewModel = {
  state: DeepAnalysisViewState;
  apply(event: Record<string, unknown>): void;
  hydrate(run: unknown): void;
  hydrateResult(result: unknown): void;
  subscribe(fn: (state: DeepAnalysisViewState) => void): () => void;
  reset(): void;
};

const RUN_STORAGE_KEY = "harness-component-demo:deep-analysis-run-id";

function readRunId(storageKey: string): string {
  if (!storageKey) return "";
  try {
    return typeof localStorage === "undefined" ? "" : localStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}

function saveRunId(runId: string, storageKey: string): void {
  if (!storageKey) return;
  try {
    if (typeof localStorage === "undefined") return;
    if (runId) localStorage.setItem(storageKey, runId);
    else localStorage.removeItem(storageKey);
  } catch {
    // 浏览器禁用存储时不影响运行
  }
}

/** 每步的产出与调用明细单独持久化，刷新后仍能看到执行结果。 */
function readStepResults(storageKey: string): Record<string, DeepAnalysisStepResult> {
  if (!storageKey) return {};
  try {
    if (typeof localStorage === "undefined") return {};
    const raw = localStorage.getItem(`${storageKey}:steps`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const entries = Object.entries(parsed as Record<string, unknown>).filter(([, value]) => {
      const item = value as Partial<DeepAnalysisStepResult> | null;
      return Boolean(item && typeof item === "object" && typeof item.stepId === "string"
        && item.outputs && typeof item.outputs === "object");
    });
    return Object.fromEntries(entries) as Record<string, DeepAnalysisStepResult>;
  } catch {
    return {};
  }
}

function writeStepResults(storageKey: string, results: Record<string, DeepAnalysisStepResult>): void {
  if (!storageKey) return;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${storageKey}:steps`, JSON.stringify(results));
  } catch {
    // 超出配额或隐私模式时忽略；服务端 result 仍可作为恢复来源
  }
}

function clearStepResults(storageKey: string): void {
  if (!storageKey) return;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(`${storageKey}:steps`);
  } catch {
    // 忽略
  }
}

type StoredEvent = Record<string, unknown> & { type: string };

/** 事件日志只保留结构化字段，长正文截断，避免占满 localStorage。 */
function compactEvent(event: Record<string, unknown>): StoredEvent {
  const copy: StoredEvent = { ...event, type: String(event.type ?? "unknown") };
  delete copy.presentations;
  for (const field of ["answer", "outputs", "result", "text", "content"]) {
    const value = copy[field];
    if (typeof value === "string" && value.length > 400) copy[field] = `${value.slice(0, 400)}…`;
    else if (value && typeof value === "object") delete copy[field];
  }
  return copy;
}

function readRunEvents(storageKey: string): StoredEvent[] {
  if (!storageKey) return [];
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(`${storageKey}:events`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as StoredEvent[]).filter((item) => item && typeof item.type === "string").slice(-150)
      : [];
  } catch {
    return [];
  }
}

function writeRunEvents(storageKey: string, events: StoredEvent[]): void {
  if (!storageKey) return;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${storageKey}:events`, JSON.stringify(events.slice(-150)));
  } catch {
    // 忽略配额错误
  }
}

/**
 * ViewModel 的 state 内部对象会被原地修改，订阅时复制一层再交给 Vue，保证界面更新。
 */
function snapshot(state: DeepAnalysisViewState): DeepAnalysisViewState {
  return {
    ...state,
    steps: state.steps.map((step) => ({ ...step })),
    calls: { ...state.calls },
    outputs: { ...state.outputs },
    deliverables: {
      blue_plan: state.deliverables?.blue_plan ?? "",
      red_plan: state.deliverables?.red_plan ?? "",
      assessment: { ...(state.deliverables?.assessment ?? {}) },
    },
    events: [...state.events],
  };
}

function emptyView(): DeepAnalysisViewState {
  return {
    runId: "", status: "idle", currentStep: "", doneCalls: 0, totalCalls: 97, progress: 0,
    steps: [], calls: {}, outputs: {},
    deliverables: { blue_plan: "", red_plan: "", assessment: {} },
    events: [], lastEvent: null, autoRunning: false, stoppedAt: "", reason: "", elapsed: 0,
  };
}

/** SDK 预设 anomalies 归一化：既接受对象，也兼容字符串 id。 */
function normalizePresetAnomalies(items: unknown[]): SdkPresetAnomaly[] {
  return items.map((raw, index) => {
    const item = typeof raw === "string" ? { id: raw } : raw && typeof raw === "object"
      ? raw as Record<string, unknown> : {};
    return {
      id: String(item.id ?? `AN-PRESET-${index + 1}`),
      source: String(item.source ?? "SDK 预设案例"),
      time: String(item.time ?? ""),
      object: String(item.object ?? "未标注区域"),
      desc: String(item.desc ?? item.description ?? ""),
      ...(item.mapReplay === undefined ? {} : { mapReplay: item.mapReplay }),
    };
  });
}

/** 云图异常 → SDK anomalies 入参。只使用现有快照字段，不补造内容。 */
export function toSdkAnomalies(items: ReadonlyArray<{
  id: string;
  name?: string;
  summary?: string;
  source?: string;
  window?: string;
  regionId?: string;
}>): Array<{ id: string; source: string; time: string; object: string; desc: string }> {
  return items.map((item) => ({
    id: item.id,
    source: item.source || "云图内置案例",
    time: item.window || "",
    object: item.regionId || "未标注区域",
    desc: [item.name, item.summary].filter(Boolean).join("："),
  }));
}

/**
 * 云图步骤使用本地映射，其他业务步骤使用 SDK 自己的标识。
 */
export function bindingOf(stepId: string): DeepAnalysisStepBinding {
  if (Object.hasOwn(DEEP_ANALYSIS_STEP_BINDINGS, stepId)) {
    return DEEP_ANALYSIS_STEP_BINDINGS[stepId as DeepAnalysisStepId];
  }
  return { id: stepId, localStage: 0, localLabel: stepId, inputMapping: "—", outputMapping: "—" };
}

/**
 * SDK 输出的 Markdown 解析：加粗键值 → fields，`## ` 标题 → sections。
 * 节点名优先取首个加粗键或标题，否则回退到输出 key。
 */
export function parseSdkOutputMarkdown(outputKey: string, value: string): {
  name: string;
  fields: Array<[string, string]>;
  sections: Array<{ title: string; content: string }>;
} {
  const text = String(value ?? "").replace(/\r\n/g, "\n");
  const parsed = parseCloudMapNodeInspectorContent(text);
  const firstLine = text.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  const boldTitle = firstLine.match(/^\*\*([^*]+)\*\*/)?.[1]?.trim();
  const headingTitle = text.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim();
  const name = boldTitle || headingTitle || parsed.fields[0]?.key || outputKey;
  const fields: Array<[string, string]> = [
    ["输出 key", outputKey],
    ...parsed.fields.map((row) => [row.key, row.value] as [string, string]),
  ];
  // 通用解析器会把首个非 `##` 片段当成标题；这里把这类首段还原为「正文」。
  const sections = parsed.sections.map((section) => section.title.includes("**")
    ? { title: "正文", content: `${section.title}${section.content ? `\n${section.content}` : ""}` }
    : section);
  return { name, fields, sections };
}

/** SDK 节点 ref：由步骤 id + 输出 key 组成，保证同一步多产物时唯一。 */
export function sdkArtifactRef(stepId: string, outputKey: string): string {
  return `SDK.${stepId.toUpperCase()}.${outputKey}`;
}

/**
 * 把已完成的 SDK 步骤按「每个输出 key 一个节点」投影成关系图节点。
 * 相邻阶段用线连接：每个节点的 sourceRefs 指向前一个已完成阶段的全部输出节点，
 * 第一阶段（s0）指向本次勾选的异常。
 *
 * @param results - step_done 结果
 * @param anomalyIds - 本次勾选异常，作为 s0 的输入引用
 */
export function buildSdkGraphArtifacts(
  results: Readonly<Record<string, DeepAnalysisStepResult>>,
  anomalyIds: readonly string[],
  stepIds: readonly string[] = DEEP_ANALYSIS_STEP_ORDER,
): DeepAnalysisGraphArtifact[] {
  const artifacts: DeepAnalysisGraphArtifact[] = [];
  /** 阶段（15 步序号）→ 该阶段全部节点 ref；相邻阶段据此连线。 */
  const refsByStep = new Map<number, string[]>();

  for (const [stepIndex, stepId] of stepIds.entries()) {
    const result = results[stepId];
    if (!result) continue;
    const binding = bindingOf(stepId);
    const keys = new Set([...Object.keys(result.outputs), ...Object.keys(result.presentations ?? {})]);
    for (const outputKey of keys) {
      const value = Object.hasOwn(result.outputs, outputKey) ? result.outputs[outputKey] : "";
      const presentation = result.presentations && Object.hasOwn(result.presentations, outputKey)
        ? result.presentations[outputKey] : undefined;
      const ref = sdkArtifactRef(stepId, outputKey);
      const markdown = parseSdkOutputMarkdown(outputKey, value);
      const fields = markdown.fields.map(([key, raw]) => [
        key,
        raw.length > 160 ? `${raw.slice(0, 160)}…` : raw,
      ] as [string, string]);
      const children = markdown.sections.map((section, index) => ({
        id: `${ref}-section-${index + 1}`,
        type: "sdk-markdown",
        section: section.title || "正文",
        name: section.title || "正文",
        fields: [["正文", section.content.slice(0, 240)] as [string, string]],
      }));
      children.push(...result.calls.map((call, index) => ({
        id: `${ref}-call-${index + 1}`,
        type: "sdk-call",
        section: "Agent 调用",
        name: `${call.code ?? call.key} · ${call.status}`,
        fields: [
          ["产出 key", call.key] as [string, string],
          ["状态", call.status] as [string, string],
          ["耗时", `${call.elapsed ?? 0}s`] as [string, string],
          ["正文", (call.answer ?? "").slice(0, 240)] as [string, string],
        ],
      })));
      artifacts.push({
        id: ref,
        ref,
        stepId,
        outputKey,
        stepIndex,
        stage: binding.localStage,
        type: "sdk-output",
        name: markdown.name,
        level: `${stepId.toUpperCase()} · ${outputKey}`,
        summary: markdown.sections[0]?.content.slice(0, 120)
          || markdown.fields[1]?.[1]?.slice(0, 120)
          || binding.outputMapping,
        gap: [...result.failed.map((item) => item.error), ...result.missing].join("；") || "无",
        source: `deep-analysis SDK · ${stepId}`,
        status: result.status,
        stale: false,
        version: presentation?.revision ?? 1,
        anomaly: anomalyIds.join(","),
        sourceRefs: [],
        fields,
        children,
        sections: markdown.sections,
        outputs: value ? { [outputKey]: value } : {},
        presentation,
      });
      const stepRefs = refsByStep.get(stepIndex) ?? [];
      stepRefs.push(ref);
      refsByStep.set(stepIndex, stepRefs);
    }
  }

  // S0→S1→S2…相邻阶段左右连线：前一阶段的全部产物连到后一阶段的每个产物。
  const stepIndexes = [...refsByStep.keys()].sort((a, b) => a - b);
  const sourceByStep = new Map<number, string[]>();
  for (const stepIndex of stepIndexes) {
    const previous = stepIndexes.filter((item) => item < stepIndex).at(-1);
    sourceByStep.set(stepIndex,
      previous === undefined ? [...anomalyIds] : refsByStep.get(previous) ?? [...anomalyIds]);
  }
  for (const artifact of artifacts) {
    artifact.sourceRefs = sourceByStep.get(artifact.stepIndex) ?? [...anomalyIds];
  }

  return artifacts;
}

/**
 * 按「步骤」计算界面进度，避免用 Agent 调用数（如 2/97）误导用户。
 * 已结束的步骤（done / partial / error）计入；当前步骤正在执行时也计入。
 */
export function computeStepProgress(
  steps: ReadonlyArray<{ step_id: string; status: string }>,
  currentStep: string,
  total: number,
): { done: number; total: number; percent: number } {
  const safeTotal = total > 0 ? total : DEEP_ANALYSIS_STEP_ORDER.length;
  const finished = steps.filter((step) =>
    step.status === "done" || step.status === "partial" || step.status === "error").length;
  const currentIndex = steps.findIndex((step) => step.step_id === currentStep);
  const running = currentIndex >= 0 && steps[currentIndex]?.status === "running" ? currentIndex + 1 : 0;
  const done = Math.min(safeTotal, Math.max(finished, running));
  return { done, total: safeTotal, percent: safeTotal ? done / safeTotal : 0 };
}

function readSdkOutputs(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, text]) => typeof text === "string"));
}

function mergeSdkOutputs(
  current: DeepAnalysisStepResult,
  incoming: DeepAnalysisStepResult,
): Record<string, string> {
  const outputs = new Map(Object.entries(current.outputs));
  for (const [key, text] of Object.entries(incoming.outputs)) {
    const revision = incoming.presentations && Object.hasOwn(incoming.presentations, key)
      ? incoming.presentations[key].revision : undefined;
    const previous = current.presentations && Object.hasOwn(current.presentations, key)
      ? current.presentations[key].revision : undefined;
    if (!outputs.has(key) || (revision !== undefined && (previous === undefined || revision >= previous))) {
      outputs.set(key, text);
    }
  }
  return Object.fromEntries(outputs);
}

type ResultStage = { stage?: unknown; step_id?: unknown; outputs?: unknown; presentations?: unknown };
type ResultCall = {
  stage?: unknown; code?: unknown; key?: unknown; status?: unknown;
  error?: unknown; elapsed?: unknown; attempts?: unknown; answer?: unknown;
};

/**
 * 从 SDK 的 GET /runs/{id}/result 还原每步结果，供刷新/换设备后恢复。
 */
export function resultsFromServerResult(
  result: unknown,
  stepDefs: ReadonlyArray<DeepAnalysisSdkStep> = [],
): Record<string, DeepAnalysisStepResult> {
  if (!result || typeof result !== "object") return {};
  const raw = result as { stages?: unknown; calls?: unknown };
  const stages = (Array.isArray(raw.stages) ? raw.stages : []) as ResultStage[];
  const calls = (Array.isArray(raw.calls) ? raw.calls : []) as ResultCall[];
  const restored: Record<string, DeepAnalysisStepResult> = {};
  const stepIds: readonly string[] = stepDefs.length ? stepDefs.map(step => step.step_id) : DEEP_ANALYSIS_STEP_ORDER;

  for (const stage of stages) {
    const stepId = String(stage.step_id ?? "");
    if (!stepId) continue;
    const stageCalls = calls.filter((call) => {
      const owner = String(call.stage ?? "");
      return owner === stepId || owner === String(stage.stage ?? "");
    }).map((call) => ({
      code: typeof call.code === "string" ? call.code : undefined,
      key: String(call.key ?? ""),
      status: String(call.status ?? "done"),
      error: String(call.error ?? ""),
      elapsed: Number(call.elapsed ?? 0),
      attempts: typeof call.attempts === "number" ? call.attempts : undefined,
      answer: typeof call.answer === "string" ? call.answer : undefined,
    }));
    const failed = stageCalls
      .filter((call) => call.status !== "done" && call.status !== "ok")
      .map((call) => ({ key: call.key, error: call.error }));
    const outputs = readSdkOutputs(stage.outputs);
    const index = stepIds.indexOf(stepId);
    restored[stepId] = {
      stepId,
      name: String(stage.stage ?? stepDefs.find((item) => item.step_id === stepId)?.name ?? stepId),
      status: failed.length
        ? (stageCalls.some((call) => call.status === "done" || call.status === "ok") ? "partial" : "error")
        : "done",
      outputs,
      presentations: readCloudMapPresentations(stage.presentations),
      failed,
      missing: [],
      calls: stageCalls,
      elapsed: stageCalls.reduce((sum, call) => sum + call.elapsed, 0),
      nextStep: index >= 0 ? stepIds[index + 1] ?? "" : "",
      progress: (index + 1) / stepIds.length,
      at: Date.now(),
    };
  }
  return restored;
}

/** 本地中间结果优先，服务端结果作为补缺来源。 */
export function mergeStepResults(
  local: Readonly<Record<string, DeepAnalysisStepResult>>,
  server: Readonly<Record<string, DeepAnalysisStepResult>>,
): Record<string, DeepAnalysisStepResult> {
  const merged: Record<string, DeepAnalysisStepResult> = { ...local };
  for (const [stepId, value] of Object.entries(server)) {
    const existing = merged[stepId];
    merged[stepId] = existing ? {
      ...value, ...existing,
      outputs: mergeSdkOutputs(existing, value),
      presentations: mergeCloudMapPresentations(existing.presentations, value.presentations),
      calls: existing.calls.length ? existing.calls : value.calls,
      failed: existing.failed.length ? existing.failed : value.failed,
    } : value;
  }
  return merged;
}

/**
 * 云图深度分析运行时。
 * 单步与一次跑完共用同一个 run_id；刷新后用 getRun / getResult 恢复。
 */
export function useCloudMapDeepAnalysis(options?: {
  /** run_id 存储键；默认与云图 deep-analysis 共用。 */
  storageKey?: string;
  business?: boolean;
}) {
  const business = options?.business === true;
  const key = business ? "" : options?.storageKey ?? RUN_STORAGE_KEY;
  const baseUrl = ref(typeof location === "undefined" ? "http://127.0.0.1:18080" : location.origin);
  const boot = shallowRef<DeepAnalysisBootstrap | null>(null);
  /** server = 联调后端；sample = 交付包快照（只能看步骤，不能执行）。 */
  const bootSource = ref<"server" | "sample" | "">("");
  const status = ref<"idle" | "ready" | "busy" | "done" | "error">("idle");
  const error = ref("");
  const busy = ref(false);
  /** 仅 bootstrap 期间为真，用于把「正在握手」与「正在执行步骤」区分开。 */
  const handshaking = ref(false);
  const runId = ref(readRunId(key));
  const view = ref<DeepAnalysisViewState>(emptyView());
  const stepResults = ref<Record<string, DeepAnalysisStepResult>>(readStepResults(key));
  /** 事件日志持久化，刷新后仍可查看每步的中间过程。 */
  const runEvents = ref<StoredEvent[]>(readRunEvents(key));
  /** 当前批次所用预设案例的异常，作为关系图异常输入列。 */
  const presetAnomalies = ref<SdkPresetAnomaly[]>([]);
  /** 当前批次绑定的案例 id，供文书标题与左侧面板同步。 */
  const activePresetId = ref("");
  const concurrency = ref(6);

  let client: SdkClient | null = null;
  let vm: SdkViewModel | null = null;
  if (getCurrentScope()) onScopeDispose(() => client?.abortAll());

  const stepDefs: ComputedRef<DeepAnalysisSdkStep[]> = computed(() => boot.value?.steps ?? []);
  const contract = computed(() => ({
    totalSteps: boot.value?.contract?.total_steps ?? (stepDefs.value.length || 15),
    totalCalls: boot.value?.contract?.total_calls ?? 97,
  }));
  const allStepsDone = computed(() => {
    const steps = view.value.steps;
    return steps.length === contract.value.totalSteps
      && steps.every((step) => step.status === "done" || step.status === "partial");
  });
  /** 界面进度按「步骤」而非「Agent 调用」计数，展示为 n / 15。 */
  const stepProgress = computed(() => computeStepProgress(
    view.value.steps,
    view.value.currentStep,
    contract.value.totalSteps || DEEP_ANALYSIS_STEP_ORDER.length,
  ));
  const currentBinding = computed(() => bindingOf(view.value.currentStep || "s0"));

  function sdk(): SdkClient {
    const global = globalThis as typeof globalThis & {
      DeepAnalysisSDK?: {
        createClient(options: {
          baseUrl: string;
          fetch?: typeof fetch;
          onEvent?: (event: Record<string, unknown>) => void;
        }): SdkClient;
        createViewModel(options: { steps: unknown[]; totalCalls: number }): SdkViewModel;
      };
    };
    if (!global.DeepAnalysisSDK?.createClient || !global.DeepAnalysisSDK?.createViewModel) {
      throw new Error("deep-analysis SDK 未加载，请检查 agent/deep-analysis-sdk.js");
    }
    return global.DeepAnalysisSDK.createClient({ baseUrl: baseUrl.value, onEvent, fetch: business ? businessFetch : undefined });
  }

  function initViewModel(): void {
    const factory = (globalThis as typeof globalThis & {
      DeepAnalysisSDK?: { createViewModel(options: { steps: unknown[]; totalCalls: number }): SdkViewModel };
    }).DeepAnalysisSDK;
    if (!factory?.createViewModel) throw new Error("deep-analysis SDK 未加载");
    vm = factory.createViewModel({
      steps: stepDefs.value,
      totalCalls: contract.value.totalCalls,
    });
    vm.subscribe((state) => { view.value = snapshot(state); });
    view.value = snapshot(vm.state);
  }

  /** 记录全部事件与 step_done 结果；ViewModel 负责状态归约。 */
  function onEvent(event: Record<string, unknown>): void {
    runEvents.value = [...runEvents.value, compactEvent(event)].slice(-150);
    writeRunEvents(key, runEvents.value);
    if (event.type !== "step_done" || typeof event.step_id !== "string") return;
    const previous = stepResults.value[event.step_id];
    const result: DeepAnalysisStepResult = {
      stepId: event.step_id,
      name: String(event.name ?? event.step_id),
      status: String(event.status ?? "done"),
      outputs: readSdkOutputs(event.outputs),
      presentations: readCloudMapPresentations(event.presentations),
      failed: (event.failed as Array<{ key: string; error: string }>) ?? [],
      missing: (event.missing as string[]) ?? [],
      calls: (event.calls as DeepAnalysisStepResult["calls"]) ?? [],
      elapsed: Number(event.elapsed ?? 0),
      nextStep: String(event.next_step ?? ""),
      progress: Number(event.progress ?? 0),
      at: Date.now(),
    };
    if (previous) {
      const outputs = new Map(Object.entries(result.outputs));
      for (const [key, presentation] of Object.entries(previous.presentations ?? {})) {
        const next = result.presentations?.[key];
        if (!next || next.revision < presentation.revision) {
          if (Object.hasOwn(previous.outputs, key)) outputs.set(key, previous.outputs[key]);
          else outputs.delete(key);
        }
      }
      result.outputs = Object.fromEntries(outputs);
      result.presentations = mergeCloudMapPresentations(previous.presentations, result.presentations);
    }
    stepResults.value = { ...stepResults.value, [event.step_id]: result };
    writeStepResults(key, stepResults.value);
  }

  function ensureClient(): SdkClient {
    if (!client || bootSource.value !== "server") client = sdk();
    if (!vm) initViewModel();
    return client;
  }

  /**
   * 握手：优先联调后端；不可用时载入交付包快照供界面预览（禁用执行）。
   */
  async function bootstrap(): Promise<void> {
    busy.value = true;
    handshaking.value = true;
    error.value = "";
    status.value = "busy";
    try {
      const fresh = sdk();
      const parsed = sdkBootstrapSchema.parse(await fresh.bootstrap());
      client = fresh;
      boot.value = parsed;
      bootSource.value = "server";
      initViewModel();
      status.value = "ready";
      if (business) {
        const { runs } = await businessJson<{ runs: Array<{ runId: string }> }>("/api/business/runs");
        if (runs.length) await restore(runs[0].runId);
      } else if (runId.value) await restore(runId.value);
    } catch (cause) {
      if (business) {
        status.value = "error";
        error.value = cause instanceof Error ? cause.message : "业务流程连接失败";
        return;
      }
      try {
        const sample = await import("../../agent/bootstrap.sample.json");
        boot.value = sdkBootstrapSchema.parse(sample.default);
        bootSource.value = "sample";
        client = null;
        initViewModel();
        status.value = "ready";
        error.value = `未连接联调后端，当前展示交付包样例步骤：${cause instanceof Error ? cause.message : "连接失败"}`;
      } catch {
        status.value = "error";
        error.value = cause instanceof Error ? cause.message : "SDK 握手失败";
      }
    } finally {
      busy.value = false;
      handshaking.value = false;
    }
  }

  /** 重置为新的批次。执行事件会驱动同一个 ViewModel。 */
  function startRun(localRunId: string): void {
    runId.value = localRunId;
    saveRunId(localRunId, key);
    stepResults.value = {};
    clearStepResults(key);
    runEvents.value = [];
    writeRunEvents(key, []);
    initViewModel();
    if (vm) vm.state.runId = localRunId;
    view.value = { ...view.value, runId: localRunId };
    status.value = "ready";
    error.value = "";
  }

  async function createRun(anomalies: unknown[], caseName: string): Promise<string> {
    if (bootSource.value !== "server") throw new Error("样例模式不能创建批次，请先连接联调后端");
    const run = await ensureClient().createRun(anomalies, caseName);
    startRun(run.run_id);
    return run.run_id;
  }

  async function createPresetRun(presetId: string, caseName?: string): Promise<string> {
    if (bootSource.value !== "server") throw new Error("样例模式不能创建批次，请先连接联调后端");
    const preset = await ensureClient().preset(presetId);
    const anomalies = normalizePresetAnomalies(preset.anomalies ?? []);
    const run = await ensureClient().createRun(anomalies, caseName || preset.case_name || presetId);
    presetAnomalies.value = anomalies;
    activePresetId.value = presetId;
    try { if (key) localStorage.setItem(`${key}:preset`, presetId); } catch { /* 隐私模式下忽略 */ }
    startRun(run.run_id);
    return run.run_id;
  }

  /** 以外部传入的异常列表（如云图跳转参数）创建批次。 */
  async function createAnomalyRun(anomalies: unknown[], caseName?: string): Promise<string> {
    if (bootSource.value !== "server") throw new Error("样例模式不能创建批次，请先连接联调后端");
    const normalized = normalizePresetAnomalies(anomalies);
    const run = await ensureClient().createRun(normalized, caseName || `云图输入异常（${normalized.length} 条）`);
    presetAnomalies.value = normalized;
    activePresetId.value = "";
    startRun(run.run_id);
    return run.run_id;
  }

  async function refresh(): Promise<void> {
    if (!runId.value || !vm) return;
    const run = await ensureClient().getRun(runId.value);
    vm.hydrate(run);
    if (business && run && typeof run === "object" && "anomalies" in run && Array.isArray(run.anomalies)) {
      presetAnomalies.value = normalizePresetAnomalies(run.anomalies);
    }
    view.value = snapshot(vm.state);
  }

  async function loadResult(): Promise<void> {
    if (!runId.value || !vm) return;
    // hydrateResult 只回灌 deliverables / calls / outputs，不更新 steps 状态。
    // SSE 中途的 step_done 可能是 partial（例如某次产物降级），但服务端最终结果
    // 已 done；这里用 getRun 的权威状态覆盖，避免界面一直停在「部分完成」。
    vm.hydrate(await ensureClient().getRun(runId.value));
    const result = await ensureClient().getResult(runId.value);
    vm.hydrateResult(result);
    view.value = snapshot(vm.state);
    const serverResults = resultsFromServerResult(result, stepDefs.value);
    const merged = mergeStepResults(stepResults.value, serverResults);
    // 本地中间结果优先保留正文，但服务端已明确 done 时纠正残留的 partial / error 状态。
    for (const [id, serverResult] of Object.entries(serverResults)) {
      const local = merged[id];
      if (serverResult.status === "done" && local && local.status !== "done") {
        merged[id] = { ...local, status: "done", failed: [], missing: [] };
      }
    }
    stepResults.value = merged;
    writeStepResults(key, merged);
    status.value = allStepsDone.value ? "done" : "ready";
  }

  async function restore(id: string): Promise<void> {
    if (business) {
      startRun(id);
      presetAnomalies.value = [];
      activePresetId.value = "";
    }
    runId.value = id;
    saveRunId(id, key);
    if (!vm) initViewModel();
    if (vm && runEvents.value.length) {
      vm.state.events = [...runEvents.value];
      view.value = snapshot(vm.state);
    }
    busy.value = true;
    try {
      await refresh();
      await loadResult().catch(() => { /* 未产出结果时不影响恢复步骤状态 */ });
    } finally {
      busy.value = false;
    }
    try {
      const presetId = key ? localStorage.getItem(`${key}:preset`) : null;
      if (presetId && bootSource.value === "server") {
        const preset = await ensureClient().preset(presetId);
        presetAnomalies.value = normalizePresetAnomalies(preset.anomalies ?? []);
        activePresetId.value = presetId;
      }
    } catch { /* 隐私模式或预设已下线时忽略 */ }
  }

  /** 手动：执行 current_step。 */
  async function nextStep(): Promise<void> {
    if (!runId.value || busy.value) return;
    busy.value = true;
    status.value = "busy";
    error.value = "";
    try {
      await ensureClient().nextStep(runId.value, { viewModel: vm, concurrency: concurrency.value });
      if (allStepsDone.value) await loadResult();
      else status.value = "ready";
    } catch (cause) {
      status.value = "error";
      error.value = cause instanceof Error ? cause.message : "下一步执行失败";
      throw cause;
    } finally {
      busy.value = false;
    }
  }

  /** 自动：跑完所有未完成步骤。 */
  async function runAll(): Promise<void> {
    if (!runId.value || busy.value) return;
    busy.value = true;
    status.value = "busy";
    error.value = "";
    try {
      await ensureClient().runAll(runId.value, { viewModel: vm, concurrency: concurrency.value });
      await loadResult();
    } catch (cause) {
      status.value = "error";
      error.value = cause instanceof Error ? cause.message : "全流程执行失败";
      throw cause;
    } finally {
      busy.value = false;
    }
  }

  async function retryStep(stepId: string): Promise<void> {
    if (!runId.value || busy.value) return;
    busy.value = true;
    status.value = "busy";
    try {
      await ensureClient().retryStep(runId.value, stepId, { viewModel: vm, concurrency: concurrency.value });
      await refresh();
      status.value = "ready";
    } catch (cause) {
      status.value = "error";
      error.value = cause instanceof Error ? cause.message : "重试失败";
      throw cause;
    } finally {
      busy.value = false;
    }
  }

  async function cancel(): Promise<void> {
    if (!runId.value) return;
    await ensureClient().cancel(runId.value);
    await refresh();
    status.value = "ready";
  }

  function clear(): void {
    runId.value = "";
    saveRunId("", key);
    stepResults.value = {};
    clearStepResults(key);
    runEvents.value = [];
    writeRunEvents(key, []);
    presetAnomalies.value = [];
    activePresetId.value = "";
    try { if (key) localStorage.removeItem(`${key}:preset`); } catch { /* 忽略 */ }
    initViewModel();
    status.value = boot.value ? "ready" : "idle";
    error.value = "";
  }

  return {
    baseUrl, boot, bootSource, status, error, busy, handshaking, runId, view, stepResults, presetAnomalies, activePresetId,
    concurrency, stepDefs, contract, allStepsDone, stepProgress, currentBinding,
    bootstrap, createRun, createPresetRun, createAnomalyRun, refresh, loadResult, restore,
    nextStep, runAll, retryStep, cancel, clear,
  };
}

export type CloudMapDeepAnalysis = ReturnType<typeof useCloudMapDeepAnalysis>;
