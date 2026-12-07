/**
 * 预览宽度档位：Responsive 跟随父区域，其余为固定模拟视口宽度（px）。
 */
export type PreviewWidthMode = "responsive" | "desktop" | "tablet" | "mobile";

/** 固定档位对应的 CSS 像素宽度 */
export const PREVIEW_WIDTH_PRESET_PX: Record<
  Exclude<PreviewWidthMode, "responsive">,
  number
> = {
  /** 桌面典型宽度 */
  desktop: 1440,
  /** 平板典型宽度 */
  tablet: 768,
  /** 手机典型宽度 */
  mobile: 390,
};

/** Toolbar 展示用标签 */
export const PREVIEW_WIDTH_MODE_LABELS: Record<PreviewWidthMode, string> = {
  responsive: "Responsive",
  desktop: "Desktop · 1440",
  tablet: "Tablet · 768",
  mobile: "Mobile · 390",
};

/** 可选宽度档位顺序 */
export const PREVIEW_WIDTH_MODES: readonly PreviewWidthMode[] = [
  "responsive",
  "desktop",
  "tablet",
  "mobile",
] as const;

/**
 * 解析预览 Viewport 的布局参数（供 PreviewShell 与单元测试共用）。
 *
 * @param mode - 当前宽度档位
 */
export function resolvePreviewViewportLayout(mode: PreviewWidthMode): {
  /** 应用于 viewport 的 CSS width */
  cssWidth: string;
  /** 固定档位像素；Responsive 为 null */
  presetPx: number | null;
  /** 是否为固定模拟宽度（实际渲染宽度为 min(父级, presetPx)） */
  isFixedPreset: boolean;
} {
  if (mode === "responsive") {
    return {
      cssWidth: "100%",
      presetPx: null,
      isFixedPreset: false,
    };
  }
  const px = PREVIEW_WIDTH_PRESET_PX[mode];
  return {
    cssWidth: `${px}px`,
    presetPx: px,
    isFixedPreset: true,
  };
}

/**
 * 判断 Fullscreen API 是否可用（不发起请求）。
 *
 * @param doc - 文档对象，测试可注入
 */
export function isFullscreenApiAvailable(
  doc: Pick<Document, "documentElement"> = document,
): boolean {
  const el = doc.documentElement as HTMLElement & {
    requestFullscreen?: () => Promise<void>;
    webkitRequestFullscreen?: () => void;
  };
  return (
    typeof el.requestFullscreen === "function" ||
    typeof el.webkitRequestFullscreen === "function"
  );
}

/**
 * 当前全屏元素是否为指定 Preview Shell 根节点。
 *
 * @param fullscreenElement - document.fullscreenElement
 * @param shellRoot - Preview Shell 根 DOM
 */
export function isPreviewShellFullscreen(
  fullscreenElement: Element | null,
  shellRoot: Element | null,
): boolean {
  if (!fullscreenElement || !shellRoot) {
    return false;
  }
  return fullscreenElement === shellRoot;
}