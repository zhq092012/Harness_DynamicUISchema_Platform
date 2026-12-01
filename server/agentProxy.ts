import type { Express, Request, Response } from "express";
import { isHarnessConversationId } from "../src/agent/conversationId.js";
import {
  extractUiSchemaText,
  readHarnessDiagnostics,
  type AgentTurnMetadata,
} from "../src/agent/extractUiSchemaText.js";

/** Harness 工具调用可能较慢，默认等待 3 分钟。可用 HARNESS_CHAT_TIMEOUT_MS 覆盖。 */
const DEFAULT_CHAT_TIMEOUT_MS = 180_000;

/** 归属校验只做一次 GET，使用更短的超时。 */
const OWNERSHIP_TIMEOUT_MS = 15_000;

/**
 * 前端发给本地代理的请求体。
 * currentSchema 可以出现在这里，但不会写入 Harness 请求。
 */
interface AgentChatBody {
  /** 用户自然语言，映射为 goal */
  message?: unknown;
  /** 真实 Harness 会话 ID */
  conversationId?: unknown;
  /** 仅本地保留的当前 Schema */
  currentSchema?: unknown;
}

/**
 * 已通过 GET 归属校验的会话。进程内记录，重启后需要重新校验。
 */
interface OwnedConversation {
  /** 与 Harness 资源 id 一致的会话 ID */
  conversationId: string;
  /** 完成 GET 校验的时间 */
  verifiedAt: string;
}

/** 本进程已确认 id 与资源一致的会话 */
const ownedConversations = new Map<string, OwnedConversation>();

/**
 * 注册 Harness 反向代理。浏览器只访问本路由，上游地址来自 HARNESS_BASE_URL。
 *
 * @param app - Express 应用
 */
export function registerAgentProxy(app: Express): void {
  app.post("/api/harness/agent/chat", async (req: Request, res: Response) => {
    const baseUrl = resolveHarnessBaseUrl();
    if (!baseUrl.ok) {
      res.status(503).json({
        error: baseUrl.error,
        currentSchemaForwarded: false,
      });
      return;
    }

    const body = (req.body ?? {}) as AgentChatBody;
    const conversationId = body.conversationId;
    if (!isHarnessConversationId(conversationId)) {
      res.status(400).json({
        error: "conversationId 需要是已存在的 Harness 会话 ID",
        currentSchemaForwarded: false,
      });
      return;
    }

    const allowlist = readAllowedConversationIds();
    if (allowlist && !allowlist.has(conversationId)) {
      res.status(403).json({
        conversationId,
        error: "conversationId 不在服务端允许的会话列表中",
        currentSchemaForwarded: false,
      });
      return;
    }

    if (typeof body.message !== "string" || !body.message.trim()) {
      res.status(400).json({
        conversationId,
        error: "message 不能为空",
        currentSchemaForwarded: false,
      });
      return;
    }

    const owned = await verifyConversationOwnership(baseUrl.base, conversationId);
    if (!owned.ok) {
      res.status(owned.status).json({
        conversationId,
        error: owned.error,
        currentSchemaForwarded: false,
      });
      return;
    }

    const chatUrl = `${baseUrl.base}/api/conversations/${encodeURIComponent(conversationId)}/chat`;
    console.log(
      `[agent-proxy] chat conversation=${conversationId} currentSchemaForwarded=false goalLength=${body.message.trim().length}`,
    );

    let upstream: globalThis.Response;
    try {
      upstream = await fetch(chatUrl, {
        method: "POST",
        headers: harnessHeaders(),
        body: JSON.stringify({ goal: body.message }),
        signal: AbortSignal.timeout(chatTimeoutMs()),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      res.status(timedOut ? 504 : 502).json({
        conversationId,
        error: timedOut ? "请求 Harness 超时" : `转发 Harness 失败: ${safeErrorText(error)}`,
        currentSchemaForwarded: false,
      });
      return;
    }

    const parsed = await readUpstreamJson(upstream);
    if (!parsed.ok) {
      res.status(502).json({
        conversationId,
        error: parsed.error,
        currentSchemaForwarded: false,
      });
      return;
    }

    if (!upstream.ok) {
      const metadata = readHarnessDiagnostics(parsed.body);
      res.status(normalizeUpstreamStatus(upstream.status)).json({
        conversationId,
        status: readStatus(parsed.body),
        error: readUpstreamError(parsed.body) ?? `Harness HTTP ${upstream.status}`,
        metadata,
        currentSchemaForwarded: false,
      });
      return;
    }

    const extracted = extractUiSchemaText(parsed.body);
    if (!extracted.ok) {
      res.status(422).json({
        conversationId,
        status: extracted.status,
        error: extracted.error,
        metadata: extracted.metadata,
        currentSchemaForwarded: false,
      });
      return;
    }

    const componentTypes = readComponentTypes(extracted.uiSchema);
    console.log(
      `[agent-proxy] done conversation=${conversationId} steps=${extracted.metadata.steps ?? "-"} toolCalls=${extracted.metadata.toolCalls ?? "-"} elapsed=${extracted.metadata.elapsed ?? "-"} components=${componentTypes.join(",") || "-"}`,
    );

    res.status(200).json({
      conversationId,
      message: "页面生成完成",
      uiSchema: extracted.uiSchema,
      status: "done",
      metadata: extracted.metadata,
      currentSchemaForwarded: false,
    });
  });
}

/**
 * 解析 HARNESS_BASE_URL。只接受不带凭证、查询和片段的 http(s) 地址。
 *
 * @returns 去掉末尾斜杠的基址，或配置错误
 */
function resolveHarnessBaseUrl(): { ok: true; base: string } | { ok: false; error: string } {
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
 * 读取可选会话白名单。未配置时返回 null，表示仍须通过 GET 归属校验。
 *
 * @returns 允许的会话 ID；未配置时为 null
 */
function readAllowedConversationIds(): Set<string> | null {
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
 * 组装上游请求头。HARNESS_AUTHORIZATION 只放在服务端，不回传给浏览器。
 *
 * @returns fetch headers
 */
function harnessHeaders(): Record<string, string> {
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
 * 读取聊天超时。非法配置回退到默认值。
 *
 * @returns 超时毫秒数
 */
function chatTimeoutMs(): number {
  const parsed = Number(process.env.HARNESS_CHAT_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed < 5_000 || parsed > 600_000) {
    return DEFAULT_CHAT_TIMEOUT_MS;
  }
  return parsed;
}

/**
 * 用已确认的 GET /api/conversations/{conversationId} 核对资源 id。
 * id 不一致、会话不存在或上游拒绝访问时，不继续调用 chat。
 *
 * @param baseUrl - Harness 基址
 * @param conversationId - 调用方声明的会话 ID
 * @returns 校验通过或可返回给前端的错误
 */
async function verifyConversationOwnership(
  baseUrl: string,
  conversationId: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const url = `${baseUrl}/api/conversations/${encodeURIComponent(conversationId)}`;
  let upstream: globalThis.Response;
  try {
    upstream = await fetch(url, {
      method: "GET",
      headers: harnessHeaders(),
      signal: AbortSignal.timeout(OWNERSHIP_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return {
      ok: false,
      status: timedOut ? 504 : 502,
      error: timedOut ? "校验 Harness 会话超时" : `校验 Harness 会话失败: ${safeErrorText(error)}`,
    };
  }

  if (upstream.status === 404) {
    return { ok: false, status: 404, error: "Harness 中不存在该 conversationId" };
  }
  if (upstream.status === 401 || upstream.status === 403) {
    return { ok: false, status: upstream.status, error: "Harness 拒绝访问该会话" };
  }
  if (!upstream.ok) {
    return { ok: false, status: normalizeUpstreamStatus(upstream.status), error: `校验会话失败: HTTP ${upstream.status}` };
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

  ownedConversations.set(conversationId, {
    conversationId,
    verifiedAt: new Date().toISOString(),
  });
  return { ok: true };
}

/**
 * 读取上游正文并解析 JSON。
 *
 * @param upstream - Harness 响应
 * @returns JSON 值，或安全截断后的错误说明
 */
async function readUpstreamJson(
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
 * 把上游状态码收成可用的 4xx/5xx。
 *
 * @param status - 上游状态码
 * @returns 400–599 中的状态码
 */
function normalizeUpstreamStatus(status: number): number {
  if (status >= 400 && status <= 599) {
    return status;
  }
  return 502;
}

/**
 * 读取对象上的 status 字符串。
 *
 * @param body - 上游 JSON
 * @returns status；没有时返回 undefined
 */
function readStatus(body: unknown): string | undefined {
  const record = asRecord(body);
  return record && typeof record.status === "string" ? record.status : undefined;
}

/**
 * 读取上游 error，并在文本里出现凭证样式时改成笼统说明。
 *
 * @param body - 上游 JSON
 * @returns 可返回给浏览器的错误文本
 */
function readUpstreamError(body: unknown): string | undefined {
  const record = asRecord(body);
  if (!record) {
    return undefined;
  }
  const metadata: AgentTurnMetadata | undefined = readHarnessDiagnostics(body);
  void metadata;
  if (typeof record.error === "string" && record.error.trim()) {
    return safeSnippet(record.error);
  }
  return undefined;
}

/**
 * 从已解析 Schema 中取出组件 type，只用于服务端日志。
 *
 * @param uiSchema - final_answer 解析后的对象
 * @returns 组件 type 列表
 */
function readComponentTypes(uiSchema: Record<string, unknown>): string[] {
  if (!Array.isArray(uiSchema.components)) {
    return [];
  }
  return uiSchema.components
    .map((component) => {
      if (component && typeof component === "object" && "type" in component) {
        const type = (component as { type?: unknown }).type;
        return typeof type === "string" ? type : "";
      }
      return "";
    })
    .filter((type) => type.length > 0);
}

/**
 * 收窄普通对象。
 *
 * @param value - 任意 JSON
 * @returns 对象或 null
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

/**
 * 异常文本。不拼接请求头。
 *
 * @param error - 捕获到的异常
 * @returns 短文本
 */
function safeErrorText(error: unknown): string {
  if (error instanceof Error) {
    return safeSnippet(error.message);
  }
  return "上游请求失败";
}

/**
 * 压缩并截断文本。出现凭证样式时不把原文返回给浏览器。
 *
 * @param text - 原始文本
 * @returns 最多 300 字的安全片段
 */
function safeSnippet(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim().slice(0, 300);
  if (/bearer\s+\S+/i.test(compact) || /authorization/i.test(compact)) {
    return "响应内容已省略";
  }
  return compact || "上游请求失败";
}
