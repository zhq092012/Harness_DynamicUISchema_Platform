import { readonly, ref, shallowRef } from "vue";
import { applyThemeToDocument } from "@/theme/applyThemeToDocument";
import {
  readStoredThemePreference,
  resolveTheme,
  writeStoredThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/theme/themeState";

/** UI 上展示的主题选项 */
export const THEME_PREFERENCE_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
}> = [
    { value: "light", label: "浅色" },
    { value: "dark", label: "深色" },
    { value: "dark-navy", label: "深蓝" },
    { value: "system", label: "跟随系统" },
  ];

/** 用户选择的主题偏好（含 system），默认深蓝态势 */
const themePreference = ref<ThemePreference>("dark-navy");
/** 当前解析后生效的主题 */
const resolvedTheme = ref<ResolvedTheme>("dark-navy");
/** 主题变更代次；图表等仅监听此值以刷新样式，避免 remount */
const themeRevision = shallowRef(0);

let bootstrapped = false;
let systemMedia: MediaQueryList | null = null;

function readSystemPrefersDark(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function syncResolvedTheme(): void {
  const next = resolveTheme(themePreference.value, readSystemPrefersDark());
  const changed = next !== resolvedTheme.value;
  resolvedTheme.value = next;
  if (typeof document !== "undefined") {
    applyThemeToDocument(next);
  }
  if (changed) {
    themeRevision.value += 1;
  }
}

function onSystemSchemeChange(): void {
  if (themePreference.value !== "system") {
    return;
  }
  syncResolvedTheme();
}

/**
 * 应用启动时调用：读取持久化偏好、应用 DOM、注册系统主题监听。
 * 须在 `createApp` 之前调用以减少首屏闪烁后的二次跳变。
 */
export function bootstrapTheme(): void {
  if (bootstrapped) {
    return;
  }
  bootstrapped = true;

  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    themePreference.value = readStoredThemePreference(localStorage);
  }

  syncResolvedTheme();

  if (typeof window !== "undefined") {
    systemMedia = window.matchMedia("(prefers-color-scheme: dark)");
    systemMedia.addEventListener("change", onSystemSchemeChange);
  }
}

/**
 * 全局主题控制器（单例）。可在任意组件 setup 中调用。
 */
export function useTheme(): {
  themePreference: Readonly<typeof themePreference>;
  resolvedTheme: Readonly<typeof resolvedTheme>;
  themeRevision: Readonly<typeof themeRevision>;
  setTheme: (preference: ThemePreference) => void;
  toggleLightDark: () => void;
} {
  if (!bootstrapped) {
    bootstrapTheme();
  }

  /**
   * 设置用户主题偏好并持久化；不改变 Schema、Agent 或 Preview 业务状态。
   *
   * @param preference - 目标主题偏好
   */
  function setTheme(preference: ThemePreference): void {
    if (themePreference.value === preference) {
      return;
    }
    themePreference.value = preference;
    if (typeof localStorage !== "undefined") {
      writeStoredThemePreference(localStorage, preference);
    }
    syncResolvedTheme();
  }

  /** 在 light 与 dark 之间切换（不经过 system，便于快捷操作） */
  function toggleLightDark(): void {
    const next: ThemePreference = resolvedTheme.value === "light" ? "dark" : "light";
    setTheme(next);
  }

  return {
    themePreference: readonly(themePreference),
    resolvedTheme: readonly(resolvedTheme),
    themeRevision: readonly(themeRevision),
    setTheme,
    toggleLightDark,
  };
}
