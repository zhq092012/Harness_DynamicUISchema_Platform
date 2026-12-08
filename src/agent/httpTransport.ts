/**
 * 浏览器侧代理请求的可选超时。
 */
export interface ProxyJsonOptions {
  /** HTTP 方法 */
  method?: "GET" | "POST";
  /** JSON 请求体 */
  body?: unknown;
  /** 毫秒超时；默认 30s，chat 调用方应传入更大值 */
  timeoutMs?: number;
}

/**
 * 向本地 Server Proxy 发送 JSON 请求。
 *
 * @param url - 代理 URL
 * @param options - 方法与正文
 * @returns 响应对象与解析后的 JSON
 */
export async function proxyJson(
  url: string,
  options: ProxyJsonOptions = {},
): Promise<{ response: Response; body: unknown }> {
  const { method = "GET", body, timeoutMs = 30_000 } = options;
  let response: Response;
  try {
    // 发送请求
    response = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new ProxyRequestError(toErrorMessage(error), 0);
  }

  // 解析响应
  const parsed = await readResponseBody(response);
  // 返回响应对象与解析后的 JSON
  return { response, body: parsed };
}

/**
 * 代理请求错误，附带 HTTP 状态。
 */
export class ProxyRequestError extends Error {
  /**
   * @param message - 错误说明
   * @param status - HTTP 状态，0 表示网络层失败
   */
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ProxyRequestError";
  }
}

/**
 * 从代理 JSON 中读取 error 字段。
 *
 * @param body - 响应 JSON
 * @returns 错误文本
 */
export function readProxyError(body: unknown): string | undefined {
  const record = asRecord(body);
  if (!record) {
    return undefined;
  }
  return typeof record.error === "string" && record.error.trim() ? record.error : undefined;
}

/**
 * 收窄普通对象。
 *
 * @param value - 任意值
 * @returns 对象或 null
 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

/**
 * 判断是否为可序列化对象。
 *
 * @param value - 任意值
 * @returns 是否为对象
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * fetch 异常转文本。
 *
 * @param error - 捕获值
 * @returns 说明
 */
function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return "等待本地代理超时";
    }
    return error.message;
  }
  return "网络请求失败";
}

/**
 * 解析响应 JSON。
 *
 * @param response - fetch 响应
 * @returns JSON 或带 error 的占位对象
 */
async function readResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      // 解析响应 JSON
      return await response.json();
      // 解析失败，返回带 error 的占位对象
    } catch {
      return { error: "本地代理返回了无法解析的 JSON" };
    }
  }
  const text = await response.text();
  return { error: text.replace(/\s+/g, " ").trim().slice(0, 300) || response.statusText };
}