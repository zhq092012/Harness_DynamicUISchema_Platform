import fs from "node:fs";
import path from "node:path";

/**
 * 从项目根目录 `.env` 载入服务端变量。
 * 已存在于 process.env 的键保持不变，避免覆盖进程启动时显式传入的值。
 * 不会打印任何变量值。
 *
 * @param envPath - `.env` 文件路径，默认是当前工作目录下的 `.env`
 */
export function loadLocalEnv(envPath = path.resolve(process.cwd(), ".env")): void {
  if (!fs.existsSync(envPath)) {
    return;
  }

  const text = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const separator = line.indexOf("=");
    if (separator <= 0) {
      continue;
    }

    const key = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) {
      continue;
    }

    let value = line.slice(separator + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
