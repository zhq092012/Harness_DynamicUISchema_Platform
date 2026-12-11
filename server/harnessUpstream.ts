import { isHarnessConversationId } from "../src/agent/conversationId.js";

/** 归属校验与列表请求的默认超时。 */
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;

/** Agent 聊天默认超时。 */
export const DEFAULT_CHAT_TIMEOUT_MS = 180_000;

/**
 * 读取 HARNESS_BASE_URL 并返回可拼接 API 的基址。
 *
 * @returns 规范化基址或配置错误
 */
export function resolveHarnessBaseUrl(): { ok: true; base: string } | { ok: false; error: string } {
  const raw = process.env.HARNESS_BASE_URL?.trim();
  if (!raw) {
    return { ok: false, error: "HARNESS_BASE_URL 未配置" };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "HARNESS_BASE_URL 不是合法 URL" };
  }

  if (url.username || url.password || url.search || url.hash) {
    return { ok: false, error: "HARNESS_BASE_URL 只能是源站地址，不能包含凭证、查询或片段" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, error: "HARNESS_BASE_URL 仅支持 http 或 https" };
  }

  const pathname = url.pathname.replace(/\/$/, "");
  return { ok: true, base: `${url.origin}${pathname}` };
}

/**
 * 读取服务端配置的默认 Agent ID。
 *
 * @returns agent_id；未配置时返回 undefined
 */
export function readHarnessAgentId(): string | undefined {
  const raw = process.env.HARNESS_AGENT_ID?.trim();
  return raw || undefined;
}

/**
 * 读取云图业务调度 Agent。只存在于服务端环境变量。
 *
 * @returns agent_id；未配置时返回 undefined
 */
export function readCloudMapHarnessAgentId(): string | undefined {
  const raw = process.env.CLOUDMAP_HARNESS_AGENT_ID?.trim();
  return raw || undefined;
}

/**
 * 组装访问 Harness 的请求头，不把凭证回传给浏览器。
 *
 * @returns fetch headers
 */
export function harnessHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const authorization = process.env.HARNESS_AUTHORIZATION?.trim();
  if (authorization) {
    headers.Authorization = /^bearer\s+/i.test(authorization) ? authorization : `Bearer ${authorization}`;
  }
  return headers;
}

/**
 * 聊天请求超时毫秒数。
 *
 * @returns 合法配置或默认值
 */
export function chatTimeoutMs(): number {
  const parsed = Number(process.env.HARNESS_CHAT_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed < 5_000 || parsed > 600_000) {
    return DEFAULT_CHAT_TIMEOUT_MS;
  }
  return parsed;
}

/**
 * 通用上游 GET/POST。
 *
 * @param url - 完整 URL
 * @param init - fetch 选项
 * @returns Response 或可展示的错误
 */
export async function fetchHarness(
  url: string,
  init: RequestInit & { timeoutMs?: number },
): Promise<{ ok: true; response: globalThis.Response } | { ok: false; status: number; error: string }> {
  const timeoutMs = init.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  try {
    const response = await fetch(url, {
      ...init,
      headers: { ...harnessHeaders(), ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { ok: true, response };
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      status: timedOut ? 504 : 502,
      error: timedOut ? "请求 Harness 超时" : `转发 Harness 失败: ${safeErrorText(error)}`,
    };
  }
}

/**
 * 解析上游 JSON 正文。
 *
 * @param upstream - Harness 响应
 * @returns JSON 或错误说明
 */
export async function readUpstreamJson(
  upstream: globalThis.Response,
): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
  const text = await upstream.text();
  if (!text.trim()) {
    return { ok: false, error: "Harness 响应体为空" };
  }
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: `Harness 响应不是 JSON: ${safeSnippet(text)}` };
  }
}

/**
 * 把上游 HTTP 状态收成 4xx/5xx。
 *
 * @param status - 上游状态码
 * @returns 可用状态码
 */
export function normalizeUpstreamStatus(status: number): number {
  if (status >= 400 && status <= 599) {
    return status;
  }
  return 502;
}

/**
 * 校验 conversationId 格式；不猜测 Harness 侧是否存在。
 *
 * @param conversationId - 路径参数
 * @returns 非法时返回 400 说明
 */
export function requireConversationId(
  conversationId: unknown,
): { ok: true; id: string } | { ok: false; error: string } {
  if (!isHarnessConversationId(conversationId)) {
    return { ok: false, error: "conversationId 格式无效" };
  }
  return { ok: true, id: conversationId };
}

/**
 * 读取可选会话白名单。
 *
 * @returns 允许 ID 集合；未配置时 null
 */
export function readAllowedConversationIds(): Set<string> | null {
  const raw = process.env.HARNESS_ALLOWED_CONVERSATION_IDS?.trim();
  if (!raw) {
    return null;
  }
  const ids = raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => isHarnessConversationId(item));
  return new Set(ids);
}

/**
 * 白名单校验。
 *
 * @param conversationId - 待校验 ID
 * @returns 被拒绝时的错误
 */
export function assertConversationAllowed(conversationId: string): string | undefined {
  const allowlist = readAllowedConversationIds();
  if (allowlist && !allowlist.has(conversationId)) {
    return "conversationId 不在服务端允许的会话列表中";
  }
  return undefined;
}

/**
 * 确认 GET 返回的资源 id 与请求的 conversationId 一致。
 *
 * @param baseUrl - Harness 基址
 * @param conversationId - 请求的会话 ID
 * @returns 校验结果
 */
export async function verifyConversationOwnership(
  baseUrl: string,
  conversationId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const denied = assertConversationAllowed(conversationId);
  if (denied) {
    return { ok: false, status: 403, error: denied };
  }

  const url = `${baseUrl}/api/conversations/${encodeURIComponent(conversationId)}`;
  const fetched = await fetchHarness(url, { method: "GET" });
  if (!fetched.ok) {
    return { ok: false, status: fetched.status, error: fetched.error };
  }

  const upstream = fetched.response;
  if (upstream.status === 404) {
    return { ok: false, status: 404, error: "Harness 中不存在该 conversationId" };
  }
  if (upstream.status === 401 || upstream.status === 403) {
    return { ok: false, status: upstream.status, error: "Harness 拒绝访问该会话" };
  }
  if (!upstream.ok) {
    return {
      ok: false,
      status: normalizeUpstreamStatus(upstream.status),
      error: `校验会话失败: HTTP ${upstream.status}`,
    };
  }

  const parsed = await readUpstreamJson(upstream);
  if (!parsed.ok) {
    return { ok: false, status: 502, error: parsed.error };
  }

  const record = asRecord(parsed.body);
  const remoteId = record && typeof record.id === "string" ? record.id : undefined;
  if (remoteId !== conversationId) {
    return { ok: false, status: 403, error: "Harness 会话资源 id 与请求的 conversationId 不一致" };
  }

  return { ok: true };
}

/**
 * 收窄为普通对象。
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
 * 读取上游 error 字段。
 *
 * @param body - JSON 正文
 * @returns 安全截断后的错误文本
 */
export function readUpstreamError(body: unknown): string | undefined {
  const record = asRecord(body);
  if (!record || typeof record.error !== "string" || !record.error.trim()) {
    return undefined;
  }
  return safeSnippet(record.error);
}

/**
 * 读取 status 字符串。
 *
 * @param body - JSON 正文
 * @returns status
 */
export function readStatus(body: unknown): string | undefined {
  const record = asRecord(body);
  return record && typeof record.status === "string" ? record.status : undefined;
}

/**
 * 异常转短文本。
 *
 * @param error - 捕获的异常
 * @returns 文本
 */
export function safeErrorText(error: unknown): string {
  if (error instanceof Error) {
    return safeSnippet(error.message);
  }
  return "上游请求失败";
}

/**
 * 压缩文本，避免向浏览器泄露凭证样式内容。
 *
 * @param text - 原始文本
 * @returns 最多 300 字
 */
export function safeSnippet(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim().slice(0, 300);
  if (/bearer\s+\S+/i.test(compact) || /authorization/i.test(compact)) {
    return "响应内容已省略";
  }
  return compact || "上游请求失败";
}