<script setup lang="ts">
/**
 * 普通 assistant 正文渲染：安全 Markdown / 纯文本。
 */
import type { ArtifactFallbackInfo, AssistantMessageArtifact } from "@/agent/artifacts";
import { markdown, renderMarkdown } from "@/services/markdown";
import { computed, ref } from "vue";

const props = defineProps<{
  /** 正文产物 */
  message: AssistantMessageArtifact;
  /** 结构化失败回退说明 */
  fallback?: ArtifactFallbackInfo;
  /** 是否视为任务成功 */
  generationSucceeded?: boolean;
}>();


/**
 * 计算渲染 HTML（禁用 raw HTML，仅 MarkdownIt 输出）。
 */
const renderedHtml = computed(() => {
  if (props.message.format === "text") {
    return { html: markdown.utils.escapeHtml(props.message.content).replace(/\n/g, "<br />"), error: "" };
  }
  return renderMarkdown(props.message.content);
});

const copyHint = ref("");

/**
 * 复制正文到剪贴板。
 */
async function copyContent(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.message.content);
    copyHint.value = "已复制";
    window.setTimeout(() => {
      copyHint.value = "";
    }, 2000);
  } catch {
    copyHint.value = "复制失败";
  }
}

/**
 * 回退提示文案。
 */
const fallbackBanner = computed(() => {
  if (!props.fallback) {
    return "";
  }
  if (props.fallback.from === "business-report") {
    return "未生成有效 ReportDocument，当前展示 Agent 原始回答。";
  }
  return `未生成符合要求的页面 Schema（${props.fallback.reason}），以下为 Agent 原始回答。`;
});
</script>

<template>
  <div class="assistant-message">
    <p v-if="fallbackBanner" class="assistant-message__fallback" role="status">
      {{ fallbackBanner }}
    </p>
    <p
      v-else-if="generationSucceeded === false"
      class="assistant-message__fallback"
      role="status"
    >
      本轮未产出结构化页面/报告。
    </p>
    <p v-if="renderedHtml.error" role="alert">Markdown 渲染失败：{{ renderedHtml.error }}</p>
    <section v-else
      class="assistant-message__body"
      aria-label="Agent 回答"
      v-html="renderedHtml.html"
    />
    <div class="assistant-message__actions">
      <button type="button" class="assistant-message__copy" @click="copyContent">
        复制正文
      </button>
      <span v-if="copyHint" class="assistant-message__copy-hint">{{ copyHint }}</span>
    </div>
  </div>
</template>

<style scoped>
.assistant-message {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-height: 100%;
  overflow: auto;
  padding: 1rem;
  box-sizing: border-box;
}

.assistant-message__fallback {
  margin: 0;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  background: color-mix(in srgb, var(--color-warning, #f5a623) 18%, transparent);
  color: var(--color-text-primary);
  font-size: 0.875rem;
  line-height: 1.45;
}

.assistant-message__body {
  font-size: 0.9375rem;
  line-height: 1.6;
  color: var(--color-text-primary);
  word-break: break-word;
}

.assistant-message__body :deep(pre) {
  overflow: auto;
  padding: 0.75rem;
  border-radius: 6px;
  background: var(--color-surface-muted, #f4f4f5);
}

.assistant-message__body :deep(code) {
  font-family: ui-monospace, monospace;
  font-size: 0.85em;
  color: var(--color-code-text);
}

.assistant-message__body :deep(a) {
  color: var(--color-link);
}

.assistant-message__body :deep(table) {
  width: 100%;
  margin: 0.75rem 0;
  border-collapse: collapse;
}

.assistant-message__body :deep(th),
.assistant-message__body :deep(td) {
  border: 1px solid var(--color-border-strong, var(--color-border));
  padding: 0.4rem 0.6rem;
  text-align: left;
  vertical-align: top;
}

.assistant-message__body :deep(th) {
  font-weight: 600;
  background: var(--color-surface-muted, #f4f4f5);
}

.assistant-message__actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.assistant-message__copy {
  font-size: 0.8125rem;
  padding: 0.35rem 0.65rem;
  cursor: pointer;
  color: var(--color-text-primary);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

.assistant-message__copy-hint {
  font-size: 0.75rem;
  opacity: 0.8;
}
</style>
