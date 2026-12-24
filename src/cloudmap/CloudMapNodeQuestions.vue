<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { businessJson } from "@/cloudmap/businessApi";
import CloudMapPresentationBlocks from "@/cloudmap/CloudMapPresentationBlocks.vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import type { CloudMapPresentation } from "../../shared/cloudMapPresentation";

const props = defineProps<{ runId: string; stepId: string; outputKey: string }>();
type Turn = { id: string; question: string; answer: string; revision: number | null; presentation?: CloudMapPresentation };
const turns = ref<Turn[]>([]);
const question = ref("");
const error = ref("");
const busy = ref(false);
const available = ref(false);
const endpoint = `/api/business/runs/${encodeURIComponent(props.runId)}/questions`;
const context = { stepId: props.stepId, outputKey: props.outputKey };
const controller = new AbortController();
onUnmounted(() => controller.abort());

async function load() {
  busy.value = true;
  error.value = "";
  try {
    const history = await businessJson<{ turns: Turn[]; available: boolean }>(
      `${endpoint}?${new URLSearchParams(context)}`, { signal: controller.signal },
    );
    turns.value = history.turns;
    available.value = history.available;
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : "无法加载节点问答";
  } finally {
    busy.value = false;
  }
}
onMounted(load);

async function send() {
  if (busy.value || !available.value || !question.value.trim()) return;
  const text = question.value.trim();
  busy.value = true;
  error.value = "";
  try {
    const { turn } = await businessJson<{ turn: Turn }>(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ ...context, question: text }),
    });
    turns.value = [...turns.value, turn];
    question.value = "";
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : "节点问答失败";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="node-questions">
    <div v-for="turn in turns" :key="turn.id" class="node-questions__turn">
      <p class="node-questions__question">{{ turn.question }}</p>
      <div class="node-questions__answer">
        <CloudMapSdkMarkdown :source="turn.answer" />
        <CloudMapPresentationBlocks v-if="turn.presentation" :presentation="turn.presentation" />
        <small v-if="turn.revision !== null">引用产物版本 {{ turn.revision }}</small>
      </div>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="error && !available" type="button" @click="load">重新加载</button>
    <p v-else-if="!available && !busy && !error">此业务系统尚未接入问答服务。</p>
    <p v-if="busy" role="status">正在处理节点问答…</p>
    <form v-if="available" class="node-questions__form" @submit.prevent="send">
      <textarea v-model="question" aria-label="根据当前产物提问" placeholder="根据当前产物提问"
        :disabled="busy" maxlength="4000" rows="3" />
      <button type="submit" :disabled="busy || !question.trim()">发送</button>
    </form>
  </section>
</template>

<style scoped>
.node-questions, .node-questions__turn, .node-questions__form { display: grid; gap: 8px; }
.node-questions p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.node-questions__question, .node-questions__answer {
  padding: 8px; border-radius: 6px; background: var(--color-surface-muted);
}
.node-questions__question { justify-self: end; max-width: 85%; }
.node-questions__answer { min-width: 0; }
.node-questions textarea { resize: vertical; font: inherit; color: inherit; background: var(--color-surface-muted); }
.node-questions button { justify-self: end; }
</style>
