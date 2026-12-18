<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onUnmounted, ref, watch } from "vue";
import CloudMapDemoMap from "@/cloudmap/CloudMapDemoMap.vue";
import CloudMapDemoPreparation from "@/cloudmap/CloudMapDemoPreparation.vue";
import CloudMapFloodRunPanel from "@/cloudmap/CloudMapFloodRunPanel.vue";
import CloudMapTimeRange from "@/cloudmap/CloudMapTimeRange.vue";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import {
  activeArtifacts, createDemoSession, demoAnomalies, demoEvidence, demoRootIds, demoStages,
  runDemoStage, selectDemoArtifact, setDemoBatch, stageInputs, type DemoArtifact,
} from "@/cloudmap/cloudMapDemo";
import { buildDemoDocument } from "@/cloudmap/cloudMapDemoDocuments";
import { floodInputIds, floodRunContract, floodRunStorageKey, useCloudMapFloodRuns } from "@/cloudmap/cloudMapFloodRun";
import {
  createBattlefield, executeDemoQuery, prepareDemoQuery, restoreDemoPreparation, validDemoBounds, windowUnits,
} from "@/cloudmap/cloudMapDemoPreparation";

const CloudMapSdkCheck = defineAsyncComponent(() => import("@/cloudmap/CloudMapSdkCheck.vue"));
const storageKey = "harness-component-demo:cloudmap-demo-v2";
function readSavedSession(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
const preparation = ref(restoreDemoPreparation(readSavedSession(storageKey),
  readSavedSession("harness-component-demo:cloudmap-demo-v1")));
const battlefield = computed(() => preparation.value.battlefields.find((item) => item.id === preparation.value.current));
const topic = computed(() => battlefield.value?.topics.find((item) => item.id === battlefield.value?.selectedTopicId));
const currentRun = computed(() => preparation.value.runs.find(({ snapshot }) =>
  snapshot.battlefieldId === battlefield.value?.id && snapshot.topicId === topic.value?.id));
const legacy = computed(() => preparation.value.current === null ? preparation.value.legacy : null);
const emptySession = createDemoSession(0, []);
const session = computed(() => currentRun.value?.analysis ?? legacy.value ?? emptySession);
const snapshot = computed(() => currentRun.value?.snapshot);
const isFlood = computed(() => battlefield.value?.scenario === "flood");
const floodRuns = useCloudMapFloodRuns(readSavedSession(floodRunStorageKey),
  (value) => localStorage.setItem(floodRunStorageKey, value));
onUnmounted(floodRuns.dispose);
const floodRun = computed(() => floodRuns.current(snapshot.value));
const floodPlayback = computed(() => floodRun.value && floodRuns.playback[floodRun.value.id]);
const candidateIds = computed(() => snapshot.value?.anomalyIds ?? (legacy.value ? demoAnomalies.map((item) => item.id) : []));
const candidates = computed(() => demoEvidence(candidateIds.value));
const stage = ref(0);
const pane = ref<"step" | "object" | "source" | "run" | "sdk">("step");
const basketTab = ref<"current" | "pending" | "history">("current");
const focused = ref("");
const selectedRegion = ref<string | null>(null);
const collapsed = ref(false);
const question = ref("");
const answer = ref("");
const storageError = ref(false);
const graphPanel = ref<HTMLElement | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const reader = ref<HTMLElement | null>(null);
const report = ref<ReportDocument | null>(null);
const exporting = ref(false);
const exportError = ref("");
const preparationError = ref("");
const showPreparation = ref(false);
const contextFocused = ref(false);
const demoMap = ref<InstanceType<typeof CloudMapDemoMap> | null>(null);
const mapArea = computed(() => {
  const area = snapshot.value?.battlefield ?? battlefield.value;
  const bounds = area && validDemoBounds(area.bounds);
  return bounds && area ? { id: area.id, name: area.name || "战场区域", bounds } : undefined;
});
const preparing = computed(() => Boolean(battlefield.value && (showPreparation.value || !currentRun.value)));
const analysisReady = computed(() => Boolean((snapshot.value?.status === "success" || legacy.value) && !preparing.value));
const floodInput = computed(() => floodInputIds(preparing.value ? undefined : snapshot.value, session.value.batch));

watch(preparation, (value) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
    storageError.value = false;
  } catch {
    storageError.value = true;
  }
}, { deep: true });

watch(session, (value) => {
  const index = demoStages.findIndex((_, step) => !activeArtifacts(value, step).length);
  changeStage(index < 0 ? 6 : index);
  if (isFlood.value) pane.value = "run";
  focused.value = "";
  selectedRegion.value = null;
  contextFocused.value = false;
  basketTab.value = value.batch.length ? "current" : "pending";
}, { immediate: true, flush: "post" });

const byRef = computed(() => new Map(session.value.artifacts.map((artifact) => [artifact.ref, artifact])));
const object = computed(() => byRef.value.get(focused.value));
const anomaly = computed(() => candidates.value.find((item) => item.id === focused.value));
const evidence = computed(() => object.value ? demoEvidence(demoRootIds(object.value)) : anomaly.value ? [anomaly.value] : []);
const highlightedIds = computed(() => [...new Set([...session.value.batch, ...evidence.value.map((item) => item.id)])]);
const active = computed(() => demoStages[stage.value]);
const inputs = computed(() => stageInputs(session.value, stage.value));
const outputs = computed(() => activeArtifacts(session.value, stage.value));
const canRun = computed(() => !isFlood.value && analysisReady.value && (stage.value === 0 ? session.value.batch.length > 0 : inputs.value.length > 0));
const history = computed(() => session.value.artifacts.filter((item) => item.stale).slice().reverse());
const basketItems = computed(() => candidates.value.filter((item) => basketTab.value === "current"
  ? session.value.batch.includes(item.id) : !session.value.batch.includes(item.id)));
const stepSummary = (index: number) => {
  if (!analysisReady.value) return "待异常查询";
  const count = activeArtifacts(session.value, index).length;
  if (count) return `${count} 项产物`;
  if (session.value.artifacts.some((item) => item.stage === index && item.stale)) return "需更新";
  return index === 0 || activeArtifacts(session.value, index - 1).length ? "待执行" : "待上游";
};

const cardWidth = 204;
const columnWidth = 244;
const rowHeight = 124;
const graph = computed(() => {
  const batches = [
    candidates.value.filter((item) => session.value.batch.includes(item.id)),
    ...(isFlood.value ? [] : demoStages.map((_, index) => activeArtifacts(session.value, index))),
  ];
  const nodes = batches.flatMap((items, column) => items.map((item, row) => ({
    id: "ref" in item ? item.ref : item.id,
    item, x: column * columnWidth + 16, y: row * rowHeight + 50, column,
  })));
  const positions = new Map(nodes.map((item) => [item.id, item]));
  const edges = nodes.flatMap((target) => {
    if (!("sourceRefs" in target.item)) return [];
    return target.item.sourceRefs.flatMap((sourceRef) => {
      const from = positions.get(sourceRef);
      if (!from) return [];
      const x = from.x + cardWidth;
      const y = from.y + 49;
      const endY = target.y + 49;
      const middle = (x + target.x) / 2;
      return [{
        id: sourceRef + ">" + target.id, source: sourceRef, target: target.id,
        path: `M ${x} ${y} C ${middle} ${y}, ${middle} ${endY}, ${target.x} ${endY}`
      }];
    });
  });
  const visibleColumns = isFlood.value ? 1 : Math.max(stage.value + 2, ...nodes.map((item) => item.column + 1));
  return {
    nodes, edges, visibleColumns, width: visibleColumns * columnWidth,
    height: Math.max(1, ...batches.map((items) => items.length)) * rowHeight + 52
  };
});
const graphLabels = ["异常输入", ...demoStages.map((item) => item.label)];
const graphRelated = computed(() => {
  const ids = new Set([focused.value]);
  function addSources(id: string) {
    for (const source of byRef.value.get(id)?.sourceRefs ?? []) {
      if (!ids.has(source)) {
        ids.add(source);
        addSources(source);
      }
    }
  }
  addSources(focused.value);
  return ids;
});

async function focus(id: string, scroll = true) {
  contextFocused.value = false;
  focused.value = id;
  selectedRegion.value = null;
  pane.value = "object";
  question.value = "";
  answer.value = "";
  if (!scroll) return;
  await nextTick();
  const panel = graphPanel.value;
  const entry = graph.value.nodes.find((item) => item.id === id);
  if (panel && entry && (entry.x < panel.scrollLeft || entry.x + cardWidth > panel.scrollLeft + panel.clientWidth)) {
    panel.scrollTo({ left: Math.max(0, entry.x - 16), behavior: "smooth" });
  }
}

function focusRegion(id: string) {
  if (id === mapArea.value?.id) {
    inspectContext();
    return;
  }
  const item = candidates.value.find((entry) => entry.regionId === id);
  if (item) void focus(item.id);
  else { focused.value = ""; pane.value = "object"; }
  selectedRegion.value = id;
}

function changeStage(index: number) {
  stage.value = index;
  pane.value = "step";
  question.value = "";
  answer.value = "";
  void nextTick(() => graphPanel.value?.scrollTo({ left: Math.max(0, index * columnWidth - 12), behavior: "smooth" }));
}

function execute() {
  if (!canRun.value) return;
  const result = runDemoStage(session.value, stage.value, snapshot.value?.id);
  if (result.length) void focus(result[0].ref);
}

function startRun() {
  const pending = preparation.value.battlefields.find((item) => !item.locked);
  if (pending) selectBattlefield(pending.id);
  else {
    const area = createBattlefield();
    preparation.value.battlefields.push(area);
    selectBattlefield(area.id);
  }
}

function selectBattlefield(id: string | null) {
  preparation.value.current = id;
  showPreparation.value = false;
  preparationError.value = "";
  focused.value = "";
  selectedRegion.value = null;
  changeStage(stage.value);
  if (isFlood.value) pane.value = "run";
}

function selectTopic(id: string) {
  if (!battlefield.value) return;
  battlefield.value.selectedTopicId = id;
  showPreparation.value = false;
  preparationError.value = "";
  if (isFlood.value) pane.value = "run";
  else void nextTick(inspectContext);
}

const topicStatus = (id: string) => {
  const match = preparation.value.runs.find((item) => item.snapshot.topicId === id);
  if (match?.snapshot.status === "loading") return "查询中";
  if (match?.snapshot.status === "error") return "查询失败";
  if (match?.snapshot.status === "empty") return "无异常";
  if (match?.snapshot.battlefield.scenario === "flood") {
    const run = floodRuns.current(match.snapshot);
    if (!run) return "待演示";
    if (run.outputs.length === floodRunContract.stages.length) return "已完成";
    if (run.failure) return "待重试";
    return floodRuns.playback[run.id] ? "运行中" : "可继续";
  }
  if (match && activeArtifacts(match.analysis, 6).length) return "已完成";
  return match ? "分析中" : "待分析";
};

function inspectContext() {
  focused.value = "";
  contextFocused.value = true;
  selectedRegion.value = mapArea.value?.id ?? null;
  pane.value = "object";
}

function locateArea() {
  if (!mapArea.value) return;
  inspectContext();
  void nextTick(() => demoMap.value?.fitArea());
}

async function query(simulateFailure: boolean) {
  const area = battlefield.value;
  if (!area?.selectedTopicId) return;
  preparationError.value = "";
  try {
    const { run, created } = prepareDemoQuery(preparation.value, area, area.selectedTopicId);
    showPreparation.value = false;
    if (created) await executeDemoQuery(run.snapshot, simulateFailure);
  } catch (error) {
    preparationError.value = (error as Error).message;
  }
}

async function retryQuery() {
  const prior = snapshot.value;
  if (!prior || prior.status !== "error") return;
  prior.attempt++;
  prior.status = "loading";
  prior.error = "";
  await executeDemoQuery(prior);
}

function startFloodRun(simulateFailure: boolean) {
  if (snapshot.value && floodInput.value.length) floodRuns.start(snapshot.value, floodInput.value, simulateFailure);
}

function advanceFloodRun(mode: "manual" | "auto") {
  if (floodRun.value) void floodRuns.advance(floodRun.value.id, mode);
}

function stopFloodRun() {
  if (floodRun.value) floodRuns.stop(floodRun.value.id);
}

function toggleInput(id: string, event: Event) {
  if (!candidateIds.value.includes(id)) return;
  const checked = (event.target as HTMLInputElement).checked;
  setDemoBatch(session.value, id, checked);
  if (checked) basketTab.value = "current";
  const previousPane = pane.value;
  void focus(id);
  pane.value = previousPane;
}

function localQuestion() {
  question.value = active.value.question;
  const item = object.value;
  if (item) {
    answer.value = `${item.name}（${item.ref}）。${item.summary} 引用 ${item.sourceRefs.join("、")}。待确认：${item.gap}`;
  } else if (anomaly.value) {
    answer.value = `${anomaly.value.summary} 观测时段 ${anomaly.value.window}，来源为${anomaly.value.source}。`;
  } else {
    answer.value = canRun.value ? `当前可执行「${active.value.label}」。完成后可选择产物复核引用与缺项。`
      : "请先在上一步选择输入产物，再执行当前步骤。";
  }
}

function openDocument(item: DemoArtifact) {
  report.value = buildDemoDocument(item, session.value.artifacts, snapshot.value);
  exportError.value = "";
  dialog.value?.showModal();
  void nextTick(() => { if (reader.value) reader.value.scrollTop = 0; });
}

function jumpToSection(id: string) {
  const target = document.getElementById(`section-${id}`);
  target?.scrollIntoView({ block: "start", behavior: "smooth" });
}

async function exportReport() {
  if (!report.value || exporting.value) return;
  exporting.value = true;
  exportError.value = "";
  try {
    const { downloadCloudMapDemoDocx } = await import("@/cloudmap/exportCloudMapDemoDocx");
    await downloadCloudMapDemoDocx(report.value);
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : "DOCX 导出失败";
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <main class="cloudmap-workspace cloudmap-demo" :aria-label="isFlood ? '云图洪涝应急演示' : '云图七步演示'">
    <header class="demo-header">
      <div>
        <h2>云图分析</h2>
        <p>{{ battlefield?.name || (legacy ? '旧版演示记录' : '新战场') }} · 内置演示<span v-if="currentRun || legacy"> · 运行 {{ session.run }}</span></p>
      </div>
      <button type="button" @click="startRun">新建战场</button>
    </header>
    <nav v-if="battlefield" class="demo-preparation-bar" aria-label="前置步骤">
      <button type="button" :aria-pressed="preparing" @click="showPreparation = true">前置 · 定义战场与选择主题</button>
      <span v-if="topic">{{ topic.name || '未命名主题' }} · {{ topicStatus(topic.id) }}</span>
      <button v-if="currentRun && showPreparation" type="button" @click="showPreparation = false">返回分析</button>
    </nav>
    <nav v-if="!isFlood" class="demo-steps" aria-label="分析步骤">
      <button v-for="(item, index) in demoStages" :key="item.id" type="button" :class="{ active: analysisReady && stage === index }"
        :data-kind="item.id" :aria-current="analysisReady && stage === index ? 'step' : undefined"
        :disabled="!analysisReady" @click="changeStage(index)">
        <span>{{ index + 1 }}</span><strong>{{ item.label }}</strong><small>{{ stepSummary(index) }}</small>
      </button>
    </nav>

    <div class="demo-workbench" :class="{ 'map-collapsed': collapsed }">
      <aside class="demo-panel demo-basket" aria-label="分析栏">
        <h3>分析栏</h3>
        <section class="demo-context-card demo-context-card--battlefield" aria-labelledby="demo-battlefield-label">
          <h4 id="demo-battlefield-label"><label for="demo-battlefield-select">战场</label></h4>
          <select id="demo-battlefield-select" :title="battlefield?.name"
            :value="preparation.current ?? 'legacy'" @change="selectBattlefield(($event.target as HTMLSelectElement).value === 'legacy' ? null : ($event.target as HTMLSelectElement).value)">
            <option v-for="area in preparation.battlefields" :key="area.id" :value="area.id">{{ area.name || '未命名战场' }} · {{ area.locked ? '已锁定' : '草稿' }}</option>
            <option v-if="preparation.legacy" value="legacy">旧版演示记录</option>
          </select>
          <button v-if="battlefield" class="demo-text-btn" type="button" aria-label="查看战场条件"
            @click="inspectContext">查看条件</button>
          <CloudMapTimeRange v-if="battlefield?.locked" :start="battlefield.locked.window.start" :end="battlefield.locked.window.end" />
          <small v-else-if="battlefield">条件尚未提交</small>
        </section>
        <section v-if="battlefield" class="demo-context-card demo-context-card--topic" aria-labelledby="demo-topic-label">
          <h4 id="demo-topic-label">主题</h4>
          <button v-for="item in battlefield.topics" :key="item.id" type="button" class="demo-text-btn demo-topic-button"
            :aria-pressed="item.id === battlefield.selectedTopicId" @click="selectTopic(item.id)">
            <span>{{ item.name || '未命名主题' }}</span>
            <small>{{ topicStatus(item.id) }}</small>
          </button>
          <small v-if="!battlefield.topics.length">尚未添加主题</small>
        </section>
        <div class="demo-tabs">
          <button v-for="[value, label, count] in [
            ['current', '本次', session.batch.length], ['pending', '待分析', candidates.length - session.batch.length],
            ['history', '历史', history.length],
          ] as const" :key="value" type="button" :aria-pressed="basketTab === value" @click="basketTab = value">{{
            label }} {{ count }}</button>
        </div>
        <div v-if="basketTab === 'history'" class="demo-stack">
          <p v-if="!history.length" class="demo-muted">暂无历史版本</p>
          <button v-for="item in history" :key="item.ref" type="button" class="demo-basket-card"
            data-kind="history" :class="{ active: focused === item.ref }" @click="focus(item.ref)">
            <strong>{{ item.name }}</strong><small>{{ item.ref }} · 历史</small>
          </button>
        </div>
        <div v-else class="demo-stack">
          <p v-if="!basketItems.length" class="demo-muted">暂无{{ basketTab === 'current' ? '本次' : '待分析' }}异常</p>
          <div v-for="item in basketItems" :key="item.id" class="demo-basket-card"
            data-kind="anomaly" :class="{ active: focused === item.id }">
            <button type="button" @click="focus(item.id)">
              <strong>{{ item.name }}</strong><small>{{ item.id }} · {{ item.type }}</small>
            </button>
            <label><input type="checkbox" :checked="session.batch.includes(item.id)"
                @change="toggleInput(item.id, $event)" />本次输入</label>
          </div>
        </div>
        <p v-if="storageError" class="demo-muted" role="status">浏览器无法保存当前运行。刷新前请完成所需导出。</p>
      </aside>

      <div v-if="battlefield && preparing" class="demo-panel">
        <CloudMapDemoPreparation :battlefield="battlefield" :error="preparationError" @query="query" @locate="locateArea" />
      </div>
      <section v-else-if="snapshot && snapshot.status !== 'success'" class="demo-panel demo-query-state" aria-label="异常查询">
        <h3>异常查询</h3>
        <p>{{ snapshot.question }}</p>
        <p v-if="snapshot.status === 'loading'" role="status">正在查询演示记录…</p>
        <p v-else-if="snapshot.status === 'empty'" role="status">未发现匹配异常。可选择同战场的其他主题继续分析。</p>
        <template v-else>
          <p role="alert">{{ snapshot.error }}</p>
          <button type="button" class="demo-primary" @click="retryQuery">按锁定条件重试</button>
        </template>
      </section>
      <section v-else class="demo-panel demo-graph" aria-label="分析关系图">
        <div class="demo-graph-head">
          <h3>分析关系图</h3><button type="button"
            @click="graphPanel?.scrollTo({ left: 0, top: 0, behavior: 'smooth' })">回到输入</button>
        </div>
        <div ref="graphPanel" class="demo-graph-scroll" tabindex="0" aria-label="可滚动的分析图">
          <div class="demo-graph-canvas" :style="{ width: graph.width + 'px', height: graph.height + 'px' }">
            <strong v-for="(label, index) in graphLabels.slice(0, graph.visibleColumns)" :key="label"
              class="demo-column-label" :style="{ left: index * columnWidth + 16 + 'px' }">{{ label }}</strong>
            <svg class="demo-edges" :width="graph.width" :height="graph.height" aria-hidden="true">
              <path v-for="edge in graph.edges" :key="edge.id" :d="edge.path"
                :class="{ related: graphRelated.has(edge.source) && graphRelated.has(edge.target) }" />
            </svg>
            <button v-for="entry in graph.nodes" :key="entry.id" type="button" class="demo-graph-card"
              :class="{ active: focused === entry.id, related: graphRelated.has(entry.id) }"
              :data-kind="demoStages[entry.column - 1]?.id ?? 'anomaly'"
              :style="{ left: entry.x + 'px', top: entry.y + 'px', width: cardWidth + 'px' }"
              :aria-pressed="focused === entry.id" @click="focus(entry.id, false)">
              <small>{{ 'level' in entry.item ? entry.item.level : entry.item.type }}</small>
              <strong>{{ entry.item.name }}</strong>
              <span>{{ entry.id }}</span>
            </button>
          </div>
        </div>
      </section>

      <aside class="demo-panel demo-inspector" aria-label="右侧检查器">
        <div class="demo-tabs demo-inspector-switch" role="group" aria-label="检查器视图">
          <template v-for="[value, label] in [['step', '步骤'], ['object', '对象'], ['source', '知识溯源'], ['run', '运行'], ['sdk', 'SDK 自检']] as const" :key="value">
            <button v-if="value !== 'step' || !isFlood" type="button" :data-pane="value" :aria-pressed="pane === value"
              @click="pane = value">{{ label }}</button>
          </template>
        </div>
        <CloudMapSdkCheck v-if="pane === 'sdk'" class="demo-stack demo-inspector-pane" data-pane="sdk" />
        <CloudMapFloodRunPanel v-else-if="pane === 'run'" :key="topic?.id" class="demo-inspector-pane" data-pane="run"
          :eligible="isFlood" :query-status="snapshot?.status" :input-count="floodInput.length" :run="floodRun"
          :playback="floodPlayback" :storage-error="floodRuns.storageError.value" @start="startFloodRun"
          @advance="advanceFloodRun" @stop="stopFloodRun" @evidence="focus" />
        <section v-else-if="pane === 'step'" class="demo-stack demo-inspector-pane" data-pane="step">
          <template v-if="!analysisReady">
            <h3>{{ preparing ? '准备本次运行' : '异常查询' }}</h3>
            <p>保存战场和主题后提交查询，再从分析栏勾选返回的异常开始目标判性。</p>
          </template>
          <template v-else>
          <h3>{{ active.label }}</h3>
          <p class="demo-muted">{{ stage === 0 ? '从分析栏选择至少一条异常。'
            : stage >= 4 ? '从上一步选择一项产物。' : '从上一步选择一项或多项产物。' }}</p>
          <p v-if="stage === 0">{{ session.batch.length }} 条异常已选</p>
          <ul v-else class="demo-ref-list">
            <li v-for="item in activeArtifacts(session, stage - 1)" :key="item.ref">
              <label><input :type="stage >= 4 ? 'radio' : 'checkbox'" name="stage-input"
                  :checked="session.selected.includes(item.ref)"
                  @change="selectDemoArtifact(session, item, ($event.target as HTMLInputElement).checked)" />{{
                    item.name }}</label>
            </li>
          </ul>
          <button class="demo-primary" type="button" :disabled="!canRun" @click="execute">{{ outputs.length ? '重新执行' :
            active.action }}</button>
          <button v-for="item in outputs" :key="item.ref" type="button" class="demo-text-btn demo-output"
            :data-kind="demoStages[item.stage]?.id" @click="focus(item.ref)">{{ item.name }} →</button>
          </template>
        </section>
        <section v-else-if="pane === 'object'" class="demo-stack demo-inspector-pane" data-pane="object">
          <template v-if="contextFocused && battlefield">
            <h3>{{ battlefield.name || '未命名战场' }}</h3>
            <dl>
              <dt>区域</dt><dd>{{ mapArea ? Object.values(mapArea.bounds).join(' / ') : '待填写' }}</dd>
              <dt>重点关注</dt><dd>{{ battlefield.focusAreas.join('、') || '全部' }}</dd>
              <dt>关键词</dt><dd>{{ battlefield.keywords.join('、') || '全部' }}</dd>
              <dt>状态</dt><dd>{{ battlefield.locked ? '已锁定' : '草稿' }}</dd>
            </dl>
            <template v-if="topic">
              <h4>{{ topic.name || '未命名主题' }}</h4>
              <p>{{ topic.purpose || '待填写关注目的' }}</p>
              <dl>
                <dt>主题类型</dt><dd>{{ topic.type }}</dd>
                <dt>主题关注</dt><dd>{{ topic.focusAreas.join('、') || '全部' }}</dd>
                <dt>主题关键词</dt><dd>{{ topic.keywords.join('、') || '全部' }}</dd>
                <template v-if="!isFlood">
                  <dt>参与方</dt><dd>红方 {{ topic.participants.red.join('、') || '待明确' }} · 蓝方 {{ topic.participants.blue.join('、') || '待明确' }}</dd>
                </template>
                <dt>窗口</dt><dd>{{ topic.observationWindow.amount ?? '待填写' }} {{ windowUnits[topic.observationWindow.unit] }}</dd>
              </dl>
            </template>
          </template>
          <template v-else-if="object">
            <small class="demo-muted demo-kind" :data-kind="object.stale ? 'history' : demoStages[object.stage]?.id">
              {{ object.ref }} · {{ object.stale ? '历史版本' : object.status }}
            </small>
            <h3>{{ object.name }}</h3>
            <p>{{ object.summary }}</p>
            <dl>
              <template v-for="[label, value] in object.fields" :key="label">
                <dt>{{ label }}</dt>
                <dd>{{ value }}</dd>
              </template>
              <dt>来源异常</dt>
              <dd>{{ object.anomaly.replaceAll(',', ' / ') }}</dd>
              <dt>待确认</dt>
              <dd>{{ object.gap }}</dd>
            </dl>
            <button v-if="object.stage < 6 && !object.stale" type="button" class="demo-primary"
              @click="selectDemoArtifact(session, object, true); changeStage(object.stage + 1)">选为下一步输入</button>
            <button v-if="object.stage >= 4" type="button" class="demo-primary"
              @click="openDocument(object)">预览完整文书</button>
            <h4 v-if="object.children.length">组内产出</h4>
            <details v-for="item in object.children" :key="item.id">
              <summary>{{ item.section }} · {{ item.name }}</summary>
              <dl><template v-for="[label, value] in item.fields" :key="label">
                  <dt>{{ label }}</dt>
                  <dd>{{ value }}</dd>
                </template>
              </dl>
            </details>
          </template>
          <template v-else-if="anomaly">
            <small class="demo-muted demo-kind" data-kind="anomaly">{{ anomaly.id }} · {{ anomaly.type }}</small>
            <h3>{{ anomaly.name }}</h3>
            <p>{{ anomaly.summary }}</p>
            <dl>
              <dt>区域</dt>
              <dd>{{ anomaly.regionId }}</dd>
              <dt>时段</dt>
              <dd>{{ anomaly.window }}</dd>
              <dt>{{ isFlood ? '记录设备' : '装备' }}</dt>
              <dd>{{ anomaly.equipment.join('、') }}</dd>
              <dt>来源</dt>
              <dd>{{ anomaly.source }}</dd>
            </dl>
          </template>
          <template v-else-if="selectedRegion">
            <h3>{{ selectedRegion }} · 演示区域</h3>
            <p>在当前分析栏中暂无对应观测。</p>
          </template>
          <p v-else class="demo-muted">请选择一个异常或步骤产物</p>
        </section>
        <section v-else class="demo-stack demo-inspector-pane" data-pane="source">
          <h3>知识溯源</h3>
          <dl v-if="snapshot">
            <dt>查询快照</dt><dd>{{ snapshot.id }}</dd>
            <dt>战场／主题</dt><dd>{{ snapshot.battlefield.name }}／{{ snapshot.topic.name }}</dd>
            <dt>数据集</dt><dd>{{ snapshot.datasetVersion }}</dd>
            <dt>查询时间</dt><dd>{{ snapshot.submittedAt }}</dd>
            <dt>有效时段</dt><dd><CloudMapTimeRange :start="snapshot.window.start" :end="snapshot.window.end" /></dd>
            <dt>战场条件</dt><dd>{{ [...snapshot.battlefield.focusAreas, ...snapshot.battlefield.keywords].join('、') || '全部' }}</dd>
            <dt>主题条件</dt><dd>{{ [...snapshot.topic.focusAreas, ...snapshot.topic.keywords].join('、') || '全部' }}</dd>
          </dl>
          <p v-else-if="legacy" class="demo-muted">此版本早于战场和主题快照。</p>
          <template v-if="object">
            <p>{{ object.source }}</p>
            <h4>直接上游</h4>
            <button v-for="id in object.sourceRefs" :key="id" type="button" class="demo-text-btn" @click="focus(id)">
              {{byRef.get(id)?.name ?? demoAnomalies.find((item) => item.id === id)?.name ?? id}} · {{ id }}
            </button>
          </template>
          <h4 v-if="evidence.length">观测证据</h4>
          <div v-for="item in evidence" :key="item.id" class="demo-source">
            <button type="button" class="demo-text-btn" @click="focus(item.id)">{{ item.id }} · {{ item.name }}</button>
            <small>{{ item.source }} · {{ item.window }}</small>
            <p>{{ item.summary }}</p>
          </div>
          <p v-if="!evidence.length" class="demo-muted">请选择对象以查看它引用的观测</p>
        </section>
        <section v-if="analysisReady && !isFlood && pane !== 'run' && pane !== 'sdk'" class="demo-qa demo-stack">
          <h4>本地问答</h4>
          <button type="button" class="demo-text-btn" @click="localQuestion">{{ active.question }}</button>
          <p v-if="question" role="status">{{ answer }}</p>
        </section>
      </aside>

      <div class="demo-map">
        <CloudMapDemoMap ref="demoMap" v-model:collapsed="collapsed" :selected-ids="highlightedIds" :region-id="selectedRegion"
          :anomaly-ids="candidateIds" :area="mapArea"
          @anomaly="focus($event)" @region="focusRegion" />
      </div>
    </div>

    <dialog ref="dialog" class="demo-dialog" aria-labelledby="demo-document-title" @close="report = null">
      <template v-if="report">
        <header>
          <div>
            <h2 id="demo-document-title">{{ report.metadata.title }}</h2><small>{{ report.metadata.reportNo }}</small>
          </div>
          <button type="button" class="demo-primary" :disabled="exporting" @click="exportReport">{{ exporting ? '导出中…' :
            '下载 DOCX' }}</button>
          <button type="button" @click="dialog?.close()">关闭</button>
        </header>
        <p v-if="exportError" class="demo-export-error" role="alert">{{ exportError }}</p>
        <div class="demo-reader">
          <nav aria-label="文书目录">
            <button v-for="section in report.sections" :key="section.id" type="button"
              @click="jumpToSection(section.id)">{{ section.title }}</button>
          </nav>
          <div ref="reader" class="demo-reader-body">
            <ReportRenderer :document="report" />
          </div>
        </div>
      </template>
    </dialog>
  </main>
</template>

<style scoped>
.cloudmap-workspace { overflow: hidden; }
.demo-preparation-bar { display: flex; align-items: center; gap: 8px; flex: none; }
.demo-preparation-bar > span { color: var(--color-text-secondary); }
.demo-context-card, .demo-query-state { display: grid; align-content: start; gap: 7px; }
.demo-context-card select { min-width: 0; width: 100%; color: var(--color-text-primary); background: var(--color-surface-muted); border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 5px; text-overflow: ellipsis; }
.demo-context-card { padding-block-end: 8px; border-bottom: 1px solid var(--color-border); overflow-wrap: anywhere; }
.demo-context-card small { color: var(--color-text-secondary); }
.demo-context-card button[aria-pressed="true"] { border-color: var(--color-primary); }
.demo-topic-button { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 2px 6px; }
.demo-topic-button small { white-space: nowrap; }
.demo-query-state { padding: 14px; }
.demo-query-state button { justify-self: start; }
.cloudmap-demo {
  --demo-accent: var(--color-primary);
  min-height: 0;
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  color: var(--color-text-primary);
  gap: 9px;
  font-size: 13px;
}

.cloudmap-demo :is(h2, h3, h4, p, dl, ul) {
  margin: 0;
}

.cloudmap-demo button {
  font: inherit;
  color: inherit;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 5px;
  padding: 6px 9px;
  cursor: pointer;
}

.cloudmap-demo :deep(.report-renderer) {
  font-size: 14px;
}

.cloudmap-demo button:hover:not(:disabled),
.cloudmap-demo button.active {
  border-color: var(--demo-accent);
}

.cloudmap-demo button:disabled {
  opacity: 0.5;
  cursor: default;
}

.cloudmap-demo .demo-primary {
  color: #fff;
  background: var(--demo-accent);
  border-color: var(--demo-accent);
  font-weight: 650;
}

.demo-header,
.demo-graph-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.demo-header h2 {
  font-size: 17px;
}

.demo-header p {
  color: var(--color-text-secondary);
  font-size: 12px;
}

.demo-steps {
  display: grid;
  grid-template-columns: repeat(7, minmax(105px, 1fr));
  gap: 5px;
  overflow-x: auto;
}

.demo-steps button {
  display: grid;
  grid-template-columns: 22px 1fr;
  gap: 3px;
  text-align: left;
  align-items: center;
}

.demo-steps button.active {
  background: color-mix(in srgb, var(--demo-accent) 12%, var(--color-surface));
}

.demo-steps button span {
  grid-row: span 2;
  align-self: start;
  width: 18px;
  height: 18px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  text-align: center;
  font-size: 11px;
  line-height: 17px;
}

.demo-steps button.active span {
  background: var(--demo-accent);
  border-color: var(--demo-accent);
  color: #fff;
}

.demo-steps button small,
.demo-muted,
.demo-source small {
  color: var(--color-text-secondary);
}

.demo-workbench {
  display: grid;
  grid-template-columns: minmax(152px, 0.58fr) minmax(235px, 2fr) minmax(205px, 0.85fr) minmax(264px, 1.35fr);
  gap: 6px;
  flex: 1;
  min-height: 0;
}

.demo-workbench.map-collapsed {
  grid-template-columns: minmax(152px, 0.48fr) minmax(235px, 2fr) minmax(225px, 0.75fr) 43px;
}

.demo-panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 7px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.demo-panel h3 {
  font-size: 14px;
}

.demo-panel h4 {
  font-size: 12px;
}

.demo-basket,
.demo-inspector {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
}

.demo-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  flex: none;
}

.demo-tabs button {
  font-size: 11px;
  padding: 4px 6px;
}

.demo-tabs button[aria-pressed="true"] {
  border-color: var(--demo-accent);
  color: var(--demo-accent);
}

.demo-stack {
  display: flex;
  flex-direction: column;
  flex: none;
  gap: 8px;
  overflow-wrap: anywhere;
}

.demo-basket-card {
  border: 1px solid var(--color-border);
  border-left: 2px solid var(--color-warning, #bd7718);
  border-radius: 5px;
  background: var(--color-surface-muted);
}

.demo-basket-card.active {
  border-color: var(--demo-accent);
}

.demo-basket-card>button,
button.demo-basket-card {
  text-align: left;
  width: 100%;
}

.demo-basket-card>button {
  border: 0;
  background: transparent;
}

.demo-basket-card strong,
.demo-basket-card small {
  display: block;
}

.demo-basket-card small {
  margin-top: 3px;
  color: var(--color-text-secondary);
}

.demo-basket-card label {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  padding: 0 6px 5px;
}

.demo-graph {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.demo-graph-head {
  padding: 7px 9px;
  border-bottom: 1px solid var(--color-border);
}

.demo-graph-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  background-color: var(--color-surface-muted);
  background-image: radial-gradient(var(--color-border) 0.75px, transparent 0.75px);
  background-size: 15px 15px;
}

.demo-graph-canvas {
  position: relative;
}

.demo-column-label {
  position: absolute;
  top: 16px;
  color: var(--color-text-secondary);
}

.demo-edges {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.demo-edges path {
  fill: none;
  stroke: var(--color-border-strong);
  stroke-width: 2;
}

.demo-edges path.related {
  stroke: var(--demo-accent);
  stroke-width: 3;
}

.cloudmap-demo .demo-graph-card {
  height: 98px;
  position: absolute;
  display: grid;
  gap: 3px;
  align-content: center;
  text-align: left;
  border-inline-start: 3px solid var(--color-border-strong);
  overflow: hidden;
}

.demo-graph-card small,
.demo-graph-card span {
  color: var(--color-text-secondary);
  font-size: 11px;
}

.cloudmap-demo .demo-graph-card.related {
  border-inline-start-color: var(--demo-accent);
}

.demo-inspector dl {
  display: grid;
  grid-template-columns: minmax(72px, 1fr) 1.45fr;
  gap: 6px;
  padding: 8px 0;
  border-top: 1px solid var(--color-border);
}

.demo-inspector dt {
  color: var(--color-text-secondary);
}

.demo-inspector dd {
  margin: 0;
}

.demo-inspector details {
  padding: 6px;
  border: 1px solid var(--color-border);
  border-radius: 4px;
}

.demo-inspector summary {
  cursor: pointer;
}

.demo-ref-list {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 6px;
}

.demo-ref-list label {
  display: flex;
  gap: 4px;
  align-items: flex-start;
}

.cloudmap-demo .demo-text-btn {
  text-align: left;
  overflow-wrap: anywhere;
}

.demo-qa,
.demo-source {
  padding-top: 10px;
  border-top: 1px solid var(--color-border);
}

.demo-source small {
  display: block;
  margin: 5px 0;
}

.demo-map {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.demo-dialog {
  position: fixed;
  inset: 0;
  width: min(1220px, 94vw);
  height: 88vh;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-text-primary);
  background: var(--color-surface);
  overflow: hidden;
}

.demo-dialog[open] {
  display: flex;
  flex-direction: column;
}

.demo-dialog::backdrop {
  background: #0b132785;
}

[data-theme="dark-navy"] .cloudmap-demo {
  --demo-kind-color: var(--color-accent);
  color: var(--color-text-primary);
  accent-color: var(--color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="anomaly"] {
  --demo-kind-color: var(--color-warning);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="history"] {
  --demo-kind-color: var(--color-text-muted);
}

[data-theme="dark-navy"] .cloudmap-demo :is([data-kind="plan-analysis"], [data-kind="converge"]) {
  --demo-kind-color: var(--color-analysis);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="blue"] {
  --demo-kind-color: var(--color-primary);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="red"] {
  --demo-kind-color: var(--color-danger);
}

[data-theme="dark-navy"] .cloudmap-demo [data-kind="assessment"] {
  --demo-kind-color: var(--color-success);
}

[data-theme="dark-navy"] .demo-header h2,
[data-theme="dark-navy"] .demo-panel h3 {
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .demo-basket {
  background: var(--color-surface-muted);
}

[data-theme="dark-navy"] .demo-context-card--battlefield {
  --demo-context-color: var(--color-primary);
}

[data-theme="dark-navy"] .demo-context-card--topic {
  --demo-context-color: var(--color-analysis);
}

[data-theme="dark-navy"] .demo-context-card {
  flex-shrink: 0;
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--demo-context-color) 45%, var(--color-border));
  border-inline-start: 3px solid var(--demo-context-color);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--demo-context-color) 9%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .demo-context-card h4 {
  color: color-mix(in srgb, var(--demo-context-color) 55%, var(--color-text-title));
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-text-btn {
  padding: 5px 6px;
  font-size: 12px;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-context-card .demo-topic-button[aria-pressed="true"] {
  border-color: var(--demo-context-color);
  background: color-mix(in srgb, var(--demo-context-color) 23%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .demo-context-card .demo-topic-button[aria-pressed="true"] small {
  color: color-mix(in srgb, var(--demo-context-color) 40%, var(--color-text-title));
}

[data-theme="dark-navy"] .demo-inspector,
[data-theme="dark-navy"] .demo-graph-head,
[data-theme="dark-navy"] .demo-graph-card {
  background: var(--color-surface-raised);
}

[data-theme="dark-navy"] .demo-graph-scroll {
  background-color: var(--graph-canvas-bg);
  background-image: radial-gradient(var(--color-border-subtle) 0.75px, transparent 0.75px);
}

[data-theme="dark-navy"] .demo-column-label {
  color: var(--color-accent);
}

[data-theme="dark-navy"] .demo-edges path {
  stroke: var(--graph-edge-stroke);
}

[data-theme="dark-navy"] .demo-edges path.related {
  stroke: var(--color-accent);
}

[data-theme="dark-navy"] .cloudmap-demo button:not(.demo-primary):is(.active, [aria-pressed="true"]),
[data-theme="dark-navy"] .demo-basket-card.active {
  background: var(--color-surface-active);
  border-color: var(--color-primary);
  color: var(--color-text-primary);
}

[data-theme="dark-navy"] .demo-basket-card:not(.active) {
  background: var(--color-surface-inset);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="step"] {
  --demo-pane-color: var(--color-primary);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="object"] {
  --demo-pane-color: var(--color-accent);
}

[data-theme="dark-navy"] .demo-inspector [data-pane="source"] {
  --demo-pane-color: var(--color-analysis);
}

[data-theme="dark-navy"] .demo-inspector-switch {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

[data-theme="dark-navy"] .demo-inspector-switch button {
  min-height: 36px;
  min-width: 0;
  padding: 6px 2px;
  background: color-mix(in srgb, var(--demo-pane-color) 13%, var(--color-surface-inset));
  border-color: color-mix(in srgb, var(--demo-pane-color) 42%, var(--color-border));
  box-shadow: inset 0 2px var(--demo-pane-color);
  color: color-mix(in srgb, var(--demo-pane-color) 55%, var(--color-text-primary));
  font-weight: 650;
}

[data-theme="dark-navy"] .cloudmap-demo .demo-inspector-switch button:is(:hover, [aria-pressed="true"]) {
  background: color-mix(in srgb, var(--demo-pane-color) 29%, var(--color-surface-inset));
  border-color: var(--demo-pane-color);
  color: var(--color-text-title);
}

[data-theme="dark-navy"] .demo-inspector-pane {
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--demo-pane-color) 48%, var(--color-border));
  border-inline-start: 3px solid var(--demo-pane-color);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--demo-pane-color) 7%, var(--color-surface-inset));
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card, .demo-output) {
  border-inline-start-width: 1px;
  box-shadow: inset 3px 0 var(--demo-kind-color);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card, .demo-output):not(.active):hover {
  background: var(--color-surface-hover);
}

[data-theme="dark-navy"] .cloudmap-demo :is(.demo-graph-card, .demo-basket-card) small,
[data-theme="dark-navy"] .cloudmap-demo .demo-kind {
  color: color-mix(in srgb, var(--demo-kind-color) 75%, var(--color-text-primary));
}

[data-theme="dark-navy"] .demo-steps button:not(:disabled) span {
  border-color: var(--demo-kind-color);
  color: color-mix(in srgb, var(--demo-kind-color) 75%, var(--color-text-primary));
}

[data-theme="dark-navy"] .cloudmap-demo .demo-primary,
[data-theme="dark-navy"] .demo-steps button.active span {
  color: var(--color-text-inverse);
}

[data-theme="dark-navy"] .demo-steps button.active span {
  background: var(--demo-kind-color);
  border-color: var(--demo-kind-color);
}

[data-theme="dark-navy"] .cloudmap-demo .demo-primary:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

[data-theme="dark-navy"] .cloudmap-demo :is(button, input, select, textarea, [tabindex]):focus-visible {
  outline: 2px solid var(--color-focus-ring);
}

[data-theme="dark-navy"] .demo-dialog {
  background: var(--color-surface-overlay);
  border-color: var(--color-border-strong);
}

.demo-dialog header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--color-border);
}

.demo-dialog header>div {
  flex: 1;
}

.demo-dialog h2 {
  font-size: 17px;
}

.demo-reader {
  display: grid;
  grid-template-columns: minmax(155px, 230px) minmax(0, 1fr);
  flex: 1;
  min-height: 0;
}

.demo-reader nav,
.demo-reader-body {
  overflow: auto;
  min-height: 0;
  padding: 12px;
}

.demo-reader nav {
  border-right: 1px solid var(--color-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.demo-reader nav button {
  text-align: left;
  flex-shrink: 0;
}

.demo-export-error {
  color: var(--color-danger);
  padding: 8px 16px;
}

@media (max-width: 1050px) {

  .demo-workbench,
  .demo-workbench.map-collapsed {
    grid-template-columns: 160px minmax(200px, 1fr) 220px;
    grid-template-rows: minmax(285px, 1fr) 380px;
    overflow: auto;
  }

  .demo-map {
    grid-column: 1 / -1;
    grid-row: 2;
  }

  .map-collapsed {
    grid-template-rows: minmax(285px, 1fr) 100px !important;
  }

  .map-collapsed .demo-map {
    width: 43px;
    justify-self: end;
  }
}

@media (max-width: 660px) {

  .demo-workbench,
  .demo-workbench.map-collapsed {
    grid-template-columns: 125px minmax(170px, 1fr);
    grid-template-rows: 275px 230px 380px;
  }

  .demo-inspector {
    grid-column: 1 / -1;
  }

  .demo-map {
    grid-row: 3;
  }

  .demo-workbench.map-collapsed {
    grid-template-rows: 275px 230px 100px !important;
  }

  .demo-reader {
    grid-template-columns: 105px minmax(0, 1fr);
  }
}
</style>
