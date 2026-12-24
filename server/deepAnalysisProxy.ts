/**
 * deep-analysis SDK 的同源服务端代理。
 *
 * 生产形态下 Nginx 把 /api/* 转到本服务，而 SDK 的 runAll / nextStep 属于
 * agent-platform（18080）。这里按原路径与 query 透传，SSE 响应逐块转发，
 * 浏览器只需把 baseUrl 设为 location.origin，无需任何跨域配置。
 */
import type { Express, Request, Response } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { BusinessAccess } from "./businessSession.js";
import { businessServiceHeaders, runIdentifier, type registerBusinessRuns } from "./businessRuns.js";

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
export function registerDeepAnalysisProxy(
  app: Express,
  access?: BusinessAccess,
  runs?: ReturnType<typeof registerBusinessRuns>,
): void {
  const handler = async (req: Request, res: Response): Promise<void> => {
    const session = access?.enabled ? access.authorize(req, res) : undefined;
    if (access?.enabled && !session) return;
    const base = session ? session.config.upstream.replace(/\/+$/, "") : upstreamBase();
    if (!base) {
      res.status(503).json({ error: "未配置 DEEP_ANALYSIS_PROXY_TARGET / HARNESS_BASE_URL" });
      return;
    }
    const isRead = req.method === "GET" || req.method === "HEAD";
    const headers = session ? businessServiceHeaders(session.identity, session.config.serviceToken) : new Headers();
    const expected = new AbortController();
    res.on("close", () => expected.abort());
    try {
      const incoming = new URL(req.originalUrl, "http://proxy.invalid");
      const create = req.method === "POST" && req.path === "/api/deep-analysis/runs";
      let data = req.body;
      if (session) {
        const readPath = /^\/api\/deep-analysis\/(bootstrap|preset|presets|steps)$/.test(req.path);
        const runPath = req.path.match(/^\/api\/deep-analysis\/runs\/([A-Za-z0-9_-]{1,160})(.*)$/);
        const suffix = runPath?.[2];
        const readRun = isRead && runPath && ["", "/result", "/outputs"].includes(suffix ?? "");
        const writeRun = req.method === "POST" && runPath && (["/run-all", "/cancel"].includes(suffix ?? "")
          || /^\/steps\/[A-Za-z0-9_.-]+\/(run|retry)$/.test(suffix ?? ""));
        if (!(isRead && readPath) && !create && !readRun && !writeRun) { res.sendStatus(404); return; }
        if ((create || writeRun) && !session.identity.permissions.includes("execute")) { res.sendStatus(403); return; }
        if (runPath && !runs?.owns(session.identity, runPath[1])) { res.sendStatus(404); return; }
        const queryKeys = req.path.endsWith("/preset") ? ["id"] : suffix === "/outputs" ? ["prefix"]
          : writeRun ? ["concurrency", "force", "mode"] : [];
        for (const key of new Set(incoming.searchParams.keys())) {
          if (!queryKeys.includes(key)) incoming.searchParams.delete(key);
        }
        if (create && (!Array.isArray(req.body?.anomalies) || typeof req.body?.case_name !== "string")) {
          res.status(400).json({ error: "批次输入格式无效" });
          return;
        }
        data = create ? { anomalies: req.body.anomalies, case_name: req.body.case_name }
          : Object.fromEntries(["concurrency", "force", "mode", "stop_on_partial", "retry_partial"]
            .filter(key => Object.hasOwn(req.body ?? {}, key)).map(key => [key, req.body[key]]));
      }
      const body = isRead ? undefined : JSON.stringify(data ?? {});
      if (body) headers.set("Content-Type", "application/json");
      if (req.headers.accept) headers.set("Accept", req.headers.accept);
      const upstream = await fetch(`${base}${req.path}${incoming.search}`, {
        method: req.method,
        headers,
        body,
        redirect: "error",
        signal: session ? AbortSignal.any([expected.signal, session.controller.signal]) : expected.signal,
      });
      if (session && create && upstream.ok) {
        const result = await upstream.json() as { run_id?: unknown };
        runs?.create(session.identity, runIdentifier.parse(result.run_id));
        res.set("Cache-Control", "no-store").status(upstream.status).json(result);
        return;
      }
      if (session && req.method === "GET" && req.path === "/api/deep-analysis/bootstrap" && upstream.ok) {
        const result = await upstream.json() as Record<string, unknown>;
        const { service, api_prefix, health, presets, steps, contract } = result;
        // The authenticated workspace restores runs from the platform's owner-scoped index.
        res.set("Cache-Control", "no-store").json({ service, api_prefix, health, presets, steps, contract, runs: [] });
        return;
      }
      res.status(upstream.status);
      upstream.headers.forEach((value, key) => {
        if (!SKIP_HEADERS.has(key.toLowerCase()) && !["set-cookie", "location", "access-control-allow-origin"].includes(key)) {
          res.setHeader(key, value);
        }
      });
      res.setHeader("X-Accel-Buffering", "no");
      res.setHeader("Cache-Control", "no-store, no-transform");
      if (!upstream.body) {
        res.end();
        return;
      }
      await pipeline(Readable.fromWeb(upstream.body as unknown as NodeReadableStream<Uint8Array>), res);
    } catch (cause) {
      if (res.destroyed) return;
      if (res.headersSent) {
        res.end();
        return;
      }
      res.status(502).json({
        error: !session && cause instanceof Error ? cause.message : "deep-analysis 上游请求失败",
      });
    }
  };
  app.all("/api/deep-analysis/*", handler);
  app.all("/api/health", handler);
}
