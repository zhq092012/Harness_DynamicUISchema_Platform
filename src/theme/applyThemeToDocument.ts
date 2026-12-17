import type { ResolvedTheme } from "@/theme/themeState";

/**
 * 将解析后的主题写入文档根，供 CSS Token 选择器消费。
 *
 * @param resolved - 当前生效的主题
 * @param root - 目标根元素，默认 document.documentElement
 */
export function applyThemeToDocument(
  resolved: ResolvedTheme,
  root: HTMLElement = document.documentElement,
): void {
  root.setAttribute("data-theme", resolved);
  root.style.colorScheme = resolved === "light" ? "light" : "dark";
}
