<script setup lang="ts">
/** 左侧对话栏是否展开内容区 */
const expanded = defineModel<boolean>("expanded", { default: true });

const props = defineProps<{
  /** 为 true 时保持收起，展开操作不生效。云图模式使用。 */
  expandLocked?: boolean;
}>();

/**
 * 点击「对话」Tab：已展开则收起，已收起则展开。锁定时不展开。
 */
function onChatTabClick(): void {
  if (props.expandLocked) {
    expanded.value = false;
    return;
  }
  expanded.value = !expanded.value;
}

/**
 * 折叠/展开左侧内容区（保留竖向 Tab 条）。锁定时保持收起。
 */
function onToggleExpand(): void {
  if (props.expandLocked) {
    expanded.value = false;
    return;
  }
  expanded.value = !expanded.value;
}
</script>

<template>
  <aside
    class="ws-left-rail"
    :class="{ 'ws-left-rail--collapsed': !expanded }"
    aria-label="Agent 对话"
  >
    <div class="ws-left-rail__tabs" role="tablist" aria-orientation="vertical">
      <button
        type="button"
        role="tab"
        class="ws-left-rail__tab"
        :class="{ 'ws-left-rail__tab--active': expanded }"
        :aria-selected="expanded"
        title="Agent 对话"
        :disabled="props.expandLocked"
        @click="onChatTabClick"
      >
        <span class="ws-left-rail__tab-label">对话</span>
      </button>
      <button
        type="button"
        class="ws-left-rail__tab ws-left-rail__tab--fold"
        :title="props.expandLocked ? '云图模式下面板保持收起' : expanded ? '收起对话栏' : '展开对话栏'"
        :disabled="props.expandLocked"
        @click="onToggleExpand"
      >
        <span class="ws-left-rail__tab-label">{{ expanded && !props.expandLocked ? "收起" : "展开" }}</span>
      </button>
    </div>
    <div v-show="expanded" class="ws-left-rail__body app__panel">
      <header class="ws-left-rail__head">
        <h2 class="ws-left-rail__title">Agent 对话</h2>
      </header>
      <div class="ws-left-rail__scroll app__nl">
        <slot />
      </div>
    </div>
  </aside>
</template>

<style scoped>
.ws-left-rail {
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  align-self: stretch;
  min-height: 0;
  height: 100%;
  background: var(--color-surface-muted);
}

.ws-left-rail__body.app__panel {
  box-shadow: none;
}

.ws-left-rail__body {
  width: min(320px, 28vw);
  min-width: 260px;
  max-width: 360px;
  margin: 0;
  padding: 14px 16px 16px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-self: stretch;
  background: var(--color-surface-muted);
  box-shadow: none;
  border-radius: 0;
}

.ws-left-rail--collapsed .ws-left-rail__body {
  display: none;
}

.ws-left-rail__head {
  flex-shrink: 0;
  margin-bottom: 10px;
  padding-bottom: 0;
}

.ws-left-rail__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.ws-left-rail__scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  box-shadow: none;
  margin: 0;
  padding: 0;
  background: transparent;
}

.ws-left-rail__tabs {
  display: flex;
  flex-direction: column;
  align-self: stretch;
  gap: 4px;
  width: 40px;
  flex-shrink: 0;
  padding: 12px 4px;
  background: var(--color-surface-active);
  box-sizing: border-box;
}

.ws-left-rail__tab {
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  padding: 8px 2px;
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}

.ws-left-rail__tab:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.ws-left-rail__tab:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ws-left-rail__tab--active {
  background: var(--color-surface-muted);
  color: var(--color-primary);
  font-weight: 600;
}

.ws-left-rail__tab--fold {
  margin-top: auto;
  min-height: 40px;
  font-size: 11px;
}

.ws-left-rail__tab-label {
  writing-mode: vertical-rl;
  text-orientation: mixed;
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

@media (max-width: 1100px) {
  .ws-left-rail {
    flex-direction: column;
    max-height: none;
    width: 100%;
    margin-left: 0;
    height: auto;
  }

  .ws-left-rail__body {
    width: 100%;
    max-width: none;
  }

  .ws-left-rail__tabs {
    flex-direction: row;
    width: 100%;
    padding: 8px 10px;
  }

  .ws-left-rail__tab-label {
    writing-mode: horizontal-tb;
  }

  .ws-left-rail__tab {
    min-height: 36px;
    flex: 1;
  }

  .ws-left-rail__tab--fold {
    margin-top: 0;
    flex: 0 0 auto;
  }
}
</style>