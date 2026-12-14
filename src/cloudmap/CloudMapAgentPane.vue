<script setup lang="ts">
/**
 * 云图左侧发送区。
 * 历史问答在右侧 Schema / 问答记录；此处只展示将要附带的引用与输入框。
 */
import { computed } from "vue";
import {
  cloudMapCitation,
  cloudMapDraft,
  cloudMapFocusedResultNodeId,
  cloudMapSending,
  cloudMapSendBlockedReason,
  cloudMapInvalidateNotice,
  cloudMapTurns,
  submitCloudMapDraft,
} from "@/cloudmap/cloudMapAgentSession";
import { buildCloudMapAnalysisGraph } from "@/cloudmap/cloudMapAnalysisGraph";
import { flushCloudMapUiState } from "@/cloudmap/cloudMapUiPersistence";

const props = defineProps<{
  /** 当前 Harness 会话。云图模式新建的会话才应发送。 */
  conversationId: string | null;
}>();

/**
 * 计算最近一次发送失败说明。
 * 返回错误文案或 null。
 * 作用：去掉历史列表后仍能在左侧看到发送失败原因。
 */
const lastSendError = computed((): string | null => {
  const last = cloudMapTurns.value[cloudMapTurns.value.length - 1];
  if (!last || last.status !== "error") {
    return null;
  }
  return last.error;
});

/** 当前聚焦节点是否已剪枝；聚焦剪枝节点时锁定问答输入。 */
const focusedNodePruned = computed(() => buildCloudMapAnalysisGraph(cloudMapTurns.value)
  .nodes.find((node) => node.id === cloudMapFocusedResultNodeId.value)?.pruned === true);

function clearPrunedSelection(): void {
  cloudMapFocusedResultNodeId.value = null;
  flushCloudMapUiState({ focusedResultNodeId: null });
}

async function send(): Promise<void> {
  if (!props.conversationId) {
    return;
  }
  await submitCloudMapDraft(props.conversationId, focusedNodePruned.value);
}
</script>

<template>
  <section class="cm-chat" aria-label="云图发送">
    <p v-if="!props.conversationId" class="cm-chat__hint">先新建云图会话，再向调度 Agent 提问。</p>
    <template v-else>
      <p v-if="focusedNodePruned" class="cm-chat__pruned-notice" role="status">
        当前节点已剪枝，不能针对该节点提问。请选择其他节点后继续。
        <button type="button" @click="clearPrunedSelection">取消节点选择</button>
      </p>
      <div class="cm-chat__preview" :class="{ 'is-empty': !cloudMapCitation }">
        <div class="cm-chat__preview-head">
          <strong>下一轮引用</strong>
          <button v-if="cloudMapCitation" type="button" @click="cloudMapCitation = null">取消引用</button>
        </div>
        <p v-if="!cloudMapCitation" class="cm-chat__empty">
          未选择引用。在中间结果图点选事件 / 威胁判断 / 候选，或点右侧历史版本还原该轮引用。
        </p>
        <pre v-else>{{ cloudMapCitation.content }}</pre>
      </div>
      <p v-if="cloudMapInvalidateNotice" class="cm-chat__notice">{{ cloudMapInvalidateNotice }}</p>
      <p v-if="cloudMapSendBlockedReason" class="cm-chat__error">{{ cloudMapSendBlockedReason }}</p>
      <p v-else-if="lastSendError" class="cm-chat__error">{{ lastSendError }}</p>
      <textarea v-model="cloudMapDraft" rows="4" placeholder="例如：有哪些事件" :disabled="cloudMapSending || focusedNodePruned" />
      <button type="button" :disabled="cloudMapSending || focusedNodePruned || !cloudMapDraft.trim()" @click="send">
        {{ cloudMapSending ? "发送中" : "发送" }}
      </button>
    </template>
  </section>
</template>

<style scoped>
.cm-chat {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  flex: 1;
}
.cm-chat__hint,
.cm-chat__empty {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.cm-chat__error {
  margin: 0;
  color: var(--color-danger);
  font-size: 12px;
}
.cm-chat__notice {
  margin: 0;
  color: var(--color-warning);
  font-size: 12px;
  line-height: 1.5;
}
.cm-chat__pruned-notice {
  margin: 0;
  padding: 8px 10px;
  border: 1px solid var(--color-warning);
  border-radius: 6px;
  background: var(--color-warning-surface);
  color: var(--color-warning);
  font-size: 12px;
  line-height: 1.5;
}
.cm-chat__pruned-notice button {
  display: block;
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}
.cm-chat__preview {
  flex: 1;
  min-height: 120px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--color-info);
  border-radius: 8px;
  background: var(--color-info-surface);
  color: var(--color-text-primary);
}
.cm-chat__preview.is-empty {
  border-color: var(--color-border);
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
}
.cm-chat__preview-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.cm-chat__preview-head strong {
  font-size: 12px;
  font-weight: 700;
  color: var(--color-text-primary);
}
.cm-chat__preview-head button {
  flex-shrink: 0;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 11px;
  line-height: 1.3;
  background: var(--color-surface);
  color: var(--color-text-secondary);
  cursor: pointer;
}
.cm-chat__preview-head button:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}
.cm-chat__preview pre {
  margin: 0;
  flex: 1;
  min-height: 0;
  overflow: auto;
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-text-primary);
  font-family: inherit;
}
.cm-chat textarea,
.cm-chat > button {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 8px;
  flex-shrink: 0;
}
.cm-chat textarea {
  width: 100%;
  box-sizing: border-box;
  background: var(--color-surface);
  color: var(--color-text-primary);
}
.cm-chat textarea::placeholder {
  color: var(--color-text-muted);
}
.cm-chat > button {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  font-weight: 600;
  cursor: pointer;
}
.cm-chat > button:hover:not(:disabled) {
  background: var(--color-primary-hover);
}
.cm-chat > button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
