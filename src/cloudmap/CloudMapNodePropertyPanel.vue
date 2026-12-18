<script setup lang="ts">
/**
 * 关系图节点属性面板。
 * 点击节点后展示基础属性，并直接渲染 SDK 产出的原始 Markdown 正文。
 */
import { computed } from "vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import type { DemoObservation } from "@/cloudmap/cloudMapDemo";
import { bindingOf, type DeepAnalysisGraphArtifact } from "@/cloudmap/cloudMapDeepAnalysis";

const props = defineProps<{
  node: DeepAnalysisGraphArtifact | DemoObservation | null;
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

const rawOutputs = computed(() => Object.entries(sdkNode.value?.outputs ?? {}));
</script>

<template>
  <section class="node-prop" aria-label="节点属性">
    <template v-if="node">
      <header class="node-prop__head">
        <h3>节点属性</h3>
        <span class="node-prop__badge" :data-status="sdkNode?.status ?? 'input'">{{ sdkNode ? statusLabel(sdkNode.status)
          : '输入' }}</span>
      </header>
      <h4 class="node-prop__title">{{ node.name }}</h4>

      <dl class="node-prop__kv">
        <template v-for="[key, value] in attributes" :key="key">
          <dt>{{ key }}</dt><dd>{{ value }}</dd>
        </template>
      </dl>

      <section v-if="observation" class="node-prop__block">
        <h5>原始 Markdown</h5>
        <CloudMapSdkMarkdown :source="observation.summary || '（该异常暂无摘要）'" />
      </section>

      <template v-if="sdkNode">
        <section v-if="rawOutputs.length" class="node-prop__block">
          <h5>原始 Markdown（{{ rawOutputs.length }} 项）</h5>
          <div v-for="[key, text] in rawOutputs" :key="key" class="node-prop__output">
            <strong>{{ key }}</strong>
            <CloudMapSdkMarkdown :source="text" />
          </div>
        </section>
        <details v-if="callNodes.length" class="node-prop__block">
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
</style>
