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

const viewportStyle = computed(() => ({
  width: viewportLayout.value.cssWidth,
}));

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

    <!-- 画布区：固定宽度超出父级时横向滚动，viewport 居中 -->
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
  min-width: 0;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f1f5f9;
}

.preview-shell--fullscreen {
  border-radius: 0;
  border: none;
  width: 100%;
  height: 100%;
  background: #f8fafc;
}

.preview-shell__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 10px;
  background: #fff;
  border-bottom: 1px solid #e2e8f0;
  border-radius: 8px 8px 0 0;
}

.preview-shell--fullscreen .preview-shell__toolbar {
  border-radius: 0;
}

.preview-shell__toolbar-label {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}

.preview-shell__mode-group {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preview-shell__mode-btn {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  cursor: pointer;
  color: #334155;
}

.preview-shell__mode-btn:hover {
  background: #f1f5f9;
}

.preview-shell__mode-btn--active {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}

.preview-shell__fullscreen-btn {
  margin-left: auto;
  padding: 5px 12px;
  font-size: 12px;
  border-radius: 6px;
  border: 1px solid #94a3b8;
  background: #fff;
  cursor: pointer;
}

.preview-shell__fullscreen-btn:hover {
  background: #f8fafc;
}

.preview-shell__banner {
  margin: 0;
  padding: 6px 10px;
  font-size: 12px;
  line-height: 1.45;
}

.preview-shell__banner--warn {
  background: #fffbeb;
  color: #92400e;
  border-bottom: 1px solid #fde68a;
}

.preview-shell__canvas {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.preview-shell__viewport {
  box-sizing: border-box;
  min-height: min(100%, 240px);
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
  padding: 12px;
  flex-shrink: 0;
}

.preview-shell__viewport--fixed {
  max-width: none;
}

.preview-shell__viewport:not(.preview-shell__viewport--fixed) {
  width: 100%;
  flex-shrink: 1;
  min-width: 0;
}
</style>