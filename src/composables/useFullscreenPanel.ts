import { onMounted, onUnmounted, ref, type Ref } from "vue";

/**
 * 将组件根节点切换为浏览器全屏（适用于 graph-view / map-2d 等大画布）。
 *
 * @param rootRef - 全屏目标 DOM（通常为 `<article>` 根）
 * @param onChange - 进入/退出全屏后的回调（用于 map.resize / graph.fitView）
 */
export function useFullscreenPanel(
  rootRef: Ref<HTMLElement | null>,
  onChange?: () => void,
) {
  /** 当前根节点是否处于 document 全屏 */
  const isFullscreen = ref(false);

  /**
   * 同步全屏状态并触发外部布局刷新。
   */
  function syncFullscreenState(): void {
    isFullscreen.value = document.fullscreenElement === rootRef.value;
    onChange?.();
  }

  /**
   * 进入或退出全屏。
   */
  async function toggleFullscreen(): Promise<void> {
    const el = rootRef.value;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // 用户拒绝或环境不支持时忽略
    }
  }

  onMounted(() => {
    document.addEventListener("fullscreenchange", syncFullscreenState);
  });

  onUnmounted(() => {
    document.removeEventListener("fullscreenchange", syncFullscreenState);
    if (document.fullscreenElement === rootRef.value) {
      void document.exitFullscreen();
    }
  });

  return { isFullscreen, toggleFullscreen };
}