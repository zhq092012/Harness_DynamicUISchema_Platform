<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { logisticsAnomalies, logisticsStages, logisticsTasks, type LogisticsTask } from "./logisticsDemoData";
import MapTrackReplay from "@/components/MapTrackReplay.vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import CloudMapWorkspace from "@/cloudmap/CloudMapWorkspace.vue";
import type { CloudMapHandoffPayload } from "../../shared/cloudmapHandoff";

defineProps<{ permissions?: string[]; systemLabel?: string; handoff?: CloudMapHandoffPayload | null }>();

type TaskStatus = "waiting" | "running" | "approval" | "done" | "rejected";
type NodeStatus = "done" | "ready" | "running" | "approval" | "rejected" | "waiting";
interface TaskResult {
  status: TaskStatus;
  parameter: string;
  note: string;
  inputs: string[];
  outputs: string[];
  selected: string[];
  revision: number;
  history: { revision: number; parameter: string; note: string; inputs: string[]; outputs: string[]; decision?: string }[];
}
interface Run { id: string; anomalies: string[]; tasks: Record<string, TaskResult>; created: string }

const storageKey = "logistics-demo-runs-v1";
const showOriginalDemo = ref(false);
function loadRuns(): Run[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(value)) return [];
    return (value as Run[]).map(run => {
      for (const result of Object.values(run.tasks)) if (result.status === "running") result.status = "waiting";
      return run;
    });
  } catch { return []; }
}
const runs = ref<Run[]>(loadRuns());
const activeId = ref(runs.value[0]?.id ?? "");
const selectedAnomalies = ref<string[]>([]);
const selectedTaskId = ref(logisticsTasks[0].id);
const replayId = ref("");
const showOrchestration = ref(false);
const stagesEl = ref<HTMLElement | null>(null);
const stageEdges = ref<{ id: string; path: string }[]>([]);
const stageCanvas = ref({ width: 0, height: 0 });
let stageObserver: ResizeObserver | null = null;
const parameter = ref("");
const note = ref("");
const chosenInputs = ref<string[]>([]);
const approvalNote = ref("");
const error = ref("");
const reportElement = ref<HTMLElement | null>(null);
const run = computed(() => runs.value.find(item => item.id === activeId.value));
const replay = computed(() => logisticsAnomalies.find(item => item.id === replayId.value));
const task = computed(() => logisticsTasks.find(item => item.id === selectedTaskId.value)!);
const result = computed(() => run.value?.tasks[task.value.id]);
const reportMarkdown = computed(() => {
  if (!run.value) return "";
  const sections = logisticsStages.map((stage, index) => {
    const rows = logisticsTasks.filter(item => item.stage === index && item.id !== "report")
      .flatMap(item => {
        const entry = run.value?.tasks[item.id];
        if (!entry || entry.status !== "done") return [];
        const decision = entry.history.at(-1)?.decision;
        return [`- **${item.name}**：${entry.selected.join("、") || "未选择输出"}${decision ? `（${decision}）` : ""}`];
      });
    return `## ${stage}\n\n${rows.join("\n") || "暂无结果"}`;
  });
  return [`# 配送异常评估报告`, `涉及异常：${run.value.anomalies.join("、")}`, ...sections,
    `## 补充说明\n\n${result.value?.note || "无"}`].join("\n\n");
});
const inputCandidates = computed(() => task.value.depends.flatMap(id => {
  const upstream = run.value?.tasks[id];
  return (upstream?.selected ?? []).map(value => ({ id: `${id}:${value}`, label: `${logisticsTasks.find(item => item.id === id)?.name} · ${value}` }));
}));
const ready = (item: LogisticsTask) => Boolean(run.value && item.depends.every(id => run.value?.tasks[id]?.status === "done" && run.value.tasks[id].selected.length));
const statusKey = (item: LogisticsTask): NodeStatus => {
  const status = run.value?.tasks[item.id]?.status;
  if (status === "done") return "done";
  if (status === "running") return "running";
  if (status === "approval") return "approval";
  if (status === "rejected") return "rejected";
  return ready(item) ? "ready" : "waiting";
};
const label = (item: LogisticsTask) => {
  const status = run.value?.tasks[item.id]?.status;
  return status === "running" ? "运行中" : status === "approval" ? "待审批" : status === "done" ? "已完成" : status === "rejected" ? "已驳回" : ready(item) ? "可执行" : "未就绪";
};
const currentStage = computed(() => {
  if (!run.value) return 0;
  const first = logisticsTasks.find(item => run.value?.tasks[item.id]?.status !== "done");
  return first?.stage ?? 6;
});
/** Agent 调度按依赖层级自上而下自由排布，并行任务在同一层横向展开。 */
const scheduleGraph = computed(() => {
  const byId = new Map(logisticsTasks.map(item => [item.id, item]));
  const depths = new Map<string, number>();
  const depthOf = (id: string, stack = new Set<string>()): number => {
    const cached = depths.get(id);
    if (cached !== undefined) return cached;
    if (stack.has(id)) return 0;
    stack.add(id);
    const task = byId.get(id);
    const value = task?.depends.length
      ? Math.max(...task.depends.map(dep => depthOf(dep, stack) + 1))
      : 0;
    stack.delete(id);
    depths.set(id, value);
    return value;
  };
  for (const item of logisticsTasks) depthOf(item.id);

  const levels = new Map<number, LogisticsTask[]>();
  for (const item of logisticsTasks) {
    const level = depths.get(item.id) ?? 0;
    levels.set(level, [...(levels.get(level) ?? []), item]);
  }
  const nodeWidth = 180;
  const nodeHeight = 56;
  const colGap = 28;
  const rowGap = 44;
  const rows = [...levels.keys()].sort((a, b) => a - b);
  const maxCols = Math.max(...rows.map(level => (levels.get(level) ?? []).length));
  const width = maxCols * nodeWidth + Math.max(0, maxCols - 1) * colGap + 40;
  const nodes = rows.flatMap((level, rowIndex) => {
    const list = levels.get(level) ?? [];
    const rowWidth = list.length * nodeWidth + Math.max(0, list.length - 1) * colGap;
    const startX = (width - rowWidth) / 2;
    return list.map((task, colIndex) => ({
      task,
      x: startX + colIndex * (nodeWidth + colGap),
      y: 16 + rowIndex * (nodeHeight + rowGap),
    }));
  });
  const positions = new Map(nodes.map(node => [node.task.id, node]));
  const edges = nodes.flatMap(to => to.task.depends.flatMap(id => {
    const from = positions.get(id);
    if (!from) return [];
    const startX = from.x + nodeWidth / 2;
    const startY = from.y + nodeHeight;
    const endX = to.x + nodeWidth / 2;
    const endY = to.y;
    const midY = (startY + endY) / 2;
    return [{ id: `${id}-${to.task.id}`, path: `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${endY}` }];
  }));
  return { nodes, edges, width, height: rows.length * (nodeHeight + rowGap) + 16 };
});
const scheduleNodes = computed(() => scheduleGraph.value.nodes);
const scheduleEdges = computed(() => scheduleGraph.value.edges);
const scheduleCanvasWidth = computed(() => scheduleGraph.value.width);
const scheduleCanvasHeight = computed(() => scheduleGraph.value.height);
const scheduleHighlight = computed(() => {
  const id = selectedTaskId.value;
  const current = logisticsTasks.find(item => item.id === id);
  const nodes = new Set<string>([id]);
  const edges = new Set<string>();
  for (const upstream of current?.depends ?? []) {
    nodes.add(upstream);
    edges.add(`${upstream}-${id}`);
  }
  for (const downstream of logisticsTasks) {
    if (!downstream.depends.includes(id)) continue;
    nodes.add(downstream.id);
    edges.add(`${id}-${downstream.id}`);
  }
  return { nodes, edges };
});
const groups = (stage: number) => {
  const list: { key: string; title: string; tasks: LogisticsTask[] }[] = [];
  for (const item of logisticsTasks.filter(entry => entry.stage === stage)) {
    const key = item.group || item.id;
    let group = list.find(entry => entry.key === key);
    if (!group) { group = { key, title: item.group || "", tasks: [] }; list.push(group); }
    group.tasks.push(item);
  }
  return list;
};
/** 根据阶段区实际节点位置计算任务间连线，与 Agent 调度图保持一致。 */
function measureStageEdges() {
  const container = stagesEl.value;
  if (!container) return;
  const base = container.getBoundingClientRect();
  const rects = new Map<string, DOMRect>();
  for (const el of container.querySelectorAll<HTMLElement>(".node[data-task-id]")) {
    if (el.dataset.taskId) rects.set(el.dataset.taskId, el.getBoundingClientRect());
  }
  stageCanvas.value = { width: container.scrollWidth, height: container.scrollHeight };
  stageEdges.value = logisticsTasks.flatMap(to => to.depends.map(id => {
    const from = rects.get(id);
    const target = rects.get(to.id);
    if (!from || !target) return null;
    const fromRight = from.right - base.left + container.scrollLeft;
    const fromY = from.top - base.top + container.scrollTop + from.height / 2;
    const toLeft = target.left - base.left + container.scrollLeft;
    const toRight = target.right - base.left + container.scrollLeft;
    const toY = target.top - base.top + container.scrollTop + target.height / 2;
    const path = toLeft >= fromRight
      ? `M ${fromRight} ${fromY} C ${fromRight + 32} ${fromY}, ${toLeft - 32} ${toY}, ${toLeft} ${toY}`
      : `M ${fromRight} ${fromY} C ${fromRight + 16} ${fromY}, ${toRight + 16} ${toY}, ${toRight} ${toY}`;
    return { id: `${id}-${to.id}`, path };
  }).filter((edge): edge is { id: string; path: string } => edge !== null));
}
watch(runs, value => sessionStorage.setItem(storageKey, JSON.stringify(value)), { deep: true });
watch([selectedTaskId, activeId], () => {
  parameter.value = result.value?.parameter || task.value.options[0];
  note.value = result.value?.note || "";
  chosenInputs.value = inputCandidates.value.map(item => item.id);
  approvalNote.value = "";
  error.value = "";
}, { immediate: true });
function newRun() {
  if (!selectedAnomalies.value.length) return;
  const item: Run = { id: `物流-${Date.now()}`, anomalies: [...selectedAnomalies.value], tasks: {}, created: new Date().toLocaleString() };
  runs.value.unshift(item);
  activeId.value = item.id;
  selectedTaskId.value = logisticsTasks[0].id;
}
function focus(id: string) { selectedTaskId.value = id; }
function openOrchestration() { showOrchestration.value = true; }
function invalidateDescendants(target: Run, id: string) {
  const affected = new Set([id]);
  for (const entry of logisticsTasks) {
    if (entry.depends.some(dep => affected.has(dep))) {
      affected.add(entry.id);
      const old = target.tasks[entry.id];
      if (old) { old.status = "waiting"; old.selected = []; }
    }
  }
}
function updateSelection() {
  if (run.value) invalidateDescendants(run.value, task.value.id);
}
function execute() {
  const active = run.value;
  const item = task.value;
  if (!active || !ready(item) || result.value?.status === "running") return;
  if (item.depends.length && !chosenInputs.value.length) { error.value = "请至少选择一项上游输出。"; return; }
  if (item.depends.some(id => !chosenInputs.value.some(value => value.startsWith(`${id}:`)))) {
    error.value = "请为每个上游任务至少选择一项输出。"; return;
  }
  if (Object.values(active.tasks).some(entry => entry.status === "running" && entry !== active.tasks[item.id]) && active.tasks[item.id]?.status === "done") {
    error.value = "请等待正在运行的任务完成后重试已完成任务。"; return;
  }
  error.value = "";
  const previous = active.tasks[item.id];
  if (previous) invalidateDescendants(active, item.id);
  const inputs = item.depends.length ? [...chosenInputs.value] : [...active.anomalies];
  const entry: TaskResult = { status: "running", parameter: parameter.value, note: note.value, inputs, outputs: [], selected: [], revision: (previous?.revision ?? 0) + 1, history: previous?.history ?? [] };
  active.tasks[item.id] = entry;
  const running = active.tasks[item.id];
  setTimeout(() => {
    if (active.tasks[item.id] !== running || running.status !== "running") return;
    const anomalyNames = active.anomalies.map(id => logisticsAnomalies.find(value => value.id === id)?.name ?? id).join("、");
    const inputSummary = running.inputs.map(value => {
      const separator = value.indexOf(":");
      return separator < 0 ? value : value.slice(separator + 1).split("｜")[0];
    }).join("、");
    running.outputs = item.outputs.map(output => `${output}｜${running.parameter}｜${anomalyNames}｜输入 ${inputSummary}`);
    running.selected = [...running.outputs];
    running.history.push({ revision: running.revision, parameter: running.parameter, note: running.note, inputs: [...running.inputs], outputs: [...running.outputs] });
    running.status = item.approval ? "approval" : "done";
  }, 650);
}
function decide(approve: boolean) {
  const entry = result.value;
  if (!entry || entry.status !== "approval") return;
  if (!approvalNote.value.trim()) { error.value = "请填写审批说明。"; return; }
  if (approve && !entry.selected.length) { error.value = "请至少选择一项输出。"; return; }
  entry.status = approve ? "done" : "rejected";
  const latest = entry.history.at(-1);
  if (latest) latest.decision = `${approve ? "通过" : "驳回"}：${approvalNote.value.trim()}`;
  approvalNote.value = "";
  error.value = "";
}
async function downloadReport() {
  if (!reportElement.value) return;
  const { downloadPreviewDoc } = await import("@/cloudmap/exportPreviewDoc");
  downloadPreviewDoc(reportElement.value, "物流配送异常评估报告");
}
function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  if (showOrchestration.value) showOrchestration.value = false;
  else if (replayId.value) replayId.value = "";
}
onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  void nextTick(measureStageEdges);
  stageObserver = new ResizeObserver(() => measureStageEdges());
  if (stagesEl.value) stageObserver.observe(stagesEl.value);
});
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  stageObserver?.disconnect();
});
watch(showOriginalDemo, () => void nextTick(measureStageEdges));
</script>

<template>
  <div v-if="showOriginalDemo" class="original-demo">
    <button @click="showOriginalDemo = false">返回物流演示</button>
    <CloudMapWorkspace :permissions="permissions" :system-label="systemLabel" :handoff="handoff" />
  </div>
  <main v-else class="logistics">
    <aside class="setup">
      <div class="setup__head">
        <h2>物流配送异常演示</h2>
        <button @click="showOriginalDemo = true">打开原演示</button>
        <p>选择需要分析的轨迹异常</p>
      </div>
      <div class="setup__list">
        <label v-for="item in logisticsAnomalies" :key="item.id" class="anomaly" :class="{ 'anomaly--selected': selectedAnomalies.includes(item.id) }">
          <input v-model="selectedAnomalies" type="checkbox" :value="item.id">
          <span><strong>{{ item.name }}</strong><small>{{ item.time }} · {{ item.order }}<br>{{ item.detail }}</small><button type="button" class="anomaly__replay" @click.prevent="replayId = item.id">查看轨迹</button></span>
        </label>
      </div>
      <div class="setup__footer">
        <button class="setup__create" :disabled="!selectedAnomalies.length" @click="newRun">新建分析</button>
        <label class="history">历史运行
          <select v-model="activeId"><option value="">请选择</option><option v-for="item in runs" :key="item.id" :value="item.id">{{ item.created }} · {{ item.anomalies.length }} 条异常</option></select>
        </label>
        <p v-if="run">本次分析 {{ run.anomalies.join('、') }}</p>
        <p class="hint">本地 Mock 演示 · 本浏览器标签页内保存</p>
      </div>
    </aside>
    <section class="main-panel">
      <div class="main-panel__head">
        <div>
          <h2>阶段任务</h2>
          <p v-if="!run" class="hint">选择异常并新建分析后，选择可执行任务开始。</p>
        </div>
        <button type="button" class="view-toggle" @click="openOrchestration">Agent 调度</button>
      </div>
      <div ref="stagesEl" class="stages">
        <svg class="stage-lines" :width="stageCanvas.width" :height="stageCanvas.height" aria-hidden="true">
          <defs><marker id="logistics-stage-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#789" /></marker><marker id="logistics-stage-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#3b82f6" /></marker></defs>
          <path v-for="edge in stageEdges" :key="edge.id" :class="['stage-edge', { 'stage-edge--highlight': scheduleHighlight.edges.has(edge.id), 'stage-edge--dim': !scheduleHighlight.edges.has(edge.id) }]" :d="edge.path" :marker-end="scheduleHighlight.edges.has(edge.id) ? 'url(#logistics-stage-arrow-active)' : 'url(#logistics-stage-arrow)'" />
        </svg>
        <section v-for="(stage, index) in logisticsStages" :key="stage" class="stage">
          <h3 :class="{ current: currentStage === index && run }">{{ stage }} <span v-if="index < 6">→</span></h3>
          <div v-for="(group, groupIndex) in groups(index)" :key="group.key">
            <div v-if="groupIndex" class="arrow">↓</div>
            <div :class="{ parallel: group.title }">
              <small v-if="group.title">{{ group.title }} · 可并行</small>
              <button v-for="item in group.tasks" :key="item.id" type="button" :data-task-id="item.id" class="node" :class="[{ active: selectedTaskId === item.id }, `status-${statusKey(item)}`]" @click="focus(item.id)">
                <span class="node-name">{{ item.name }}</span><small class="status-tag"><i class="status-dot" aria-hidden="true" />{{ label(item) }}</small>
              </button>
            </div>
          </div>
        </section>
      </div>
    </section>
    <aside class="inspector">
      <div class="inspector__head">
        <h2>步骤面板</h2>
        <button type="button" class="inspector__orchestrate" @click="openOrchestration">Agent 编排</button>
      </div>
      <div class="detail-scroll">
        <section class="step-section step-ops">
          <h3 class="inspector__title">{{ logisticsStages[task.stage] }} · {{ task.name }}</h3>
          <p>Mock Agent · <span class="status-tag" :class="`status-tag--${statusKey(task)}`"><i class="status-dot" aria-hidden="true" />{{ label(task) }}</span></p>
          <p v-if="!run" class="hint">请先新建分析。</p>
          <template v-else>
            <p v-if="!ready(task)" class="hint">等待依赖任务完成并通过审批。</p>
            <h4>执行输入</h4>
            <template v-if="task.depends.length">
              <label v-for="input in inputCandidates" :key="input.id" class="choice"><input v-model="chosenInputs" type="checkbox" :value="input.id">{{ input.label }}</label>
              <p v-if="!inputCandidates.length" class="hint">上游输出尚未就绪。</p>
            </template>
            <p v-else>{{ run.anomalies.join('、') }}</p>
            <label class="field">{{ task.parameter }}<select v-model="parameter"><option v-for="option in task.options" :key="option">{{ option }}</option></select></label>
            <label class="field">执行说明<textarea v-model="note" rows="3" placeholder="填写补充说明" /></label>
            <div class="actions">
              <button type="button" :disabled="!ready(task) || result?.status === 'running' || result?.status === 'approval'" @click="execute">{{ result ? '重新执行' : '执行任务' }}</button>
              <button type="button" @click="openOrchestration">Agent 编排</button>
            </div>
            <h4>执行输出</h4>
            <template v-if="result?.outputs.length">
              <label v-for="output in result.outputs" :key="output" class="choice"><input v-model="result.selected" type="checkbox" :value="output" :disabled="result.status !== 'approval' && result.status !== 'done' || Object.values(run.tasks).some(entry => entry.status === 'running')" @change="updateSelection">{{ output }}</label>
              <p class="hint">版本 {{ result.revision }} · 输入：{{ result.inputs.join('、') }}</p>
              <div v-if="task.id === 'report'" ref="reportElement"><CloudMapSdkMarkdown :source="reportMarkdown" /></div>
              <button v-if="task.id === 'report'" @click="downloadReport">下载报告</button>
            </template>
            <p v-else class="hint">暂无输出</p>
            <template v-if="result?.status === 'approval'">
              <h4>审批</h4>
              <label class="field">审批说明<textarea v-model="approvalNote" rows="3" placeholder="填写审批说明" /></label>
              <div class="actions"><button @click="decide(true)">审批通过</button><button @click="decide(false)">驳回</button></div>
            </template>
            <p v-if="error" role="alert" class="error">{{ error }}</p>
            <details v-if="result?.history.length"><summary>执行记录</summary><p v-for="history in result.history" :key="history.revision">版本 {{ history.revision }} · {{ history.parameter }} · {{ history.note || '无说明' }}<br>{{ history.decision || '无审批记录' }}</p></details>
          </template>
        </section>

        <section class="step-section">
          <h3 class="inspector__title">阶段任务 <small>共 {{ logisticsTasks.length }} 项</small></h3>
          <div class="step-list">
            <button v-for="(item, index) in logisticsTasks" :key="item.id" type="button" class="step-item"
              :class="[`status-${statusKey(item)}`, { active: selectedTaskId === item.id }]" @click="focus(item.id)">
              <span class="step-item__index">{{ index + 1 }}</span>
              <span class="step-item__name">{{ item.name }}</span>
              <small class="status-tag"><i class="status-dot" aria-hidden="true" />{{ label(item) }}</small>
            </button>
          </div>
        </section>
      </div>
    </aside>
  </main>
  <Teleport to="body">
    <div v-if="showOrchestration" class="orch-mask" @click.self="showOrchestration = false">
      <div class="orch-dialog" role="dialog" aria-modal="true" aria-label="Agent 调度关系图">
        <header class="replay-dialog__head">
          <h3>Agent 调度 <small>点击节点高亮直接上级、下级与连线</small></h3>
          <button type="button" @click="showOrchestration = false">关闭</button>
        </header>
        <div class="schedule-scroll" aria-label="Agent 调度流程图">
          <div class="schedule-canvas" :style="{ width: `${scheduleCanvasWidth}px`, height: `${scheduleCanvasHeight}px` }">
            <svg class="schedule-lines" :width="scheduleCanvasWidth" :height="scheduleCanvasHeight" aria-hidden="true">
              <defs>
                <marker id="logistics-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#789" /></marker>
                <marker id="logistics-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#3b82f6" /></marker>
              </defs>
              <path v-for="edge in scheduleEdges" :key="edge.id" :class="['schedule-edge', { 'schedule-edge--highlight': scheduleHighlight.edges.has(edge.id), 'schedule-edge--dim': !scheduleHighlight.edges.has(edge.id) }]" :d="edge.path" :marker-end="scheduleHighlight.edges.has(edge.id) ? 'url(#logistics-arrow-active)' : 'url(#logistics-arrow)'" />
            </svg>
            <button v-for="node in scheduleNodes" :key="node.task.id" type="button" class="schedule-node" :class="[`status-${statusKey(node.task)}`, { 'schedule-node--active': node.task.id === selectedTaskId, 'schedule-node--related': scheduleHighlight.nodes.has(node.task.id) && node.task.id !== selectedTaskId, 'schedule-node--dim': !scheduleHighlight.nodes.has(node.task.id) }]" :style="{ left: `${node.x}px`, top: `${node.y}px` }" @click="focus(node.task.id)"><span class="node-name">{{ node.task.name }}</span><small class="status-tag"><i class="status-dot" aria-hidden="true" />{{ label(node.task) }}</small></button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
  <Teleport to="body">
    <div v-if="replay" class="replay-mask" @click.self="replayId = ''">
      <div class="replay-dialog" role="dialog" aria-modal="true" :aria-label="`轨迹回放 - ${replay.name}`">
        <header class="replay-dialog__head">
          <h3>{{ replay.name }}</h3>
          <button type="button" @click="replayId = ''">关闭轨迹</button>
        </header>
        <MapTrackReplay :key="replay.id" :input="replay.mapReplay" :map-height="360" />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.original-demo { display:flex; flex-direction:column; flex:1; min-height:0; gap:8px; }
.logistics { display:grid; grid-template-columns:260px minmax(0,1fr) 340px; gap:10px; flex:1; min-height:0; padding:10px; color:var(--color-text-primary); box-sizing:border-box; }
.setup,.main-panel,.inspector { background:var(--color-surface); border:1px solid var(--color-border); border-radius:6px; padding:12px; min-width:0; min-height:0; display:flex; flex-direction:column; overflow:hidden; box-sizing:border-box; }
.setup__head,.main-panel__head,.inspector__head,.inspector__title { flex-shrink:0; }
.setup__head { padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--color-border); }
.setup__head p,.main-panel__head p { margin:6px 0 0; }
.main-panel__head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding-bottom:10px; margin-bottom:10px; border-bottom:1px solid var(--color-border); }
.main-panel__head h2 { margin-bottom:0; }
.view-toggle { flex-shrink:0; padding:3px 10px; font-size:11px; line-height:16px; border-color:var(--color-primary); color:var(--color-primary); }
.inspector__head { display:flex; align-items:center; justify-content:space-between; gap:8px; border-bottom:1px solid var(--color-border); padding-bottom:10px; margin-bottom:12px; }
.inspector__head h2 { margin:0; }
.inspector__orchestrate { flex-shrink:0; padding:3px 10px; font-size:11px; line-height:16px; border-color:var(--color-primary); color:var(--color-primary); }
.inspector__orchestrate.active { background:var(--color-info-surface); }
.step-section { border-top:1px solid var(--color-border); padding-top:10px; margin-top:10px; }
.step-section:first-child { border-top:0; padding-top:0; margin-top:0; }
.step-section .inspector__title { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:13px; }
.step-section .inspector__title small { color:var(--color-text-secondary); font-weight:400; }
.step-list { display:grid; gap:3px; max-height:180px; overflow:auto; padding-right:2px; }
.step-item { display:flex; align-items:center; gap:6px; padding:4px 7px; font-size:11px; text-align:left; }
.step-item.active { border-color:var(--color-primary); }
.step-item__index { width:16px; text-align:right; color:var(--color-text-secondary); flex-shrink:0; }
.step-item__name { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.step-item .status-tag { flex:0 0 52px; width:52px; box-sizing:border-box; justify-content:center; font-size:9px; line-height:14px; padding:0 3px; gap:3px; }
.step-ops h4 { margin:12px 0 6px; }
.setup__list { flex:1; min-height:0; overflow:auto; padding:4px 2px 0 0; }
.setup__footer { flex-shrink:0; border-top:1px solid var(--color-border); padding-top:10px; }
.setup__footer .setup__create { width:100%; }
.setup__footer .history { margin:10px 0; }
.setup__footer p { margin:6px 0 0; }
h2 { font-size:16px; margin:0 0 12px; } h3 { font-size:14px; } h4 { margin:16px 0 8px; } p,small { font-size:12px; }
button,select,textarea { background:var(--color-surface-muted); color:inherit; border:1px solid var(--color-border-strong); border-radius:4px; padding:7px; }
button { cursor:pointer; } button:disabled { opacity:.45; cursor:not-allowed; } input { accent-color:#3b82f6; }
.anomaly,.choice { display:flex; align-items:flex-start; gap:7px; margin:8px 0; font-size:12px; } .anomaly { border:1px solid var(--color-border); padding:8px; border-radius:4px; transition:background .15s, border-color .15s; } .anomaly--selected { background:var(--color-info-surface); border-color:var(--color-primary); } .anomaly small,.schedule-task small { display:block; margin-top:5px; color:var(--color-text-secondary); }
.anomaly__replay { display:inline-block; margin-top:8px; padding:2px 9px; font-size:11px; line-height:16px; }
.history,.field { display:block; margin:12px 0; font-size:12px; } .history select,.field select,.field textarea { display:block; width:100%; box-sizing:border-box; margin-top:5px; }
.hint { color:var(--color-text-secondary); } .error { color:#f66; }
.stages { position:relative; display:flex; flex:1; min-height:0; overflow:auto; align-items:stretch; }
.stage-lines { position:absolute; left:0; top:0; pointer-events:none; }
.stage-edge { fill:none; stroke:var(--color-border-strong); stroke-width:1.1; opacity:.65; }
.stage-edge--highlight { stroke:var(--color-primary); stroke-width:2; opacity:1; }
.stage-edge--dim { opacity:.12; }
.stage { position:relative; z-index:1; flex:0 0 190px; padding:0 22px 0 12px; border-right:1px dashed color-mix(in srgb, var(--color-border-strong) 70%, var(--color-text-secondary)); box-sizing:border-box; } .stage h3 { min-height:30px; } .stage h3 span { float:right; } .current { color:#3b82f6; }
.parallel { border:1px solid var(--color-border-strong); border-radius:6px; padding:6px; } .parallel>small { color:var(--color-text-secondary); } .node,.schedule-task { display:block; width:100%; text-align:left; margin:6px 0; } .node { display:flex; align-items:center; gap:6px; padding:5px 7px; } .node.active { border-color:#3b82f6; } .node-name { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .arrow { text-align:center; color:var(--color-text-secondary); }
.actions { display:flex; gap:6px; } .inspector__title { margin:0 0 8px; }
.schedule-scroll,.detail-scroll { flex:1; min-height:0; overflow:auto; }
.schedule-canvas { position:relative; } .schedule-lines { position:absolute; inset:0; pointer-events:none; } .schedule-edge { fill:none; stroke:#789; stroke-width:1.2; } .schedule-edge--highlight { stroke:var(--color-primary); stroke-width:2.4; } .schedule-edge--dim { opacity:.18; } .schedule-node { position:absolute; display:flex; align-items:center; gap:6px; width:180px; height:56px; text-align:left; font-size:10.5px; padding:5px 7px; box-sizing:border-box; transition:opacity .15s, border-color .15s, box-shadow .15s; } .schedule-node.status-running { border-color:#3b82f6; background:#1e3a5f; } .schedule-node--active { border-color:var(--color-primary); box-shadow:0 0 0 2px color-mix(in srgb, var(--color-primary) 30%, transparent); } .schedule-node--related { border-color:var(--color-primary); } .schedule-node--dim { opacity:.28; }
.status-tag { display:inline-flex; align-items:center; gap:5px; margin:0; padding:1px 7px; border-radius:999px; font-size:11px; line-height:16px; font-weight:500; white-space:nowrap; border:1px solid transparent; }
.status-dot { width:6px; height:6px; border-radius:50%; flex-shrink:0; background:var(--color-text-muted); }
.status-done .status-tag,.status-tag--done { color:var(--color-success); background:var(--color-success-surface); border-color:var(--color-success); }
.status-ready .status-tag,.status-tag--ready { color:var(--color-primary); background:var(--color-info-surface); border-color:var(--color-primary); }
.status-running .status-tag,.status-tag--running { color:var(--color-info); background:var(--color-info-surface); border-color:var(--color-info); }
.status-approval .status-tag,.status-tag--approval { color:var(--color-warning); background:var(--color-warning-surface); border-color:var(--color-warning); }
.status-rejected .status-tag,.status-tag--rejected { color:var(--color-danger); background:var(--color-danger-surface); border-color:var(--color-danger); }
.status-waiting .status-tag,.status-tag--waiting { color:var(--color-text-muted); background:var(--color-surface-muted); border-color:var(--color-border); }
.status-done .status-dot,.status-tag--done .status-dot { background:var(--color-success); }
.status-ready .status-dot,.status-tag--ready .status-dot { background:var(--color-primary); }
.status-running .status-dot,.status-tag--running .status-dot { background:var(--color-info); }
.status-approval .status-dot,.status-tag--approval .status-dot { background:var(--color-warning); }
.status-rejected .status-dot,.status-tag--rejected .status-dot { background:var(--color-danger); }
.status-waiting .status-dot,.status-tag--waiting .status-dot { background:var(--color-text-muted); }
.node .status-tag,.schedule-node .status-tag { flex:0 0 52px; width:52px; box-sizing:border-box; justify-content:center; font-size:9px; line-height:14px; padding:0 3px; gap:3px; }
.status-dot { width:5px; height:5px; }
details { margin-top:16px; font-size:12px; }
.replay-mask,.orch-mask { position:fixed; inset:0; z-index:2000; display:flex; align-items:center; justify-content:center; padding:24px; background:rgba(2,6,23,.72); box-sizing:border-box; }
.replay-dialog,.orch-dialog { width:min(1100px,94vw); max-height:94vh; overflow:auto; background:var(--color-surface); color:var(--color-text-primary); border:1px solid var(--color-border-strong); border-radius:10px; padding:16px; box-shadow:0 24px 64px rgba(0,0,0,.45); box-sizing:border-box; }
.orch-dialog { width:min(980px,94vw); height:min(760px,90vh); display:flex; flex-direction:column; }
.orch-dialog .schedule-scroll { flex:1; min-height:0; display:flex; justify-content:center; }
.orch-dialog .schedule-canvas { flex:none; }
.replay-dialog__head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:12px; flex-shrink:0; }
.replay-dialog__head h3 { margin:0; font-size:16px; }
.replay-dialog__head h3 small { margin-left:10px; font-size:11px; font-weight:400; color:var(--color-text-secondary); }
@media(max-width:1000px) { .logistics { grid-template-columns:200px minmax(0,1fr); grid-template-rows:minmax(0,1fr) minmax(260px,45vh); } .inspector { grid-column:1 / -1; } }
</style>
