/** path 合法字符：简单点分路径，不用 eval */
const SAFE_PATH_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;

/**
 * 在非表达式前提下，按点分 path 读取对象字段。
 *
 * @param root - 数据源根对象（通常为 reactive）
 * @param path - 例如 `total` 或 `nested.count`
 */
export function readDataPath(
  root: unknown,
  path: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!path) {
    return { ok: false, error: "path 不能为空" };
  }
  if (!SAFE_PATH_PATTERN.test(path)) {
    return { ok: false, error: `path 格式非法: ${path}` };
  }

  const segments = path.split(".");
  let current: unknown = root;

  for (const segment of segments) {
    if (current === null || typeof current !== "object") {
      return { ok: false, error: `路径不存在: ${path}` };
    }
    const record = current as Record<string, unknown>;
    if (!(segment in record)) {
      return { ok: false, error: `路径不存在: ${path}（缺少 ${segment}）` };
    }
    current = record[segment];
  }

  return { ok: true, value: current };
}