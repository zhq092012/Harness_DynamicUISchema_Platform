<script setup lang="ts">
/**
 * 右侧滑出抽屉：承载会话管理、示例 Schema、Mock、运行日志等低频操作。
 */
const open = defineModel<boolean>("open", { default: false });

defineProps<{
  /** 抽屉标题 */
  title: string;
  /** 较宽面板（Mock / 日志） */
  wide?: boolean;
}>();

/**
 * 关闭抽屉。
 */
function close(): void {
  open.value = false;
}

/**
 * 点击遮罩关闭。
 */
function onBackdropClick(): void {
  close();
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="app-drawer-root"
      role="presentation"
      @click.self="onBackdropClick"
    >
      <aside
        class="app-drawer"
        :class="{ 'app-drawer--wide': wide }"
        role="dialog"
        :aria-label="title"
        @click.stop
      >
        <header class="app-drawer__head">
          <h2 class="app-drawer__title">{{ title }}</h2>
          <button type="button" class="app-drawer__close" aria-label="关闭" @click="close">
            ×
          </button>
        </header>
        <div class="app-drawer__body">
          <slot />
        </div>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.app-drawer-root {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  justify-content: flex-end;
}

.app-drawer {
  width: min(420px, 92vw);
  max-width: 100%;
  height: 100%;
  background: var(--color-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-lg);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}

.app-drawer--wide {
  width: min(560px, 96vw);
}

.app-drawer__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--color-border);
  flex-shrink: 0;
}

.app-drawer__title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.app-drawer__close {
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-md);
}

.app-drawer__close:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.app-drawer__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 14px 16px 20px;
}
</style>