<script setup lang="ts">
/**
 * 关系图节点属性面板。
 * 点击节点后展示基础属性与结构化产物；7310 本地示例不渲染原始 Markdown 输出块。
 */
import { computed, onUnmounted, ref, watch } from "vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import CloudMapPresentationBlocks from "@/cloudmap/CloudMapPresentationBlocks.vue";
import CloudMapNodeQuestions from "@/cloudmap/CloudMapNodeQuestions.vue";
import MapTrackReplay from "@/components/MapTrackReplay.vue";
import { businessJson } from "@/cloudmap/businessApi";
import type { DemoObservation } from "@/cloudmap/cloudMapDemo";
import { bindingOf, type DeepAnalysisGraphArtifact } from "@/cloudmap/cloudMapDeepAnalysis";

const props = defineProps<{
  node: DeepAnalysisGraphArtifact | DemoObservation | null;
  runId?: string;
  permissions?: string[];
  mapReplay?: unknown;
  /** 面板标题；7310「任务流程」页复用本组件时传入自定义标题。 */
  heading?: string;
  /** 仅展示节点基础属性，不展示任务产出内容（7310 节点属性页使用）。 */
  hideContent?: boolean;
}>();

const sdkNode = computed(() => props.node && "stepId" in props.node
  ? props.node as DeepAnalysisGraphArtifact : null);
const observation = computed(() => props.node && !("stepId" in props.node)
  ? props.node as DemoObservation : null);

function statusLabel(value: string): string {
  if (value === "done") return "已完成";
  if (value === "running" || value === "busy") return "执行中";
  if (value === "partial") return "部分完成";
  if (value === "error") return "失败";
  return "待执行";
}

function clip(text: string, length: number): string {
  const value = String(text ?? "");
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

/** 节点基础属性：SDK 产物与预设异常都能展示。 */
const attributes = computed<Array<[string, string]>>(() => {
  const node = props.node;
  if (!node) return [];
  if (sdkNode.value) {
    const sdk = sdkNode.value;
    return [
      ["节点 ID", sdk.ref],
      ["所属步骤", `${sdk.stepId.toUpperCase()} · ${bindingOf(sdk.stepId).localLabel}`],
      ["输出 key", sdk.outputKey],
      ["产出名称", sdk.name],
      ["状态", statusLabel(sdk.status)],
      ["数据来源", sdk.source],
      ["上游节点", sdk.sourceRefs.join("、") || "—"],
    ];
  }
  const item = observation.value!;
  return [
    ["节点 ID", item.id],
    ["类型", item.type],
    ["区域", item.regionId],
    ["来源", item.source || "—"],
    ["时间", item.window || "—"],
    ["装备", item.equipment.join("、") || "—"],
  ];
});

const callNodes = computed(() => (sdkNode.value?.children ?? [])
  .filter((child) => child.type === "sdk-call"));

const localFlowDemoEnabled = import.meta.env.VITE_CLOUDMAP_LOCAL_DEMO === "1";
const rawOutputs = computed(() => Object.entries(sdkNode.value?.outputs ?? {}));
const tab = ref<"result" | "questions">("result");
const entityDetails = ref<{ label: string; description: string } | null>(null);
const entityError = ref("");
const canAsk = computed(() => Boolean(props.runId && sdkNode.value && props.permissions?.includes("ask")));
let detailRequest = new AbortController();
onUnmounted(() => detailRequest.abort());
watch([() => props.runId, () => props.node?.id], () => {
  detailRequest.abort();
  tab.value = "result";
  entityDetails.value = null;
  entityError.value = "";
});

async function showEntity(blockId: string, entityRef: string) {
  if (!props.runId || !sdkNode.value || !props.permissions?.includes("ontology")) return;
  detailRequest.abort();
  const controller = new AbortController();
  detailRequest = controller;
  entityError.value = "";
  entityDetails.value = null;
  try {
    const { stepId, outputKey } = sdkNode.value;
    const detail = await businessJson<{ label: string; description: string }>(
      `/api/business/runs/${encodeURIComponent(props.runId)}/entity`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ stepId, outputKey, blockId, entityRef }),
      },
    );
    if (!controller.signal.aborted) entityDetails.value = detail;
  } catch (cause) {
    if (!controller.signal.aborted) entityError.value = cause instanceof Error ? cause.message : "无法读取实体详情";
  }
}
</script>

<template>
  <section class="node-prop" aria-label="节点属性">
    <template v-if="node">
      <header class="node-prop__head">
        <h3>{{ heading ?? '节点属性' }}</h3>
        <span class="node-prop__badge" :data-status="sdkNode?.status ?? 'input'">{{ sdkNode ? statusLabel(sdkNode.status)
          : '输入' }}</span>
      </header>
      <h4 class="node-prop__title">{{ node.name }}</h4>

      <dl class="node-prop__kv">
        <template v-for="[key, value] in attributes" :key="key">
          <dt>{{ key }}</dt><dd>{{ value }}</dd>
        </template>
      </dl>

      <section v-if="observation && !localFlowDemoEnabled" class="node-prop__block">
        <h5>原始 Markdown</h5>
        <CloudMapSdkMarkdown :source="observation.summary || '（该异常暂无摘要）'" />
      </section>
      <MapTrackReplay v-if="observation && mapReplay !== undefined" :key="observation.id" :input="mapReplay" />

      <nav v-if="canAsk && !hideContent" class="node-prop__tabs" aria-label="节点内容">
        <button type="button" :aria-pressed="tab === 'result'" @click="tab = 'result'">结果</button>
        <button type="button" :aria-pressed="tab === 'questions'" @click="tab = 'questions'">问答</button>
      </nav>
      <CloudMapNodeQuestions v-if="tab === 'questions' && sdkNode && runId && canAsk && !hideContent"
        :key="JSON.stringify([runId, sdkNode.ref])" :run-id="runId"
        :step-id="sdkNode.stepId" :output-key="sdkNode.outputKey" />
      <template v-else-if="sdkNode && !hideContent">
        <CloudMapPresentationBlocks v-if="sdkNode.presentation"
          :key="JSON.stringify([sdkNode.ref, sdkNode.presentation.revision])"
          :presentation="sdkNode.presentation" @entity="showEntity" />
        <section v-if="entityDetails" class="node-prop__block" aria-live="polite">
          <h5>{{ entityDetails.label }}</h5>
          <p>{{ entityDetails.description }}</p>
        </section>
        <p v-if="entityError" role="alert">{{ entityError }}</p>
        <section v-if="rawOutputs.length && !localFlowDemoEnabled" class="node-prop__block">
          <h5>原始 Markdown（{{ rawOutputs.length }} 项）</h5>
          <div v-for="[key, text] in rawOutputs" :key="key" class="node-prop__output">
            <strong>{{ key }}</strong>
            <CloudMapSdkMarkdown :source="text" />
          </div>
        </section>
        <details v-if="callNodes.length && !permissions" class="node-prop__block">
          <summary>Agent 调用（{{ callNodes.length }} 次）</summary>
          <div v-for="child in callNodes" :key="child.id" class="node-prop__output">
            <strong>{{ child.name }}</strong>
            <dl class="node-prop__kv">
              <template v-for="[key, value] in child.fields" :key="key">
                <dt>{{ key }}</dt><dd>{{ clip(value, 160) }}</dd>
              </template>
            </dl>
          </div>
        </details>
      </template>
    </template>
    <p v-else class="node-prop__empty">点击关系图中的节点，查看其属性与产出摘要。</p>
  </section>
</template>

<style scoped>
.node-prop { display: grid; align-content: start; gap: 8px; min-width: 0; font-size: 12px; }
.node-prop :is(h3, h4, h5, p, dl) { margin: 0; }
.node-prop__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.node-prop__badge { font-size: 11px; color: var(--color-text-secondary); }
.node-prop__badge[data-status="done"] { color: #2e7d32; }
.node-prop__badge[data-status="error"], .node-prop__badge[data-status="partial"] { color: #c62828; }
.node-prop__title { font-size: 13px; overflow-wrap: anywhere; }
.node-prop__kv { display: grid; grid-template-columns: 72px 1fr; gap: 3px 8px; }
.node-prop__kv dt { color: var(--color-text-secondary); }
.node-prop__kv dd { margin: 0; overflow-wrap: anywhere; }
.node-prop__block { border-top: 1px solid var(--color-border); padding-top: 7px; }
.node-prop__block > summary { cursor: pointer; color: var(--color-text-secondary); }
.node-prop__output { display: grid; gap: 4px; margin-top: 6px; overflow-wrap: anywhere; }
.node-prop__empty { color: var(--color-text-secondary); }
.node-prop__tabs { display: flex; gap: 8px; }
.node-prop__tabs button[aria-pressed="true"] { color: var(--color-primary); }
</style>
