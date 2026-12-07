<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import {
  isFullscreenApiAvailable,
  isPreviewShellFullscreen,
  PREVIEW_WIDTH_MODE_LABELS,
  PREVIEW_WIDTH_MODES,
  resolvePreviewViewportLayout,
  type PreviewWidthMode,
} from "@/components/preview/previewShellConfig";

/**
 * 统一预览外壳：Toolbar + 可配置宽度 Viewport + 全屏；业务内容由默认 slot 注入。
 */

/** Preview Shell 根节点，作为 Fullscreen API 目标 */
const shellRef = ref<HTMLElement | null>(null);
/** 当前宽度档位（不写入 Schema、不触发 Agent） */
const widthMode = ref<PreviewWidthMode>("responsive");
/** 与 Fullscreen API 同步的全屏状态 */
const isFullscreen = shallowRef(false);
/** 全屏请求失败时的用户提示 */
const fullscreenMessage = ref<string | null>(null);

/**
 * 计算 Viewport 宽度样式。
 * 返回 { width }。固定档位使用精确 px，父级更窄时由 canvas 横向滚动，不使用 scale。
 */
const viewportLayout = computed(() => resolvePreviewViewportLayout(widthMode.value));

/**
 * 计算 Viewport 内联样式。
 * 固定档位使用 max-width:100%，避免中间列出现横向滚动条。
 */
const viewportStyle = computed(() => {
  const layout = viewportLayout.value;
  return {
    width: layout.cssWidth,
    maxWidth: "100%",
    boxSizing: "border-box" as const,
  };
});

/**
 * 切换预览宽度档位；仅更新本地 UI，不影响 Schema / 数据源 / Agent。
 *
 * @param mode - 目标档位
 */
function setWidthMode(mode: PreviewWidthMode): void {
  if (widthMode.value === mode) return;
  widthMode.value = mode;
}

function syncFullscreenState(): void {
  isFullscreen.value = isPreviewShellFullscreen(
    document.fullscreenElement,
    shellRef.value,
  );
  if (isFullscreen.value) {
    fullscreenMessage.value = null;
  }
}

/**
 * 进入或退出全屏（目标为本 Preview Shell 节点）。
 */
async function toggleFullscreen(): Promise<void> {
  const el = shellRef.value;
  if (!el) return;

  if (isFullscreen.value) {
    if (document.exitFullscreen) {
      await document.exitFullscreen();
    }
    return;
  }

  if (!isFullscreenApiAvailable()) {
    fullscreenMessage.value =
      "当前环境不支持 Fullscreen API，请使用浏览器原生全屏或放大预览区。";
    return;
  }

  try {
    fullscreenMessage.value = null;
    await el.requestFullscreen();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    fullscreenMessage.value = `无法进入全屏：${msg}`;
  }
}

onMounted(() => {
  document.addEventListener("fullscreenchange", syncFullscreenState);
  syncFullscreenState();
});

onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", syncFullscreenState);
  if (isPreviewShellFullscreen(document.fullscreenElement, shellRef.value)) {
    void document.exitFullscreen?.();
  }
});
</script>

<template>
  <div
    ref="shellRef"
    class="preview-shell"
    :class="{ 'preview-shell--fullscreen': isFullscreen }"
  >
    <!-- Toolbar：宽度档位与全屏，与业务模式无关 -->
    <div class="preview-shell__toolbar" role="toolbar" aria-label="预览控制">
      <span class="preview-shell__toolbar-label">预览宽度</span>
      <div class="preview-shell__mode-group" role="group" aria-label="预览宽度档位">
        <button
          v-for="mode in PREVIEW_WIDTH_MODES"
          :key="mode"
          type="button"
          class="preview-shell__mode-btn"
          :class="{ 'preview-shell__mode-btn--active': widthMode === mode }"
          :aria-pressed="widthMode === mode"
          @click="setWidthMode(mode)"
        >
          {{ PREVIEW_WIDTH_MODE_LABELS[mode] }}
        </button>
      </div>
      <button
        type="button"
        class="preview-shell__fullscreen-btn"
        :aria-pressed="isFullscreen"
        @click="toggleFullscreen"
      >
        {{ isFullscreen ? "退出全屏" : "全屏预览" }}
      </button>
    </div>

    <p
      v-if="fullscreenMessage"
      class="preview-shell__banner preview-shell__banner--warn"
      role="status"
    >
      {{ fullscreenMessage }}
    </p>

    <!-- 画布区：限定高度内纵向滚动；viewport 宽度不超过父级，不横向滚动 -->
    <div class="preview-shell__canvas">
      <div
        class="preview-shell__viewport"
        :class="{
          'preview-shell__viewport--fixed': viewportLayout.isFixedPreset,
        }"
        :style="viewportStyle"
        :data-preview-preset-px="viewportLayout.presetPx ?? undefined"
      >
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview-shell {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  max-height: 100%;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-muted);
}

.preview-shell--fullscreen {
  border-radius: 0;
  border: none;
  width: 100%;
  height: 100%;
  background: var(--color-page);
}

.preview-shell__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-2) 10px;
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
}

.preview-shell--fullscreen .preview-shell__toolbar {
  border-radius: 0;
}

.preview-shell__toolbar-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.preview-shell__mode-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preview-shell__mode-btn {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  cursor: pointer;
  color: var(--color-text-secondary);
}

.preview-shell__mode-btn:hover {
  background: var(--color-surface-hover);
}

.preview-shell__mode-btn--active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-inverse);
}

.preview-shell__fullscreen-btn {
  margin-left: auto;
  padding: 5px 12px;
  font-size: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.preview-shell__fullscreen-btn:hover {
  background: var(--color-surface-hover);
}

.preview-shell__banner {
  margin: 0;
  padding: 6px 10px;
  font-size: 12px;
  line-height: 1.45;
}

.preview-shell__banner--warn {
  background: var(--color-warning-surface);
  color: var(--color-warning);
  border-bottom: 1px solid var(--color-border);
}

.preview-shell__canvas {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: var(--space-3);
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.preview-shell__viewport {
  min-height: min(100%, 240px);
  background: var(--color-surface);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
  padding: var(--space-3);
  flex-shrink: 0;
  color: var(--color-text-primary);
  overflow-x: hidden;
}

.preview-shell__viewport:not(.preview-shell__viewport--fixed) {
  width: 100%;
  flex-shrink: 1;
  min-width: 0;
}
</style>