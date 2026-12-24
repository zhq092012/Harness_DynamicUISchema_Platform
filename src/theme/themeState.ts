/** 用户可选择的主题偏好 */
export type ThemePreference = ResolvedTheme | "system";

/** 实际作用于 CSS `data-theme` 的解析结果 */
export type ResolvedTheme = "light" | "dark" | "dark-navy";

/** localStorage 中持久化主题偏好的键名 */
export const THEME_PREFERENCE_STORAGE_KEY = "harness-theme-preference";

/** 可选主题偏好列表（用于 UI 与测试） */
export const THEME_PREFERENCE_VALUES: readonly ThemePreference[] = [
  "light",
  "dark",
  "dark-navy",
  "system",
] as const;

/**
 * 将持久化字符串解析为合法的主题偏好。
 *
 * @param raw - localStorage 原始值
 * @returns 合法偏好；无效值时返回默认主题 dark-navy
 */
export function parseStoredThemePreference(raw: string | null): ThemePreference {
  if (raw === "light" || raw === "dark" || raw === "dark-navy" || raw === "system") {
    return raw;
  }
  return "dark-navy";
}

/**
 * 根据用户偏好与系统配色解析最终主题。
 *
 * @param preference - 用户偏好
 * @param systemPrefersDark - 系统是否为深色
 */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference !== "system") {
    return preference;
  }
  return systemPrefersDark ? "dark" : "light";
}

/** 简易存储接口，便于单测注入 mock */
export interface ThemePreferenceStorage {
  /** 读取偏好字符串 */
  getItem(key: string): string | null;
  /** 写入偏好字符串 */
  setItem(key: string, value: string): void;
}

/**
 * 从存储读取主题偏好。
 *
 * @param storage - 存储后端（通常为 localStorage）
 */
export function readStoredThemePreference(storage: ThemePreferenceStorage): ThemePreference {
  try {
    return parseStoredThemePreference(storage.getItem(THEME_PREFERENCE_STORAGE_KEY));
  } catch {
    return "dark-navy";
  }
}

/**
 * 持久化用户主题偏好。
 *
 * @param storage - 存储后端
 * @param preference - 要保存的偏好
 */
export function writeStoredThemePreference(
  storage: ThemePreferenceStorage,
  preference: ThemePreference,
): void {
  try {
    storage.setItem(THEME_PREFERENCE_STORAGE_KEY, preference);
  } catch {
    /* 存储不可用时静默降级，仍保留内存与 DOM 状态 */
  }
}
