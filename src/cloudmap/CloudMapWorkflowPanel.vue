<script setup lang="ts">
/**
 * 云图 Workflow 面板。
 * 只展示服务端 Run，并提交执行、重试和选择。
 */
import { onMounted, ref, watch } from "vue";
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
  /** Task A 确认快照。没有时不能创建新 Run。 */
  handoff: CloudMapAnalysisHandoff | null;
}>();

/** 可恢复的 Run 列表。 */
const runs = ref<CloudMapWorkflowRun[]>([]);
/** 当前打开的 Run。权威数据来自最近一次 API 响应。 */
const bundle = ref<CloudMapWorkflowBundle | null>(null);
/** 面板错误。 */
const errorText = ref<string | null>(null);
/** 是否正在请求。 */
const busy = ref(false);

const stages = [
  { id: "INTENT_ANALYSIS", label: "意图候选" },
  { id: "BLUE_PLAN", label: "蓝方候选" },
  { id: "RED_PLAN", label: "红方候选" },
] as const;

onMounted(() => {
  void refreshRuns();
});

/**
 * 监听确认快照是否变化。
 * 回调不返回清理函数。
 * 作用：新的确认快照不自动执行工具，只刷新可恢复列表。
 */
watch(() => props.handoff?.preparationId, () => {
  void refreshRuns();
});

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
 * 用当前确认快照创建 Run。重复点击返回同一个 Run。
 */
async function createRun(): Promise<void> {
  if (!props.handoff || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    const run = await createCloudMapWorkflowRun(props.handoff);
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
  busy.value = true;
  errorText.value = null;
  try {
    bundle.value = await loadCloudMapWorkflowRun(runId);
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "恢复 Workflow 失败";
  } finally {
    busy.value = false;
  }
}

/**
 * @param stage - 要执行或重试的阶段
 * @param retry - 失败重试
 */
async function runStage(stage: string, retry: boolean): Promise<void> {
  const runId = bundle.value?.run.runId;
  if (!runId || busy.value) {
    return;
  }
  busy.value = true;
  errorText.value = null;
  try {
    bundle.value = retry
      ? await retryCloudMapWorkflowStage(runId, stage)
      : await executeCloudMapWorkflowStage(runId, stage);
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "阶段执行失败";
    bundle.value = await loadCloudMapWorkflowRun(runId);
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
    bundle.value = await selectCloudMapWorkflowCandidate(runId, artifactId);
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : "选择失败";
  } finally {
    busy.value = false;
  }
}

/**
 * @param stage - 阶段
 */
function stageSteps(stage: string) {
  return bundle.value?.steps.filter((step) => step.stage === stage) ?? [];
}

/**
 * @param stage - 阶段
 */
function stageArtifacts(stage: string): CloudMapWorkflowArtifact[] {
  return bundle.value?.artifacts.filter((artifact) => artifact.stage === stage && artifact.recordStatus === "ACTIVE") ?? [];
}

/**
 * @param stage - 阶段
 */
function selectedId(stage: string): string | null {
  return bundle.value?.selections.find((selection) => selection.stage === stage && selection.status === "ACTIVE")?.selectedArtifactId ?? null;
}
</script>

<template>
  <section class="cloudmap-flow" aria-label="云图分析流程">
    <header>
      <h2>分析流程</h2>
      <p v-if="bundle">{{ bundle.run.runId }} · {{ bundle.run.currentStage }} · {{ bundle.run.status }}</p>
      <p v-else>确认异常后创建 Workflow。意图、蓝方、红方在这里推进，不包含风险评估。</p>
    </header>
    <div class="cloudmap-flow__actions">
      <button type="button" :disabled="!props.handoff || busy" @click="createRun">创建分析流程</button>
      <button v-for="run in runs" :key="run.runId" type="button" @click="restore(run.runId)">
        恢复 {{ run.currentStage }}
      </button>
    </div>
    <p v-if="errorText" class="cloudmap-flow__error">{{ errorText }}</p>
    <p v-if="busy">阶段请求进行中。</p>
    <div v-if="bundle" class="cloudmap-flow__stages">
      <article v-for="stage in stages" :key="stage.id">
        <h3>{{ stage.label }}</h3>
        <p v-for="step in stageSteps(stage.id)" :key="step.stepId">
          第 {{ step.attempt }} 次 · {{ step.status }}<span v-if="step.priorStatus">（之前 {{ step.priorStatus }}）</span>
          <span v-if="step.error"> · {{ step.error }}</span>
        </p>
        <button type="button" :disabled="busy" @click="runStage(stage.id, false)">执行</button>
        <button type="button" :disabled="busy" @click="runStage(stage.id, true)">重试</button>
        <p v-if="stageArtifacts(stage.id).length === 0">当前没有有效候选。</p>
        <ul>
          <li v-for="artifact in stageArtifacts(stage.id)" :key="artifact.artifactId">
            <button
              type="button"
              :class="{ 'is-on': selectedId(stage.id) === artifact.artifactId }"
              :disabled="busy"
              @click="choose(artifact.artifactId)"
            >
              {{ artifact.payload.summary || artifact.candidateId }}
            </button>
            <small>{{ artifact.candidateId }} · {{ artifact.dataQuality.mock ? "模拟数据" : "非模拟标记" }}</small>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>

<style scoped>
.cloudmap-flow {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
}
.cloudmap-flow h2,
.cloudmap-flow h3,
.cloudmap-flow p {
  margin: 0;
}
.cloudmap-flow h2 {
  font-size: 16px;
}
.cloudmap-flow__actions,
.cloudmap-flow__stages {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.cloudmap-flow article {
  flex: 1;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cloudmap-flow button {
  border: 1px solid var(--color-border-strong);
  background: transparent;
  color: var(--color-text-primary);
  border-radius: 4px;
  padding: 6px 10px;
  cursor: pointer;
}
.cloudmap-flow button.is-on {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
}
.cloudmap-flow__error {
  color: var(--color-danger);
}
.cloudmap-flow small,
.cloudmap-flow p {
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-flow ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
</style>
