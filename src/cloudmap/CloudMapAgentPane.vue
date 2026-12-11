<script setup lang="ts">
/**
 * 云图左侧问答。
 * 只发送问题和引用，不生成页面 Schema。
 */
import { computed } from "vue";
import { adaptCloudMapAnswer } from "@/cloudmap/cloudMapTurnAdapter";
import {
  cloudMapCitation,
  cloudMapDraft,
  cloudMapSending,
  cloudMapActiveTurnId,
  cloudMapTurns,
  restoreCloudMapTurn,
  submitCloudMapDraft,
} from "@/cloudmap/cloudMapAgentSession";
import type { CloudMapSelectedContext } from "@/agent/types";

const props = defineProps<{
  /** 当前 Harness 会话。云图模式新建的会话才应发送。 */
  conversationId: string | null;
}>();

/**
 * 计算带展示块的轮次。
 * 返回原文适配结果。
 * 作用：左侧可以选择完整候选或事件，不把截断片段放进引用。
 */
const renderedTurns = computed(() => cloudMapTurns.value.map((turn) => ({
  turn,
  adapted: adaptCloudMapAnswer(turn.assistantMessage),
})));

/**
 * @param turnId - 来源轮次
 * @param blockId - 界面块 id
 * @param content - 原文
 * @param contentType - 形态
 */
function cite(turnId: string, blockId: string, content: string, contentType: CloudMapSelectedContext["contentType"]): void {
  cloudMapCitation.value = { sourceTurnId: turnId, sourceBlockId: blockId, content, contentType };
}

/**
 * @param turnId - 来源轮次
 * @param blockId - 事件或候选的界面 id
 */
function cited(turnId: string, blockId: string): boolean {
  return cloudMapCitation.value?.sourceTurnId === turnId && cloudMapCitation.value.sourceBlockId === blockId;
}

async function send(): Promise<void> {
  if (!props.conversationId) {
    return;
  }
  await submitCloudMapDraft(props.conversationId);
}
</script>

<template>
  <section class="cm-chat" aria-label="云图问答">
    <p v-if="!props.conversationId" class="cm-chat__hint">先新建云图会话，再向调度 Agent 提问。</p>
    <ol v-else class="cm-chat__log">
      <li v-for="row in renderedTurns" :key="row.turn.turnId" :class="{ 'is-on': cloudMapActiveTurnId === row.turn.turnId }">
        <button type="button" class="cm-chat__ask" @click="restoreCloudMapTurn(row.turn.turnId)">
          {{ row.turn.userMessage }}
        </button>
        <p v-if="row.turn.selectedContext" class="cm-chat__cite">引用：{{ row.turn.selectedContext.content.slice(0, 80) }}</p>
        <p class="cm-chat__meta">{{ row.turn.createdAt }} · {{ row.turn.status }}</p>
        <p v-if="row.turn.error" class="cm-chat__error">{{ row.turn.error }}</p>
        <template v-for="block in row.adapted.blocks" :key="block.id">
          <template v-if="block.type === 'event-list'">
            <button
              v-for="event in block.events"
              :key="event.localId"
              type="button"
              class="cm-chat__pick"
              :class="{ 'is-on': cited(row.turn.turnId, event.localId) }"
              @click="cite(row.turn.turnId, event.localId, event.raw, 'markdown')"
            >
              {{ event.title }}
            </button>
          </template>
          <template v-else-if="block.type === 'candidate-list'">
            <button
              v-for="item in block.items"
              :key="item.localId"
              type="button"
              class="cm-chat__pick"
              :class="{ 'is-on': cited(row.turn.turnId, item.localId) }"
              @click="cite(row.turn.turnId, item.localId, item.raw, 'text')"
            >
              {{ item.summary || item.localId }}
            </button>
          </template>
          <button
            v-else-if="block.type === 'markdown'"
            type="button"
            @click="cite(row.turn.turnId, block.id, block.content, 'markdown')"
          >
            选择本段分析
          </button>
        </template>
      </li>
    </ol>
    <div v-if="cloudMapCitation" class="cm-chat__preview">
      <div class="cm-chat__preview-head">
        <strong>下一轮引用</strong>
        <button type="button" @click="cloudMapCitation = null">取消引用</button>
      </div>
      <pre>{{ cloudMapCitation.content }}</pre>
    </div>
    <textarea v-model="cloudMapDraft" rows="4" placeholder="例如：有哪些事件" :disabled="cloudMapSending" />
    <button type="button" :disabled="!props.conversationId || cloudMapSending || !cloudMapDraft.trim()" @click="send">
      {{ cloudMapSending ? "发送中" : "发送" }}
    </button>
  </section>
</template>

<style scoped>
.cm-chat {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}
.cm-chat__log {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 42vh;
  overflow: auto;
}
.cm-chat__log li {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cm-chat__log li.is-on {
  padding: 8px;
  border-radius: 8px;
  background: var(--color-surface-muted);
}
.cm-chat__ask {
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  font-weight: 650;
  cursor: pointer;
}
.cm-chat__cite,
.cm-chat__meta,
.cm-chat__hint {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cm-chat__error {
  margin: 0;
  color: var(--color-danger);
  font-size: 12px;
}
.cm-chat__pick {
  width: 100%;
  text-align: left;
  margin: 0;
}
.cm-chat__pick.is-on {
  border-color: #0891b2;
  background: #ecfeff;
  color: #0e7490;
  font-weight: 650;
}
.cm-chat__preview {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid #0891b2;
  border-radius: 8px;
  background: #ecfeff;
}
.cm-chat__preview-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.cm-chat__preview pre {
  margin: 0;
  max-height: 120px;
  overflow: auto;
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.5;
}
.cm-chat textarea,
.cm-chat button {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 8px;
}
.cm-chat textarea {
  width: 100%;
  box-sizing: border-box;
}
</style>
