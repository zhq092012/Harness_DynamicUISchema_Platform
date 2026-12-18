/**
 * deep-analysis SDK 的同源服务端代理。
 *
 * 生产形态下 Nginx 把 /api/* 转到本服务，而 SDK 的 runAll / nextStep 属于
 * agent-platform（18080）。这里按原路径与 query 透传，SSE 响应逐块转发，
 * 浏览器只需把 baseUrl 设为 location.origin，无需任何跨域配置。
 */
import type { Express, Request, Response } from "express";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

/** 上游地址；优先专用变量，其次 Harness 上游。 */
function upstreamBase(): string {
  const raw = process.env.DEEP_ANALYSIS_PROXY_TARGET || process.env.HARNESS_BASE_URL || "";
  return raw.replace(/\/+$/, "");
}

const SKIP_HEADERS = new Set([
  "connection", "content-length", "transfer-encoding", "content-encoding", "keep-alive",
  "proxy-connection", "upgrade",
]);

/**
 * 注册 /api/deep-analysis/* 与 /api/health 的透传路由。
 *
 * @param app - Express 应用
 */
export function registerDeepAnalysisProxy(app: Express): void {
  const handler = async (req: Request, res: Response): Promise<void> => {
    const base = upstreamBase();
    if (!base) {
      res.status(503).json({ error: "未配置 DEEP_ANALYSIS_PROXY_TARGET / HARNESS_BASE_URL" });
      return;
    }
    const queryIndex = req.originalUrl.indexOf("?");
    const query = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : "";
    const target = `${base}${req.path}${query}`;
    const isRead = req.method === "GET" || req.method === "HEAD";
    const body = isRead ? undefined : JSON.stringify(req.body ?? {});
    const headers: Record<string, string> = {};
    if (body) headers["Content-Type"] = "application/json";
    if (req.headers.accept) headers["Accept"] = req.headers.accept;
    if (req.headers["x-requested-with"]) headers["X-Requested-With"] = String(req.headers["x-requested-with"]);
    try {
      const upstream = await fetch(target, {
        method: req.method,
        headers,
        body,
        signal: (req as unknown as { signal?: AbortSignal }).signal,
      });
      res.status(upstream.status);
      upstream.headers.forEach((value, key) => {
        if (!SKIP_HEADERS.has(key.toLowerCase())) res.setHeader(key, value);
      });
      res.setHeader("X-Accel-Buffering", "no");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>).pipe(res);
    } catch (cause) {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.status(502).json({
        error: cause instanceof Error ? cause.message : "deep-analysis 上游请求失败",
      });
    }
  };
  app.all("/api/deep-analysis/*", handler);
  app.all("/api/health", handler);
}
