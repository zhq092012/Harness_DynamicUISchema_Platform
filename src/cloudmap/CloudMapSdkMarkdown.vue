<script setup lang="ts">
/**
 * 深度分析 SDK 输出正文的安全 Markdown 渲染。
 * 仅渲染 MarkdownIt 生成的 HTML（html:false），不执行原文中的脚本或标签。
 */
import { computed } from "vue";
import { renderMarkdown } from "@/services/markdown";

const props = defineProps<{ source: string }>();

const result = computed(() => renderMarkdown(String(props.source ?? "")));
</script>

<template>
  <p v-if="result.error" role="alert">Markdown 渲染失败：{{ result.error }}</p>
  <div v-else class="sdk-markdown" v-html="result.html"></div>
</template>

<style scoped>
.sdk-markdown {
  font-size: 12px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.sdk-markdown :deep(p) { margin: 0 0 6px; }
.sdk-markdown :deep(p:last-child) { margin-bottom: 0; }
.sdk-markdown :deep(h1),
.sdk-markdown :deep(h2),
.sdk-markdown :deep(h3),
.sdk-markdown :deep(h4) { font-size: 13px; margin: 8px 0 4px; }
.sdk-markdown :deep(ul),
.sdk-markdown :deep(ol) { margin: 4px 0 6px; padding-left: 18px; }
.sdk-markdown :deep(code) {
  font-size: 11px;
  padding: 1px 3px;
  border-radius: 3px;
  background: var(--color-surface-muted);
}
.sdk-markdown :deep(pre) {
  margin: 4px 0;
  padding: 6px;
  overflow: auto;
  border-radius: 4px;
  background: var(--color-surface-muted);
}
.sdk-markdown :deep(hr) { border: 0; border-top: 1px solid var(--color-border); margin: 8px 0; }
.sdk-markdown :deep(table) {
  width: 100%;
  margin: 6px 0;
  border-collapse: collapse;
}
.sdk-markdown :deep(th),
.sdk-markdown :deep(td) {
  border: 1px solid var(--color-border-strong, var(--color-border));
  padding: 4px 8px;
  text-align: left;
  vertical-align: top;
}
.sdk-markdown :deep(th) {
  font-weight: 600;
  background: var(--color-surface-muted);
}
</style>
