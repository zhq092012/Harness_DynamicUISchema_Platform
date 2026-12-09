import fs from "node:fs";
import path from "node:path";

export interface LoadLocalEnvOptions {
  /**
   * 为 true 时，`.env` 中的键覆盖 process.env 已有值（本地开发默认）。
   * 设为 false 或设置环境变量 `LOAD_ENV_NO_OVERRIDE=1` 时保留「先存在的进程环境变量优先」。
   */
  override?: boolean;
}

/**
 * 从项目根目录 `.env` 载入服务端变量。
 * 默认以 `.env` 为准（override），与 README「运行时只读 .env」一致。
 * 不会打印任何变量值。
 *
 * @param envPath - `.env` 文件路径，默认是当前工作目录下的 `.env`
 * @param options - 是否覆盖已有 process.env
 */
export function loadLocalEnv(
  envPath = path.resolve(process.cwd(), ".env"),
  options: LoadLocalEnvOptions = {},
): void {
  const override =
    options.override ??
    (process.env.LOAD_ENV_NO_OVERRIDE === "1" ? false : true);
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
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    if (!override && process.env[key] !== undefined) {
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
