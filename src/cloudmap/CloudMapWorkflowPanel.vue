<script setup lang="ts">
/**
 * 云图分析工作区。
 * 阶段概览固定在上方，详情在内部滚动。状态以服务端 Run 为准。
 */
import { computed, onUnmounted, ref, watch } from "vue";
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
  type CloudMapWorkflowStep,
} from "@/cloudmap/cloudMapWorkflowClient";
import type { CloudMapAnalysisHandoff } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** Task A 确认快照。没有时不能创建新 Run。 */
  handoff: CloudMapAnalysisHandoff | null;
}>();

/** 阶段导航。异常快照不是可执行阶段。 */
const stages = [
  { id: "SNAPSHOT", label: "异常快照", hint: "已确认的异常 ID" },
  { id: "INTENT_ANALYSIS", label: "意图分析", hint: "由异常快照生成候选" },
  { id: "BLUE_PLAN", label: "蓝方方案", hint: "使用已选意图" },
  { id: "RED_PLAN", label: "红方方案", hint: "使用已选蓝方方案" },
  { id: "RISK_ASSESSMENT", label: "风险评估", hint: "使用三个已选方案" },
] as const;

/** 可恢复的 Run。 */
const runs = ref<CloudMapWorkflowRun[]>([]);
/** 最近一次服务端读模型。 */
const bundle = ref<CloudMapWorkflowBundle | null>(null);
/** 当前查看的阶段。 */
const activeStage = ref<(typeof stages)[number]["id"]>("SNAPSHOT");
/** 面板错误。 */
const errorText = ref<string | null>(null);
/** 请求进行中。 */
const busy = ref(false);
/** 展开原始 JSON 的 Artifact。 */
const openRaw = ref<string | null>(null);
/** 组件仍挂载时才接收请求结果。 */
let mounted = true;
/** 最新一次恢复。更早的恢复结果不再写回界面。 */
let restoreToken = 0;

onUnmounted(() => {
  mounted = false;
});

/**
 * 监听确认快照。
 * 回调不返回清理函数。
 * 作用：新快照只刷新 Run 列表，不自动执行工具。
 */
watch(() => props.handoff?.preparationId, () => {
  void refreshRuns();
}, { immediate: true });

/**
 * 监听打开的 Run。
 * 回调不返回清理函数。
 * 作用：切换 Run 后回到当前阶段，避免详情停在上一个 Run 的滚动位置语义里。
 */
watch(() => bundle.value?.run.runId, () => {
  const stage = bundle.value?.run.currentStage;
  activeStage.value = stage === "INTENT_ANALYSIS" || stage === "BLUE_PLAN" || stage === "RED_PLAN" || stage === "RISK_ASSESSMENT"
    ? stage
    : "RISK_ASSESSMENT";
  openRaw.value = null;
});

/**
 * 计算当前阶段的 Step。
 * 返回该阶段的执行记录。
 * 作用：详情区只展示正在查看的阶段。
 */
const activeSteps = computed(() => bundle.value?.steps.filter((step) => step.stage === activeStage.value) ?? []);

/**
 * 计算当前阶段仍有效的产物。
 * 返回 Artifact 列表。
 * 作用：候选和评估结果卡片。
 */
const activeArtifacts = computed(() =>
  bundle.value?.artifacts.filter((artifact) => artifact.stage === activeStage.value && artifact.recordStatus === "ACTIVE") ?? [],
);

/**
 * 计算当前阶段已失效但仍保留的产物。
 * 返回 Artifact 列表。
 * 作用：历史结果不会被当成当前有效结论。
 */
const supersededArtifacts = computed(() =>
  bundle.value?.artifacts.filter((artifact) => artifact.stage === activeStage.value && artifact.recordStatus === "SUPERSEDED") ?? [],
);

/**
 * 重新读取 Run 列表。
 */
async function refreshRuns(): Promise<void> {
  try {
    runs.value = await listCloudMapWorkflowRuns();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "无法读取 Workflow";
  }
}

/**
 * 用当前确认快照创建 Run。
 */
async function createRun(): Promise<void> {
  if (!props.handoff || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    const run = await createCloudMapWorkflowRun(props.handoff);
    if (!mounted || (bundle.value && bundle.value.run.runId !== run.runId)) {
      await refreshRuns();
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
 * @param runId - 要恢复的 Run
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
 * @param retry - 是否重试失败阶段
 */
async function runStage(retry: boolean): Promise<void> {
  const runId = bundle.value?.run.runId;
  const stage = activeStage.value;
  if (!runId || stage === "SNAPSHOT" || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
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
 * @param artifactId - 候选 Artifact
 */
async function choose(artifactId: string): Promise<void> {
  const runId = bundle.value?.run.runId;
  if (!runId || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    const loaded = await selectCloudMapWorkflowCandidate(runId, artifactId);
    if (!mounted || bundle.value?.run.runId !== runId) {
      return;
    }
    bundle.value = loaded;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "选择失败";
  } finally {
    busy.value = false;
  }
}

/**
 * @param stage - 阶段
 */
function latestStep(stage: string): CloudMapWorkflowStep | undefined {
  return [...(bundle.value?.steps ?? [])].reverse().find((step) => step.stage === stage && step.status !== "CANCELLED");
}

/**
 * @param stage - 阶段
 */
function stageStatus(stage: string): string {
  if (stage === "SNAPSHOT") {
    return bundle.value ? "已确认" : "未开始";
  }
  const step = latestStep(stage);
  if (!step) {
    return "未开始";
  }
  if (step.status === "RUNNING") {
    return "执行中";
  }
  if (step.status === "FAILED") {
    return "执行失败";
  }
  if (step.status === "SUCCEEDED") {
    return "已成功";
  }
  if (step.status === "CANCELLED") {
    return "已取消";
  }
  return step.status;
}

/**
 * @param stage - 阶段
 */
function selectedArtifactId(stage: string): string | null {
  return bundle.value?.selections.find((selection) => selection.stage === stage && selection.status === "ACTIVE")?.selectedArtifactId ?? null;
}

/**
 * @param artifact - 产物
 */
function titleOf(artifact: CloudMapWorkflowArtifact): string {
  const summary = artifact.payload.summary;
  return typeof summary === "string" && summary ? summary : artifact.candidateId ?? artifact.artifactId;
}

/**
 * @param artifact - 产物
 */
function detailsOf(artifact: CloudMapWorkflowArtifact): string {
  const details = artifact.payload.details;
  return typeof details === "string" ? details : "";
}

/**
 * @param artifact - 风险评估产物
 */
function assessmentOf(artifact: CloudMapWorkflowArtifact): Record<string, unknown> | null {
  const assessment = artifact.payload.assessment;
  return assessment && typeof assessment === "object" && !Array.isArray(assessment)
    ? assessment as Record<string, unknown>
    : null;
}

/**
 * @param value - 检查对象
 */
function checkSummary(value: unknown): { status: string; summary: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.status !== "string" || typeof record.summary !== "string") {
    return null;
  }
  return { status: record.status, summary: record.summary };
}

/**
 * @param artifact - 产物
 */
function findingsOf(artifact: CloudMapWorkflowArtifact): Array<{ title: string; description: string; severity: string }> {
  const assessment = assessmentOf(artifact);
  const findings = assessment?.riskFindings;
  if (!Array.isArray(findings)) {
    return [];
  }
  return findings.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return [];
    }
    const record = item as Record<string, unknown>;
    if (typeof record.title !== "string" || typeof record.description !== "string") {
      return [];
    }
    return [{
      title: record.title,
      description: record.description,
      severity: typeof record.severity === "string" ? record.severity : "",
    }];
  });
}

/**
 * @param artifactId - Artifact
 */
function toggleRaw(artifactId: string): void {
  openRaw.value = openRaw.value === artifactId ? null : artifactId;
}
</script>

<template>
  <section class="flow" aria-label="云图分析流程">
    <header class="flow__head">
      <div>
        <p class="flow__kicker">分析工作区</p>
        <h2>{{ bundle ? bundle.run.currentStage : "尚未创建流程" }}</h2>
        <p v-if="bundle">{{ bundle.run.runId }} · {{ bundle.run.status }}</p>
      </div>
      <div class="flow__head-actions">
        <button type="button" class="flow__primary" :disabled="!props.handoff || busy" @click="createRun">创建流程</button>
        <button v-for="run in runs" :key="run.runId" type="button" @click="restore(run.runId)">
          恢复 {{ run.currentStage }}
        </button>
      </div>
    </header>
    <div class="flow__scroll">
      <ol class="flow__steps">
        <li v-for="(stage, index) in stages" :key="stage.id">
          <button type="button" :class="{ 'is-on': activeStage === stage.id }" @click="activeStage = stage.id">
            <span class="flow__index">{{ index + 1 }}</span>
            <span>
              <strong>{{ stage.label }}</strong>
              <small>{{ stageStatus(stage.id) }} · {{ stage.hint }}</small>
            </span>
          </button>
        </li>
      </ol>
      <p v-if="errorText" class="flow__error">{{ errorText }}</p>
      <p v-if="busy">正在请求服务端，请等待本次执行结束。</p>
      <article v-if="bundle" class="flow__detail">
        <header>
          <h3>{{ stages.find((stage) => stage.id === activeStage)?.label }}</h3>
          <p>{{ stageStatus(activeStage) }}<span v-if="activeSteps[0]"> · 第 {{ activeSteps[0].attempt }} 次</span></p>
        </header>
        <section v-if="activeStage === 'SNAPSHOT'">
          <p>异常 {{ bundle.run.selectedAnomalyIds.join("、") }}</p>
          <p>查询快照 {{ bundle.run.querySnapshotId }}</p>
        </section>
        <section v-else>
          <p v-if="activeSteps.length === 0">这个阶段还没有执行记录。</p>
          <p v-for="step in activeSteps" :key="step.stepId">
            {{ step.status }}<span v-if="step.priorStatus">，取消前是 {{ step.priorStatus }}</span>
            <span v-if="step.error">。{{ step.error }}</span>
          </p>
          <div class="flow__ops">
            <button type="button" class="flow__primary" :disabled="busy" @click="runStage(false)">执行</button>
            <button v-if="latestStep(activeStage)?.status === 'FAILED'" type="button" :disabled="busy" @click="runStage(true)">重试</button>
          </div>
          <p v-if="activeArtifacts.length === 0">当前没有有效结果。</p>
          <p v-else>有效结果 {{ activeArtifacts.length }} 条</p>
          <ul class="flow__cards">
            <li v-for="artifact in activeArtifacts" :key="artifact.artifactId" :class="{ 'is-on': selectedArtifactId(activeStage) === artifact.artifactId }">
              <h4>{{ titleOf(artifact) }}</h4>
              <p class="flow__id">{{ artifact.candidateId || artifact.artifactId }}</p>
              <p v-if="detailsOf(artifact)">{{ detailsOf(artifact) }}</p>
              <p class="flow__meta">{{ artifact.dataQuality.mock ? "模拟数据" : "响应未标记为模拟" }} · {{ artifact.dataQuality.source }}</p>
              <template v-if="artifact.artifactType === 'RISK_ASSESSMENT'">
                <p v-if="checkSummary(assessmentOf(artifact)?.spatiotemporalCheck)">
                  时空检查 {{ checkSummary(assessmentOf(artifact)?.spatiotemporalCheck)?.status }}：{{ checkSummary(assessmentOf(artifact)?.spatiotemporalCheck)?.summary }}
                </p>
                <p v-if="checkSummary(assessmentOf(artifact)?.criteriaValidation)">
                  准则检查 {{ checkSummary(assessmentOf(artifact)?.criteriaValidation)?.status }}：{{ checkSummary(assessmentOf(artifact)?.criteriaValidation)?.summary }}
                </p>
                <ul v-if="findingsOf(artifact).length">
                  <li v-for="finding in findingsOf(artifact)" :key="finding.title">
                    <strong>{{ finding.title }}</strong>
                    <span v-if="finding.severity"> · {{ finding.severity }}</span>
                    <p>{{ finding.description }}</p>
                  </li>
                </ul>
              </template>
              <button v-if="artifact.candidateId" type="button" :disabled="busy" @click="choose(artifact.artifactId)">
                {{ selectedArtifactId(activeStage) === artifact.artifactId ? "当前选择" : "选择" }}
              </button>
              <button type="button" @click="toggleRaw(artifact.artifactId)">{{ openRaw === artifact.artifactId ? "收起原始数据" : "查看原始数据" }}</button>
              <pre v-if="openRaw === artifact.artifactId">{{ JSON.stringify(artifact.payload, null, 2) }}</pre>
            </li>
          </ul>
          <p v-if="supersededArtifacts.length">已保留 {{ supersededArtifacts.length }} 条失效历史，不作为当前结果。</p>
        </section>
      </article>
    </div>
  </section>
</template>

<style scoped>
.flow {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--color-surface);
  color: var(--color-text-primary);
}
.flow__head,
.flow__detail header,
.flow__ops,
.flow__head-actions {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
}
.flow__head {
  flex-shrink: 0;
  padding: 12px 14px;
  border-bottom: 1px solid var(--color-border);
}
.flow__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 20px;
}
.flow__kicker,
.flow__id,
.flow__meta,
.flow small,
.flow p {
  color: var(--color-text-secondary);
}
.flow h2,
.flow h3,
.flow h4,
.flow p {
  margin: 0;
}
.flow h2 {
  font-size: 18px;
}
.flow__steps {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
}
.flow__steps button,
.flow button {
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  color: inherit;
  border-radius: 6px;
  padding: 8px;
  text-align: left;
  cursor: pointer;
}
.flow__steps button {
  display: flex;
  gap: 8px;
  width: 100%;
}
.flow__steps button.is-on,
.flow__cards .is-on {
  border-color: var(--color-primary);
}
.flow__index {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--color-surface-active);
  font-size: 12px;
}
.flow__steps small {
  display: block;
}
.flow__primary {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
}
.flow__error {
  color: var(--color-danger);
}
.flow__detail {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.flow__cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}
.flow__cards li {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 6px;
}
.flow pre {
  margin: 0;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 12px;
}
@media (max-width: 960px) {
  .flow__steps {
    grid-template-columns: 1fr;
  }
}
</style>
