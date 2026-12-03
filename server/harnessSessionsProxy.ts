import type { Express, Request, Response } from "express";
import { isHarnessSessionId } from "../src/agent/harnessSessionId.js";
import {
  asRecord,
  fetchHarness,
  normalizeUpstreamStatus,
  readUpstreamError,
  readUpstreamJson,
  resolveHarnessBaseUrl,
} from "./harnessUpstream.js";

/** 允许从浏览器透传到上游的列表查询参数 */
const SESSION_LIST_QUERY_KEYS = ["limit", "offset", "conversation_id", "agent_id"] as const;

/**
 * 读取 Sessions API 路径前缀（相对 Harness 基址）。
 *
 * @returns 以 `/` 开头的路径，默认 `/api/sessions`
 */
export function readHarnessSessionsPath(): string {
  const raw = process.env.HARNESS_SESSIONS_PATH?.trim() || "/api/sessions";
  if (!raw.startsWith("/")) {
    return `/${raw}`;
  }
  return raw.replace(/\/$/, "") || "/api/sessions";
}

/**
 * Sessions 列表/详情超时（响应体可能较大）。
 *
 * @returns 毫秒数，默认 60_000
 */
export function harnessSessionsTimeoutMs(): number {
  const parsed = Number(process.env.HARNESS_SESSIONS_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed < 5_000 || parsed > 600_000) {
    return 60_000;
  }
  return parsed;
}

/**
 * 注册 Harness Sessions 只读代理，便于拉取完整运行 trace。
 *
 * @param app - Express 应用
 */
export function registerHarnessSessionsProxy(app: Express): void {
  app.get("/api/harness/sessions", handleListSessions);
  app.get("/api/harness/sessions/:sessionId", handleGetSession);
}

/**
 * GET /api/sessions 代理：平台侧独立 Agent 任务列表。
 * 对话建站路径的完整 trace 通常在 GET /api/conversations/{id} 的 messages[].meta.trace。
 */
async function handleListSessions(req: Request, res: Response): Promise<void> {
  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error, sessions: [] });
    return;
  }

  const path = readHarnessSessionsPath();
  const qs = new URLSearchParams();
  for (const key of SESSION_LIST_QUERY_KEYS) {
    const raw = req.query[key];
    if (typeof raw === "string" && raw.trim()) {
      qs.set(key, raw.trim());
    }
  }
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  const url = `${baseUrl.base}${path}${suffix}`;

  const fetched = await fetchHarness(url, {
    method: "GET",
    timeoutMs: harnessSessionsTimeoutMs(),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error, sessions: [] });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error, sessions: [] });
    return;
  }

  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
      sessions: [],
    });
    return;
  }

  const sessions = Array.isArray(parsed.body) ? parsed.body : [];
  res.status(200).json({ success: true, sessions });
}

/**
 * GET /api/sessions/{id} 代理：单条完整运行日志（含 trace、result）。
 */
async function handleGetSession(req: Request, res: Response): Promise<void> {
  const sessionId = req.params.sessionId;
  if (!isHarnessSessionId(sessionId)) {
    res.status(400).json({ success: false, error: "sessionId 格式无效" });
    return;
  }

  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error });
    return;
  }

  const path = readHarnessSessionsPath();
  const url = `${baseUrl.base}${path}/${encodeURIComponent(sessionId)}`;
  const fetched = await fetchHarness(url, {
    method: "GET",
    timeoutMs: harnessSessionsTimeoutMs(),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error });
    return;
  }

  if (fetched.response.status === 404) {
    res.status(404).json({ success: false, error: "Harness 中不存在该 session" });
    return;
  }

  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
    });
    return;
  }

  const record = asRecord(parsed.body);
  const remoteId = record && typeof record.id === "string" ? record.id : undefined;
  if (remoteId !== sessionId) {
    res.status(502).json({ success: false, error: "Harness 返回的 session id 与请求不一致" });
    return;
  }

  res.status(200).json({ success: true, session: parsed.body });
}