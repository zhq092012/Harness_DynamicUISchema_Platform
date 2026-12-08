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
   * 最近一次由本 composable 请求全屏的节点。
   * onUnmounted 时 rootRef 可能已为 null，仍据此判断是否要 exitFullscreen。
   */
  let ownedFullscreenEl: HTMLElement | null = null;

  /**
   * 若本面板正占全屏则退出。标签页未激活时 exitFullscreen 会 reject，须捕获以免 Uncaught (in promise)。
 */
  async function exitFullscreenIfOwned(): Promise<void> {
    const fs = document.fullscreenElement;
    if (!fs) {
      return;
    }
    const owned = ownedFullscreenEl ?? rootRef.value;
    if (owned && fs !== owned) {
      return;
    }
    if (!owned) {
      return;
    }
    try {
      await document.exitFullscreen();
    } catch {
      // Document not active、非用户手势等：卸载或切 tab 时常见，忽略即可
    }
  }

  /**
   * 同步全屏状态并触发外部布局刷新。
   */
  function syncFullscreenState(): void {
    const el = rootRef.value;
    const fs = document.fullscreenElement;
    isFullscreen.value = Boolean(el && fs === el);
    if (!fs) {
      ownedFullscreenEl = null;
    }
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
        ownedFullscreenEl = el;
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
    void exitFullscreenIfOwned();
  });

  return { isFullscreen, toggleFullscreen };
}