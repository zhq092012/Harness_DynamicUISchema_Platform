/**
 * 从文档根读取语义 CSS 变量（与 `theme.css` 中 `data-theme` 联动）。
 *
 * @param name - 变量名，含前导 `--`
 * @param fallback - 无法读取时的回退值
 */
export function readThemeCssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value.length > 0 ? value : fallback;
}