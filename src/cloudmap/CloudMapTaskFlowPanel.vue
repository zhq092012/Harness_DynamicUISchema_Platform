<script setup lang="ts">
/**
 * 7310 右侧「任务流程」页：集中展示 1-5 五个阶段任意任务点击后的任务内容与产出。
 * 复用节点属性面板的结果/问答展示，避免与节点属性页重复维护。
 */
import { computed } from "vue";
import CloudMapNodePropertyPanel from "@/cloudmap/CloudMapNodePropertyPanel.vue";
import type { DemoObservation } from "@/cloudmap/cloudMapDemo";
import type { DeepAnalysisGraphArtifact } from "@/cloudmap/cloudMapDeepAnalysis";

const props = defineProps<{
  node: DeepAnalysisGraphArtifact | DemoObservation | null;
  stages: Array<{ id: string; name: string }>;
  runId?: string;
  permissions?: string[];
}>();
const emit = defineEmits<{ "select-stage": [stepId: string] }>();

const sdkNode = computed(() => props.node && "stepId" in props.node
  ? props.node as DeepAnalysisGraphArtifact : null);
const activeStageId = computed(() => sdkNode.value?.stepId ?? "");
</script>

<template>
  <section class="task-flow" aria-label="任务流程">
    <nav class="task-flow__stages" aria-label="阶段切换">
      <button v-for="(stage, index) in stages" :key="stage.id" type="button"
        :aria-pressed="activeStageId === stage.id"
        @click="emit('select-stage', stage.id)">
        <small>{{ index + 1 }}</small>{{ stage.name }}
      </button>
    </nav>
    <CloudMapNodePropertyPanel :node="node" :run-id="runId" :permissions="permissions"
      heading="任务流程" class="task-flow__detail" />
  </section>
</template>

<style scoped>
.task-flow { display: grid; align-content: start; gap: 10px; min-width: 0; }
.task-flow__stages { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
.task-flow__stages button {
  display: flex; align-items: center; gap: 5px; min-width: 0;
  font-size: 11px; padding: 5px 6px; text-align: left;
  border: 1px solid var(--color-border-subtle); border-radius: 4px;
  background: var(--color-surface); color: var(--color-text-secondary);
  cursor: pointer; overflow: hidden;
}
.task-flow__stages button small {
  flex: none; width: 15px; height: 15px; line-height: 15px; text-align: center;
  border-radius: 50%; background: var(--color-surface-hover); font-size: 10px;
}
.task-flow__stages button[aria-pressed="true"] {
  border-color: var(--el-color-primary); color: var(--el-color-primary);
}
.task-flow__detail { min-width: 0; }
</style>
