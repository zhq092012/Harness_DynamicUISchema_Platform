<script setup lang="ts">
/**
 * 云图分析工作台。
 * Graph 和 Inspector 只展示当前 Run，选择成功后调用服务执行下一阶段。
 */
import { computed, onUnmounted, ref, watch } from "vue";
import { useFullscreenPanel } from "@/composables/useFullscreenPanel";
import {
  buildCloudMapWorkflowGraph,
  nextWorkflowStage,
  shouldAdvanceAfterSelection,
  type CloudMapGraphNode,
  type CloudMapGraphStage,
} from "@/cloudmap/cloudMapWorkflowGraph";
import {
  createCloudMapWorkflowRun,
  executeCloudMapWorkflowStage,
  listCloudMapWorkflowRuns,
  loadCloudMapWorkflowRun,
  retryCloudMapWorkflowStage,
  selectCloudMapWorkflowCandidate,
  type CloudMapWorkflowArtifact,
  type CloudMapWorkflowBundle,
  type CloudMapWorkflowRun,
} from "@/cloudmap/cloudMapWorkflowClient";
import type { CloudMapAnalysisHandoff } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** Task A 确认快照。 */
  handoff: CloudMapAnalysisHandoff | null;
  /** 地图当前对准的异常。 */
  focusedAnomalyId?: string | null;
}>();

const emit = defineEmits<{
  /** 返回异常查询。 */
  back: [];
  /** 在图上点异常快照时，让地图对准该异常。 */
  "focus-anomaly": [anomalyId: string];
}>();

const rootRef = ref<HTMLElement | null>(null);
const { isFullscreen, toggleFullscreen } = useFullscreenPanel(rootRef);
const runs = ref<CloudMapWorkflowRun[]>([]);
const bundle = ref<CloudMapWorkflowBundle | null>(null);
const activeStage = ref<CloudMapGraphStage>("SNAPSHOT");
const view = ref<"graph" | "map">("graph");
const errorText = ref<string | null>(null);
const busy = ref(false);
const openRaw = ref<string | null>(null);
const candidateQuery = ref("");
const scale = ref(1);
let mounted = true;
let restoreToken = 0;

onUnmounted(() => {
  mounted = false;
});

/**
 * 监听确认快照。
 * 回调不返回清理函数。
 * 作用：只刷新可恢复列表，不自动执行工具。
 */
watch(() => props.handoff?.preparationId, () => {
  void refreshRuns();
}, { immediate: true });

/**
 * 监听当前 Run。
 * 回调不返回清理函数。
 * 作用：打开 Run 后聚焦服务端当前阶段。
 */
watch(() => bundle.value?.run.runId, () => {
  const stage = bundle.value?.run.currentStage;
  activeStage.value = isStage(stage) ? stage : "RISK_ASSESSMENT";
  openRaw.value = null;
});

/**
 * 计算当前 Run 的图。
 * 返回节点和边。没有 Run 时为空。
 * 作用：画布只投影这一次分析。
 */
const graph = computed(() => bundle.value ? buildCloudMapWorkflowGraph(bundle.value) : { nodes: [], edges: [] });

/**
 * 计算正在查看的节点。
 * 返回节点摘要或 null。
 * 作用：Inspector 跟随点击。
 */
const activeNode = computed(() => graph.value.nodes.find((node) => node.id === activeStage.value) ?? null);

/**
 * 计算当前阶段的有效产物。
 * 返回 Artifact。
 * 作用：候选和评估卡片。
 */
const activeArtifacts = computed(() => artifactsFor(activeStage.value, "ACTIVE"));

/**
 * 计算当前阶段的失效产物。
 * 返回 Artifact。
 * 作用：历史可查看，但不能当作当前输入。
 */
const historyArtifacts = computed(() => artifactsFor(activeStage.value, "SUPERSEDED"));

/**
 * 计算搜索后的有效候选。
 * 返回匹配摘要、详情或 ID 的产物。
 * 作用：候选较多时缩小列表。
 */
const visibleArtifacts = computed(() => {
  const query = candidateQuery.value.trim().toLowerCase();
  if (!query) {
    return activeArtifacts.value;
  }
  return activeArtifacts.value.filter((artifact) => {
    const summary = textOf(artifact.payload, "summary").toLowerCase();
    const details = textOf(artifact.payload, "details").toLowerCase();
    return summary.includes(query) || details.includes(query) || (artifact.candidateId ?? "").toLowerCase().includes(query);
  });
});

/**
 * @param stage - 阶段
 * @param status - 记录状态
 */
function artifactsFor(stage: string, status: string): CloudMapWorkflowArtifact[] {
  return bundle.value?.artifacts.filter((artifact) => artifact.stage === stage && artifact.recordStatus === status) ?? [];
}

/**
 * 读取 Run 列表。
 */
async function refreshRuns(): Promise<void> {
  try {
    runs.value = await listCloudMapWorkflowRuns();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "无法读取 Workflow";
  }
}

/**
 * 用当前快照创建 Run。同一个 preparationId 不会新建第二个。
 */
async function createRun(): Promise<void> {
  if (!props.handoff || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    const run = await createCloudMapWorkflowRun(props.handoff);
    if (!mounted) {
      return;
    }
    bundle.value = await loadCloudMapWorkflowRun(run.runId);
    await refreshRuns();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "创建 Workflow 失败";
  } finally {
    busy.value = false;
  }
}

/**
 * @param runId - 要打开的 Run
 */
async function restore(runId: string): Promise<void> {
  const token = ++restoreToken;
  busy.value = true;
  errorText.value = null;
  try {
    const loaded = await loadCloudMapWorkflowRun(runId);
    if (!mounted || token !== restoreToken) {
      return;
    }
    bundle.value = loaded;
  } catch (error) {
    if (mounted && token === restoreToken) {
      errorText.value = error instanceof Error ? error.message : "恢复 Workflow 失败";
    }
  } finally {
    if (token === restoreToken) {
      busy.value = false;
    }
  }
}

/**
 * @param stage - 要执行的阶段
 * @param retry - 失败重试，不是重复成功执行
 */
async function runStage(stage: CloudMapGraphStage, retry = false): Promise<void> {
  const runId = bundle.value?.run.runId;
  if (!runId || stage === "SNAPSHOT" || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  activeStage.value = stage;
  try {
    const loaded = retry
      ? await retryCloudMapWorkflowStage(runId, stage)
      : await executeCloudMapWorkflowStage(runId, stage);
    if (!mounted || bundle.value?.run.runId !== runId) {
      return;
    }
    bundle.value = loaded;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "阶段执行失败";
    if (mounted && bundle.value?.run.runId === runId) {
      bundle.value = await loadCloudMapWorkflowRun(runId);
    }
  } finally {
    busy.value = false;
  }
}

/**
 * 保存选择。只有新的选择才执行下一阶段。
 *
 * @param artifact - 当前有效候选
 */
async function choose(artifact: CloudMapWorkflowArtifact): Promise<void> {
  const runId = bundle.value?.run.runId;
  const stage = activeStage.value;
  if (!runId || !artifact.candidateId || busy.value) {
    return;
  }
  const previousSelectionId = bundle.value?.selections.find((item) => item.stage === stage && item.status === "ACTIVE")?.selectionId ?? null;
  busy.value = true;
  errorText.value = null;
  try {
    const loaded = await selectCloudMapWorkflowCandidate(runId, artifact.artifactId);
    if (!mounted || bundle.value?.run.runId !== runId) {
      return;
    }
    bundle.value = loaded;
    const nextSelectionId = loaded.selections.find((item) => item.stage === stage && item.status === "ACTIVE")?.selectionId ?? null;
    const next = nextWorkflowStage(stage);
    if (next && shouldAdvanceAfterSelection(previousSelectionId, nextSelectionId, stage)) {
      activeStage.value = next;
      const advanced = await executeCloudMapWorkflowStage(runId, next);
      if (mounted && bundle.value?.run.runId === runId) {
        bundle.value = advanced;
      }
    }
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "选择失败";
    if (mounted && bundle.value?.run.runId === runId) {
      bundle.value = await loadCloudMapWorkflowRun(runId);
    }
  } finally {
    busy.value = false;
  }
}

/**
 * @param node - 被点击的节点
 */
function openNode(node: CloudMapGraphNode): void {
  activeStage.value = node.id;
  view.value = "graph";
  if (node.id === "SNAPSHOT") {
    const anomalyId = props.focusedAnomalyId || bundle.value?.run.selectedAnomalyIds[0];
    if (anomalyId) {
      emit("focus-anomaly", anomalyId);
    }
  }
}

/**
 * @param value - 阶段字符串
 */
function isStage(value: string | undefined): value is CloudMapGraphStage {
  return value === "SNAPSHOT" || value === "INTENT_ANALYSIS" || value === "BLUE_PLAN" || value === "RED_PLAN" || value === "RISK_ASSESSMENT";
}

/**
 * @param payload - Artifact 原文
 * @param key - 字段
 */
function textOf(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === "string" ? value : "";
}

/**
 * @param payload - Artifact 原文
 */
function numberOf(payload: Record<string, unknown>, key: string): number | null {
  const value = payload[key];
  return typeof value === "number" ? value : null;
}

/**
 * @param artifactId - 要展开的产物
 */
function toggleRaw(artifactId: string): void {
  openRaw.value = openRaw.value === artifactId ? null : artifactId;
}

/**
 * @param delta - 缩放步进
 */
function zoom(delta: number): void {
  scale.value = Math.min(1.8, Math.max(0.7, scale.value + delta));
}
</script>

<template>
  <section ref="rootRef" class="bench" :class="{ 'is-fullscreen': isFullscreen }" aria-label="云图分析工作台">
    <header class="bench__bar">
      <div>
        <p class="bench__kicker">分析工作区</p>
        <h2>{{ bundle?.run.currentStage ?? "尚未创建流程" }}</h2>
        <p v-if="bundle">{{ bundle.run.runId }} · {{ bundle.run.status }} · 快照 {{ bundle.run.querySnapshotId }}</p>
      </div>
      <div class="bench__actions">
        <button type="button" @click="emit('back')">返回异常查询</button>
        <button type="button" :disabled="!props.handoff || busy" @click="createRun">创建流程</button>
        <label>
          Run
          <select :value="bundle?.run.runId ?? ''" @change="restore(($event.target as HTMLSelectElement).value)">
            <option value="" disabled>选择已有流程</option>
            <option v-for="run in runs" :key="run.runId" :value="run.runId">{{ run.currentStage }} · {{ run.runId.slice(0, 8) }}</option>
          </select>
        </label>
        <button type="button" :class="{ 'is-on': view === 'graph' }" @click="view = 'graph'">流程</button>
        <button type="button" :class="{ 'is-on': view === 'map' }" @click="view = 'map'">地图</button>
        <button type="button" @click="toggleFullscreen">{{ isFullscreen ? "退出全屏" : "全屏" }}</button>
      </div>
    </header>
    <div class="bench__body">
      <div v-show="view === 'graph'" class="bench__canvas">
        <div class="bench__zoom">
          <button type="button" @click="zoom(-0.1)">缩小</button>
          <button type="button" @click="scale = 1">适配</button>
          <button type="button" @click="zoom(0.1)">放大</button>
        </div>
        <div class="flow__scroll bench__canvas-scroll">
          <div class="bench__graph" :style="{ transform: `scale(${scale})` }">
            <article
              v-for="(node, index) in graph.nodes"
              :key="node.id"
              class="bench__node"
              :data-status="node.status"
              :class="{ 'is-on': activeStage === node.id }"
              @click="openNode(node)"
            >
              <span>{{ index + 1 }} · {{ node.status }}</span>
              <strong>{{ node.label }}</strong>
              <small>输入 {{ node.inputSummary }}</small>
              <small>输出 {{ node.outputCount }}<span v-if="node.selectionId"> · 已选 {{ node.selectionId }}</span></small>
            </article>
          </div>
        </div>
      </div>
      <div v-show="view === 'map'" class="bench__canvas">
        <slot name="map" />
      </div>
      <aside class="bench__inspector flow__scroll">
        <p v-if="errorText" class="bench__error">{{ errorText }}</p>
        <p v-if="busy">正在按服务端状态执行，请等待本次请求结束。</p>
        <template v-if="activeNode && bundle">
          <h3>{{ activeNode.label }}</h3>
          <p>{{ activeNode.status }}<span v-if="activeNode.stepId"> · {{ activeNode.stepId }}</span></p>
          <p>Run {{ bundle.run.runId }}</p>
          <p>输入：{{ activeNode.inputSummary }}</p>
          <p v-if="activeNode.error">{{ activeNode.error }}</p>
          <div class="bench__ops">
            <button v-if="activeStage !== 'SNAPSHOT'" type="button" :disabled="busy" @click="runStage(activeStage, false)">执行</button>
            <button v-if="activeNode.status === 'FAILED'" type="button" :disabled="busy" @click="runStage(activeStage, true)">重试</button>
          </div>
          <label v-if="activeArtifacts.length > 1">
            筛选候选
            <input v-model="candidateQuery" type="search" />
          </label>
          <p>有效结果 {{ activeArtifacts.length }} 条<span v-if="historyArtifacts.length">，失效历史 {{ historyArtifacts.length }} 条</span></p>
          <article v-for="artifact in visibleArtifacts" :key="artifact.artifactId" class="bench__card" :class="{ 'is-on': activeNode.selectionId === artifact.candidateId }">
            <h4>{{ textOf(artifact.payload, "summary") || artifact.candidateId || artifact.artifactId }}</h4>
            <p>{{ artifact.candidateId || artifact.artifactId }}</p>
            <p v-if="textOf(artifact.payload, 'details')">{{ textOf(artifact.payload, "details") }}</p>
            <p v-if="numberOf(artifact.payload, 'confidence') !== null">置信度 {{ numberOf(artifact.payload, "confidence") }}</p>
            <p>{{ artifact.dataQuality.mock ? "模拟数据" : "响应未标记为模拟" }} · {{ artifact.dataQuality.source }}</p>
            <button v-if="artifact.candidateId" type="button" :disabled="busy" @click="choose(artifact)">
              {{ activeNode.selectionId === artifact.candidateId ? "当前选择" : "选择并继续" }}
            </button>
            <button type="button" @click="toggleRaw(artifact.artifactId)">{{ openRaw === artifact.artifactId ? "收起原始数据" : "查看原始数据" }}</button>
            <pre v-if="openRaw === artifact.artifactId">{{ JSON.stringify(artifact.payload, null, 2) }}</pre>
          </article>
          <article v-for="artifact in historyArtifacts" :key="artifact.artifactId" class="bench__card is-history">
            <h4>已失效 · {{ textOf(artifact.payload, "summary") || artifact.artifactId }}</h4>
            <p>不能作为当前阶段输入。</p>
          </article>
        </template>
        <p v-else>确认异常快照后创建流程。图只显示当前 Run。</p>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.bench {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--color-page);
  color: var(--color-text-primary);
}
.bench.is-fullscreen {
  background: var(--color-page);
}
.bench__bar,
.bench__actions,
.bench__ops {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.bench__bar {
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.bench__kicker,
.bench p,
.bench small {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.bench h2,
.bench h3,
.bench h4 {
  margin: 0;
}
.bench h2 {
  font-size: 18px;
}
.bench__body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(280px, 0.8fr);
}
.bench__canvas,
.bench__inspector {
  min-height: 0;
  min-width: 0;
}
.bench__canvas {
  position: relative;
  overflow: hidden;
  background: var(--color-surface-muted);
}
.bench__canvas-scroll,
.bench__inspector {
  height: 100%;
  overflow: auto;
}
.bench__zoom {
  position: absolute;
  z-index: 1;
  display: flex;
  gap: 4px;
  top: 8px;
  left: 8px;
}
.bench__graph {
  display: flex;
  align-items: center;
  gap: 28px;
  min-width: max-content;
  padding: 48px 24px;
  transform-origin: left center;
}
.bench__node {
  width: 180px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  cursor: pointer;
  position: relative;
}
.bench__node:not(:last-child)::after {
  content: "";
  position: absolute;
  right: -24px;
  top: 50%;
  width: 20px;
  border-top: 1px solid var(--color-border-strong);
}
.bench__node.is-on {
  border-color: var(--color-primary);
}
.bench__node[data-status="FAILED"] {
  border-color: var(--color-danger);
}
.bench__node[data-status="CANCELLED"],
.bench__node[data-status="SUPERSEDED"] {
  opacity: 0.72;
}
.bench__inspector {
  padding: 12px;
  border-left: 1px solid var(--color-border);
  background: var(--color-surface);
}
.bench__card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}
.bench__card.is-on {
  border-color: var(--color-primary);
}
.bench__card.is-history {
  opacity: 0.75;
}
.bench button,
.bench select,
.bench input {
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  color: inherit;
  border-radius: 6px;
  padding: 6px 8px;
}
.bench button.is-on {
  border-color: var(--color-primary);
}
.bench__error {
  color: var(--color-danger);
}
.flow__scroll {
  min-height: 0;
  overflow-y: auto;
}
.bench pre {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
}
@media (max-width: 960px) {
  .bench__body {
    grid-template-columns: 1fr;
  }
  .bench__inspector {
    max-height: 45%;
  }
}
</style>
