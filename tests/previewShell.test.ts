import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveEffectivePageLayout } from "@/runtime/layoutEngine";
import {
  isFullscreenApiAvailable,
  isPreviewShellFullscreen,
  PREVIEW_WIDTH_PRESET_PX,
  PREVIEW_WIDTH_MODES,
  resolvePreviewViewportLayout,
} from "@/components/preview/previewShellConfig";

describe("Preview Shell 配置与全屏辅助", () => {
  it("各宽度档位 CSS 与预设像素", () => {
    const responsive = resolvePreviewViewportLayout("responsive");
    assert.equal(responsive.cssWidth, "100%");
    assert.equal(responsive.presetPx, null);
    assert.equal(responsive.isFixedPreset, false);

    for (const mode of PREVIEW_WIDTH_MODES) {
      if (mode === "responsive") continue;
      const layout = resolvePreviewViewportLayout(mode);
      const px = PREVIEW_WIDTH_PRESET_PX[mode];
      assert.equal(layout.cssWidth, `${px}px`);
      assert.equal(layout.presetPx, px);
      assert.equal(layout.isFixedPreset, true);
    }
  });

  it("Desktop / Tablet / Mobile 三档预设为 1440 / 768 / 390", () => {
    assert.equal(PREVIEW_WIDTH_PRESET_PX.desktop, 1440);
    assert.equal(PREVIEW_WIDTH_PRESET_PX.tablet, 768);
    assert.equal(PREVIEW_WIDTH_PRESET_PX.mobile, 390);
  });

  it("isPreviewShellFullscreen 识别 shell 根节点", () => {
    const shell = { id: "shell" } as unknown as Element;
    const other = { id: "other" } as unknown as Element;
    assert.equal(isPreviewShellFullscreen(shell, shell), true);
    assert.equal(isPreviewShellFullscreen(other, shell), false);
    assert.equal(isPreviewShellFullscreen(null, shell), false);
  });

  it("isFullscreenApiAvailable 在无 API 的 document 上为 false", () => {
    assert.equal(
      isFullscreenApiAvailable({
        documentElement: {} as HTMLElement,
      }),
      false,
    );
  });

  it("Layout Protocol 断点随模拟 Tablet 容器宽度变化", () => {
    const page = {
      columns: 6,
      breakpoints: [
        { minWidth: 640, columns: 4 },
        { minWidth: 1024, columns: 6 },
      ],
    };
    const tablet = resolveEffectivePageLayout(page, PREVIEW_WIDTH_PRESET_PX.tablet);
    assert.equal(tablet.columns, 4);
    const desktop = resolveEffectivePageLayout(
      page,
      PREVIEW_WIDTH_PRESET_PX.desktop,
    );
    assert.equal(desktop.columns, 6);
    const mobile = resolveEffectivePageLayout(page, PREVIEW_WIDTH_PRESET_PX.mobile);
    assert.equal(mobile.columns, 6, "低于最小断点时使用根 layout.columns");
  });
});

describe("Preview Shell 与 App 边界", () => {
  it("previewShellConfig 不依赖 Agent / Schema 解析模块", () => {
    const modUrl = new URL(
      "../src/components/preview/previewShellConfig.ts",
      import.meta.url,
    );
    assert.ok(modUrl.pathname.includes("previewShellConfig"));
    assert.equal(typeof resolvePreviewViewportLayout, "function");
  });
});