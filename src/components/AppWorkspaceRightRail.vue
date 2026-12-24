<script setup lang="ts">
/** 右侧工作区可切换面板 id */
export type RightWorkspacePanelId = "schema" | "session" | "tools" | "mock" | "debug" | "markdown";

/** 单个面板在竖向 Tab 上的配置 */
export interface RightWorkspacePanelMeta {
  /** 面板标识 */
  id: RightWorkspacePanelId;
  /** 展开后面板标题 */
  label: string;
  /** 收缩时竖向 Tab 文案 */
  short: string;
}

const props = defineProps<{
  /** 五个面板的元数据（顺序即 Tab 从上到下） */
  panels: RightWorkspacePanelMeta[];
  /** 为 true 时保持收起，展开操作不生效。云图模式使用。 */
  expandLocked?: boolean;
}>();

/** 右侧整体是否展开内容区 */
const expanded = defineModel<boolean>("expanded", { default: true });

/** 当前激活面板 */
const activePanel = defineModel<RightWorkspacePanelId>("activePanel", {
  default: "schema",
});

/**
 * 点击竖向 Tab：切换面板；再次点击当前面板则折叠内容区。
 *
 * @param id - 目标面板
 */
function onTabClick(id: RightWorkspacePanelId): void {
  if (props.expandLocked) {
    expanded.value = false;
    return;
  }
  if (activePanel.value === id && expanded.value) {
    expanded.value = false;
    return;
  }
  activePanel.value = id;
  expanded.value = true;
}

/**
 * 折叠/展开右侧内容区（保留 Tab 条）。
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
    class="ws-right-rail"
    :class="{ 'ws-right-rail--collapsed': !expanded }"
    aria-label="工具与 Schema 面板"
  >
    <div v-show="expanded" class="ws-right-rail__body app__panel">
      <header class="ws-right-rail__head">
        <h2 class="ws-right-rail__title">
          {{ panels.find((p) => p.id === activePanel)?.label ?? "" }}
        </h2>
      </header>
      <div class="ws-right-rail__scroll">
        <slot :name="activePanel" />
      </div>
    </div>
    <div class="ws-right-rail__tabs" role="tablist" aria-orientation="vertical">
      <button
        v-for="panel in panels"
        :key="panel.id"
        type="button"
        role="tab"
        class="ws-right-rail__tab"
        :class="{ 'ws-right-rail__tab--active': activePanel === panel.id && expanded }"
        :aria-selected="activePanel === panel.id"
        :title="panel.label"
        :disabled="props.expandLocked"
        @click="onTabClick(panel.id)"
      >
        <span class="ws-right-rail__tab-label">{{ panel.short }}</span>
      </button>
      <button
        type="button"
        class="ws-right-rail__tab ws-right-rail__tab--fold"
        :title="props.expandLocked ? '云图模式下面板保持收起' : expanded ? '收起面板内容' : '展开面板内容'"
        :disabled="props.expandLocked"
        @click="onToggleExpand"
      >
        <span class="ws-right-rail__tab-label">{{ expanded && !props.expandLocked ? "收起" : "展开" }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.ws-right-rail {
  display: flex;
  flex-direction: row;
  flex-shrink: 0;
  align-self: stretch;
  min-height: 0;
  max-height: 100%;
  overflow: hidden;
  background: var(--color-surface-muted);
}

.ws-right-rail__tabs {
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

.ws-right-rail__tab {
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

.ws-right-rail__tab:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.ws-right-rail__tab:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ws-right-rail__tab--active {
  background: var(--color-surface-muted);
  color: var(--color-primary);
  font-weight: 600;
}

.ws-right-rail__tab--fold {
  margin-top: auto;
  min-height: 40px;
  font-size: 11px;
}

.ws-right-rail__tab-label {
  writing-mode: vertical-rl;
  text-orientation: mixed;
  font-size: 12px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.ws-right-rail__body.app__panel {
  box-shadow: none;
}

.ws-right-rail__body {
  width: min(380px, 34vw);
  min-width: 280px;
  max-width: 420px;
  margin: 0;
  padding: 14px 16px 16px;
  min-height: 0;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-self: stretch;
  overflow: hidden;
  background: var(--color-surface-muted);
  box-shadow: none;
  border-radius: 0;
}

.ws-right-rail--collapsed .ws-right-rail__body {
  display: none;
}

.ws-right-rail__head {
  flex-shrink: 0;
  margin-bottom: 10px;
  padding-bottom: 0;
}

.ws-right-rail__title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.ws-right-rail__scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

@media (max-width: 1100px) {
  .ws-right-rail {
    margin-right: 0;
    max-height: none;
    width: 100%;
  }

  .ws-right-rail__tabs {
    flex-direction: row;
    width: 100%;
    padding: 8px 10px;
  }
}
</style>
