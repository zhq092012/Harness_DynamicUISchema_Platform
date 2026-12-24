/**
 * 云图跳转落地校验与输入异常信息装配。
 *
 * 仅在已登录云图业务会话后提供；校验并解析跳转参数，将 anomalyIds 转换为
 * 深度分析可用的异常输入列表。异常详情由云图异常详情接口提供，接口尚未就绪时
 * 返回 ID 占位并明确标注 detailStatus=unconfigured，方便后续无缝接入。
 */
import type { Express } from "express";
import {
  parseCloudMapHandoff,
  type CloudMapHandoffAnomaly,
  type CloudMapHandoffClaims,
  type CloudMapHandoffParams,
  type CloudMapHandoffPayload,
} from "../shared/cloudmapHandoff.ts";
import { businessServiceHeaders } from "./businessRuns.js";
import type { BusinessAccess, BusinessIdentity, BusinessSystem } from "./businessSession.js";

function placeholderAnomalies(ids: string[]): CloudMapHandoffAnomaly[] {
  return ids.map(id => ({ id, source: "云图", time: "", object: "", desc: "" }));
}

function normalizeAnomalyItem(raw: unknown, index: number): CloudMapHandoffAnomaly | null {
  if (typeof raw === "string") {
    const id = raw.trim();
    return id ? { id, source: "云图", time: "", object: "", desc: "" } : null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const id = String(item.id ?? item._id ?? item.anomalyId ?? "").trim();
  if (!id) return null;
  const text = (value: unknown) => typeof value === "string" ? value.trim() : value == null ? "" : String(value);
  return {
    id,
    source: text(item.source ?? item.sourceType ?? item.channel) || "云图",
    time: text(item.time ?? item.window ?? item.eventTime ?? item.timestamp),
    object: text(item.object ?? item.name ?? item.title ?? item.region) || `异常 ${index + 1}`,
    desc: text(item.desc ?? item.description ?? item.summary ?? item.content),
  };
}

function extractAnomalyArray(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    for (const key of ["anomalies", "data", "list", "records", "items", "results"]) {
      const value = record[key];
      if (Array.isArray(value)) return value;
      if (value && typeof value === "object" && Array.isArray((value as Record<string, unknown>).anomalies)) {
        return (value as Record<string, unknown>).anomalies as unknown[];
      }
    }
  }
  return [];
}

async function fetchAnomalyDetails(
  config: BusinessSystem,
  identity: BusinessIdentity,
  params: CloudMapHandoffParams,
): Promise<{ status: "ready" | "partial" | "unconfigured"; anomalies: CloudMapHandoffAnomaly[]; warning?: string }> {
  const urlTemplate = config.anomalyUrl;
  if (!urlTemplate) {
    return {
      status: "unconfigured",
      anomalies: placeholderAnomalies(params.anomalyIds),
      warning: "云图异常详情接口尚未接入，当前仅显示异常 ID",
    };
  }
  const joined = params.anomalyIds.join(",");
  const useGet = urlTemplate.includes("{ids}");
  const target = new URL(useGet ? urlTemplate.replace(/\{ids\}/g, encodeURIComponent(joined)) : urlTemplate);
  const bearer = config.anomalyAuth === "handoff" && params.token ? params.token : config.serviceToken;
  const headers = businessServiceHeaders(identity, bearer);
  headers.set("X-Handoff-User", encodeURIComponent(params.userId));
  headers.set("X-Handoff-Token", params.token);
  try {
    const response = await fetch(target, {
      method: useGet ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers,
      body: useGet ? undefined : JSON.stringify({
        ids: params.anomalyIds,
        anomalyIds: params.anomalyIds,
        userId: params.userId,
        username: params.username,
        systemId: identity.systemId,
        subjectId: identity.subjectId,
        businessScopeId: identity.businessScopeId,
      }),
    });
    if (!response.ok) throw new Error(`Anomaly detail upstream responded ${response.status}`);
    const items = extractAnomalyArray(await response.json())
      .map(normalizeAnomalyItem)
      .filter((item): item is CloudMapHandoffAnomaly => item !== null);
    const byId = new Map(items.map(item => [item.id, item]));
    const anomalies = params.anomalyIds.map(id => byId.get(id)
      ?? { id, source: "云图", time: "", object: "", desc: "" });
    const missing = anomalies.filter(item => !item.desc && !item.object).length;
    return {
      status: missing ? "partial" : "ready",
      anomalies,
      warning: missing ? `云图异常详情接口未返回 ${missing} 条异常的完整信息` : undefined,
    };
  } catch {
    return {
      status: "partial",
      anomalies: placeholderAnomalies(params.anomalyIds),
      warning: "云图异常详情接口暂不可用，当前仅显示异常 ID",
    };
  }
}

function pickClaims(claims: CloudMapHandoffClaims | null): CloudMapHandoffClaims | null {
  if (!claims) return null;
  return {
    ...(typeof claims.sub === "string" ? { sub: claims.sub } : {}),
    ...(typeof claims.username === "string" ? { username: claims.username } : {}),
    ...(Array.isArray(claims.roles) ? { roles: claims.roles.filter((role): role is string => typeof role === "string") } : {}),
    ...(typeof claims.iat === "number" ? { iat: claims.iat } : {}),
    ...(typeof claims.exp === "number" ? { exp: claims.exp } : {}),
  };
}

export function registerCloudMapHandoffRoutes(app: Express, access: BusinessAccess): void {
  app.all("/api/business/handoff", async (req, res) => {
    if (req.method !== "GET" && req.method !== "POST") { res.sendStatus(405); return; }
    res.set("Cache-Control", "no-store");
    if (!access.enabled || !access.cloudmapSystemId) {
      res.status(403).json({ error: "当前部署未配置云图业务系统" });
      return;
    }
    const session = access.authorize(req, res);
    if (!session) return;
    if (session.identity.systemId !== access.cloudmapSystemId) {
      res.status(403).json({ error: "当前不是云图系统登录，请退出并使用云图账号登录" });
      return;
    }
    const input = req.method === "POST" ? req.body ?? {} : req.query;
    const parsed = parseCloudMapHandoff(req.method === "POST" && session.cloudmapToken
      ? { ...input, token: input.token || session.cloudmapToken } : input, {
      expectedSystemId: access.cloudmapSystemId,
    });
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const config = access.getSystem(session.identity.systemId);
    if (!config) {
      res.status(403).json({ error: "云图系统配置不存在" });
      return;
    }
    const { identity } = session;
    const details = await fetchAnomalyDetails(config, identity, {
      ...parsed.params, userId: identity.subjectId, username: identity.subjectId,
      token: session.cloudmapToken ?? parsed.params.token,
    });
    const payload: CloudMapHandoffPayload = {
      anomalyIds: parsed.params.anomalyIds,
      userId: identity.subjectId,
      username: identity.subjectId,
      systemId: identity.systemId,
      subjectId: identity.subjectId,
      businessScopeId: identity.businessScopeId,
      permissions: identity.permissions,
      claims: session.cloudmapToken ? null : pickClaims(parsed.claims),
      warnings: [...parsed.warnings, ...(details.warning ? [details.warning] : [])],
      detailStatus: details.status,
      anomalies: details.anomalies,
    };
    res.json(payload);
  });
}
