import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import type { Express, Request, Response } from "express";
import * as oidc from "openid-client";
import { z } from "zod";
import { buildCloudMapHandoffSearch, parseCloudMapHandoff } from "../shared/cloudmapHandoff.ts";

const httpsUrl = z.url().refine(value => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password && !url.hash;
});
const serviceUrl = z.url().refine(value => {
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.hash;
});
const systemKey = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const scopeId = z.string().trim().min(1).max(160);
const permissionEnum = z.enum(["view", "execute", "ask", "ontology"]);
const permissions = z.array(permissionEnum).max(16);
const system = z.object({
  label: z.string().min(1),
  upstream: serviceUrl,
  serviceToken: z.string().min(1),
  chatUrl: serviceUrl.optional(),
  ontologyUrl: serviceUrl.optional(),
  /** 云图异常详情接口；配置后跳转异常 ID 会换取完整异常信息。 */
  anomalyUrl: serviceUrl.optional(),
  /** handoff 表示调用异常详情接口时使用跳转令牌作为 Bearer。 */
  anomalyAuth: z.literal("handoff").optional(),
  tokenVerifyUrl: httpsUrl.optional(),
  login: z.discriminatedUnion("type", [
    z.object({ type: z.literal("oidc"), issuer: httpsUrl, clientId: z.string().min(1), clientSecret: z.string().min(1) }),
    z.object({ type: z.literal("handoff"), loginUrl: httpsUrl, redeemUrl: httpsUrl, clientSecret: z.string().min(1) }),
    z.object({
      type: z.literal("password"), loginUrl: serviceUrl, businessScopeId: scopeId.optional(),
      rolePermissions: z.record(z.string(), permissions).default({}),
    }),
  ]),
});
const grants = z.object({
  systemId: systemKey,
  businessScopeId: scopeId,
  permissions,
});
const credentials = z.object({ username: z.string().trim().min(1).max(255), password: z.string().min(1).max(1024) });
const userId = z.string().trim().min(1).max(255);
const upstreamGrants = z.object({
  systemId: systemKey.optional(),
  subjectId: userId.optional(),
  businessScopeId: scopeId.optional(),
  permissions: z.preprocess(value => typeof value === "string" ? value.split(",").map(item => item.trim()) : value,
    permissions.optional()),
  username: userId.optional(),
});
const passwordResult = upstreamGrants.extend({
  token: z.string().min(1), userId, roles: z.array(z.string()).max(64).default([]),
});
const verifiedTokenResult = upstreamGrants.extend({
  systemId: systemKey, subjectId: userId, businessScopeId: scopeId,
}).required({ permissions: true });

export type BusinessSystem = z.infer<typeof system>;
export type BusinessIdentity = z.infer<typeof grants> & { issuer: string; subjectId: string };
type Session = { identity: BusinessIdentity; expiresAt: number; controller: AbortController; debug?: boolean; cloudmapToken?: string };
type Login = {
  systemId: string;
  state: string;
  nonce: string;
  verifier: string;
  expiresAt: number;
  returnSearch: string;
};

const loginCookie = "__Host-harness_login";
const loginTtl = 5 * 60_000;
const sessionTtl = 8 * 60 * 60_000;
const cookie = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

function cookieValue(req: Request, name: string): string {
  const prefix = `${name}=`;
  return req.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith(prefix))?.slice(prefix.length) ?? "";
}

export function registerBusinessSessions(app: Express) {
  const systems = z.record(systemKey, system).parse(JSON.parse(process.env.BUSINESS_SYSTEMS_JSON ?? "{}"));
  const entries = Object.entries(systems);
  const enabled = entries.length > 0 || process.env.BUSINESS_AUTH_REQUIRED === "1";
  const local = process.env.BUSINESS_LOCAL_LOGIN === "1" && process.env.NODE_ENV !== "production";
  const workspaceDemo = local && process.env.BUSINESS_WORKSPACE_DEMO === "1";
  /** 系统最高权限调试账户：本地联调默认 root/root；生产环境必须显式配置 BUSINESS_ROOT_PASSWORD 才启用 */
  const rootUsername = process.env.BUSINESS_ROOT_USERNAME?.trim() || "root";
  const rootPassword = process.env.BUSINESS_ROOT_PASSWORD || (local ? "root" : "");
  const rootEnabled = !workspaceDemo && Boolean(rootPassword) && (local || Boolean(process.env.BUSINESS_ROOT_PASSWORD));
  const configuredOrigin = enabled ? new URL(serviceUrl.parse(process.env.BUSINESS_PUBLIC_ORIGIN)) : undefined;
  if (configuredOrigin && configuredOrigin.protocol !== "https:"
    && !(local && entries.length && entries.every(([, config]) => config.login.type === "password"))) {
    throw new Error("业务登录需要 HTTPS，账号密码本地联调可使用 BUSINESS_LOCAL_LOGIN=1");
  }
  for (const [, config] of entries) {
    if (config.login.type === "password" && new URL(config.login.loginUrl).protocol !== "https:" && !local) {
      throw new Error("账号密码上游需要 HTTPS，HTTP 仅用于本地联调模式");
    }
  }
  const cloudmapSystemId = process.env.BUSINESS_CLOUDMAP_SYSTEM_ID?.trim()
    || (Object.hasOwn(systems, "cloudmap") ? "cloudmap"
      : entries.find(([, config]) => config.label.includes("云图"))?.[0] ?? "");
  const publicOrigin = configuredOrigin?.origin ?? "";
  /** 本地联调时允许同机回环与本机 IPv4 来源（含 0.0.0.0 监听），避免入口地址不一致导致 403 */
  const localHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
  if (local) {
    for (const list of Object.values(networkInterfaces())) {
      for (const net of list ?? []) {
        if (net.family === "IPv4" && !net.internal) localHosts.add(net.address);
      }
    }
  }
  function isAllowedOrigin(origin: string | undefined): boolean {
    if (!origin) return false;
    if (origin === publicOrigin) return true;
    if (!local || !configuredOrigin) return false;
    try {
      const candidate = new URL(origin);
      return candidate.protocol === "http:"
        && candidate.port === configuredOrigin.port
        && localHosts.has(candidate.hostname)
        && (localHosts.has(configuredOrigin.hostname) || configuredOrigin.hostname === "0.0.0.0");
    } catch {
      return false;
    }
  }
  const secure = configuredOrigin?.protocol !== "http:";
  const sessionCookie = workspaceDemo
    ? "harness_cloudmap_demo_session"
    : secure ? "__Host-harness_session" : "harness_local_session";
  const sessionOptions = { ...cookie, secure };
  const sessions = new Map<string, Session>();
  const logins = new Map<string, Login>();
  const clients = new Map<string, Promise<oidc.Configuration>>();
  const attempts = new Map<string, { count: number; expiresAt: number }>();

  const sweep = setInterval(() => {
    for (const [key, limit] of attempts) if (limit.expiresAt <= Date.now()) attempts.delete(key);
    for (const [key, login] of logins) if (login.expiresAt <= Date.now()) logins.delete(key);
    for (const [key, session] of sessions) {
      if (session.expiresAt > Date.now()) continue;
      session.controller.abort();
      sessions.delete(key);
    }
  }, 30_000);
  sweep.unref();

  function getSystem(id: string): BusinessSystem | undefined {
    return Object.hasOwn(systems, id) ? systems[id] : undefined;
  }

  function getSession(req: Request): Session | undefined {
    const session = sessions.get(cookieValue(req, sessionCookie));
    return session && session.expiresAt > Date.now() ? session : undefined;
  }

  function closeSession(req: Request, res: Response) {
    const key = cookieValue(req, sessionCookie);
    sessions.get(key)?.controller.abort();
    sessions.delete(key);
    if (key) res.clearCookie(sessionCookie, sessionOptions);
  }

  function openSession(req: Request, res: Response, identity: BusinessIdentity, ttl = sessionTtl, debug = false, cloudmapToken?: string) {
    const id = randomUUID();
    closeSession(req, res);
    sessions.set(id, { identity, expiresAt: Date.now() + ttl, controller: new AbortController(), debug, cloudmapToken });
    res.cookie(sessionCookie, id, { ...sessionOptions, maxAge: ttl });
  }

  function oidcClient(id: string, config: Extract<BusinessSystem["login"], { type: "oidc" }>) {
    const pending = clients.get(id) ?? oidc.discovery(new URL(config.issuer), config.clientId, config.clientSecret);
    clients.set(id, pending);
    return pending.catch(error => {
      if (clients.get(id) === pending) clients.delete(id);
      throw error;
    });
  }

  app.get("/api/session", (req, res) => {
    const session = getSession(req);
    res.set("Cache-Control", "no-store").json({
      mode: enabled ? "business" : "demo",
      debug: session?.debug === true,
      root: session?.debug === true && session.identity.subjectId === rootUsername,
      system: session ? { id: session.identity.systemId, label: getSystem(session.identity.systemId)?.label } : null,
      permissions: session?.identity.permissions ?? [],
      cloudmapSystemId,
      systems: entries.map(([id, config]) => ({ id, label: config.label, loginType: config.login.type })),
    });
  });

  app.post("/api/auth/:systemId/password", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!enabled || !isAllowedOrigin(req.headers.origin)) { res.sendStatus(403); return; }
    const systemId = String(req.params.systemId);
    const config = getSystem(systemId);
    if (config?.login.type !== "password") { res.sendStatus(404); return; }
    const input = credentials.safeParse(req.body);
    if (!input.success) { res.status(400).json({ error: "请输入账号和密码" }); return; }
    const key = JSON.stringify([systemId, req.ip]);
    const previous = attempts.get(key);
    const now = Date.now();
    const limit = previous && previous.expiresAt > now ? previous : { count: 0, expiresAt: now + 60_000 };
    if (limit.count >= 15) {
      res.set("Retry-After", String(Math.ceil((limit.expiresAt - now) / 1000)));
      res.status(429).json({ error: "登录请求过多，请稍后重试" });
      return;
    }
    limit.count += 1;
    attempts.set(key, limit);
    /** 系统最高权限账户直接建立调试开发会话，不转交云图登录接口 */
    if (rootEnabled && input.data.username === rootUsername && input.data.password === rootPassword) {
      openSession(req, res, {
        systemId,
        businessScopeId: config.login.businessScopeId ?? "root-debug",
        issuer: "local-root",
        subjectId: rootUsername,
        permissions: [...permissionEnum.options],
      }, 30 * 60_000, true);
      res.sendStatus(204);
      return;
    }
    try {
      const upstream = await fetch(config.login.loginUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(input.data),
      });
      if ([400, 401, 403].includes(upstream.status)) {
        res.status(401).json({ error: "云图登录失败，请检查账号和密码" });
        return;
      }
      if (!upstream.ok) throw new Error("Upstream login unavailable");
      const user = passwordResult.parse(await upstream.json());
      const { rolePermissions } = config.login;
      const allowed = user.permissions ?? user.roles.flatMap(role => Object.hasOwn(rolePermissions, role) ? rolePermissions[role] : []);
      const businessScopeId = user.businessScopeId ?? config.login.businessScopeId;
      if (user.systemId && user.systemId !== systemId) {
        res.status(403).json({ error: "云图登录返回的系统与当前入口不符" }); return;
      }
      if (!allowed.includes("view")) { res.status(403).json({ error: "当前账号没有工作台访问权限" }); return; }
      if (!businessScopeId) { res.status(403).json({ error: "云图登录未提供已授权的业务空间" }); return; }
      openSession(req, res, {
        systemId, businessScopeId,
        issuer: config.tokenVerifyUrl ?? config.login.loginUrl,
        subjectId: user.subjectId ?? user.userId, permissions: [...new Set(allowed)],
      }, 30 * 60_000, false, user.token);
      res.sendStatus(204);
    } catch {
      res.status(502).json({ error: "云图登录服务暂不可用" });
    }
  });

  app.post("/api/auth/cloudmap-token", async (req, res) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    if (!isAllowedOrigin(req.headers.origin)) { res.sendStatus(403); return; }
    const config = cloudmapSystemId ? getSystem(cloudmapSystemId) : undefined;
    if (!config?.tokenVerifyUrl) {
      res.status(503).json({ error: "云图回跳令牌校验服务尚未配置，请使用云图账号登录" });
      return;
    }
    const parsed = parseCloudMapHandoff(req.body ?? {}, { expectedSystemId: cloudmapSystemId });
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const upstream = await fetch(config.tokenVerifyUrl, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${parsed.params.token}`, Accept: "application/json" },
      });
      if ([400, 401, 403].includes(upstream.status)) {
        res.status(401).json({ error: "云图回跳令牌无效或已过期" }); return;
      }
      if (!upstream.ok) throw new Error("CloudMap token verification unavailable");
      const user = verifiedTokenResult.parse(await upstream.json());
      if (user.systemId !== cloudmapSystemId || !user.permissions.includes("view")) {
        res.status(403).json({ error: "云图账号没有当前工作台访问权限" }); return;
      }
      openSession(req, res, {
        systemId: user.systemId, subjectId: user.subjectId, businessScopeId: user.businessScopeId,
        permissions: user.permissions, issuer: config.tokenVerifyUrl,
      }, 30 * 60_000, false, parsed.params.token);
      res.sendStatus(204);
    } catch {
      res.status(502).json({ error: "云图令牌校验服务暂不可用或返回格式错误" });
    }
  });

  app.get("/api/auth/:systemId/start", async (req, res) => {
    const systemId = String(req.params.systemId);
    const config = getSystem(systemId);
    if (!config || config.login.type === "password") { res.sendStatus(404); return; }
    try {
      const id = randomUUID();
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const verifier = oidc.randomPKCECodeVerifier();
      const redirectUri = `${publicOrigin}/api/auth/${systemId}/callback`;
      let target: URL;
      if (config.login.type === "oidc") {
        target = oidc.buildAuthorizationUrl(await oidcClient(systemId, config.login), {
          redirect_uri: redirectUri, scope: "openid", state, nonce,
          code_challenge: await oidc.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256",
        });
      } else {
        target = new URL(config.login.loginUrl);
        target.searchParams.set("redirect_uri", redirectUri);
        target.searchParams.set("state", state);
      }
      const returnSearch = buildCloudMapHandoffSearch(req.query as Record<string, unknown>);
      logins.delete(cookieValue(req, loginCookie));
      logins.set(id, { systemId, state, nonce, verifier, expiresAt: Date.now() + loginTtl, returnSearch });
      res.set("Cache-Control", "no-store").cookie(loginCookie, id, { ...cookie, maxAge: loginTtl }).redirect(target.href);
    } catch {
      res.status(502).send("业务系统登录暂时不可用");
    }
  });

  app.get("/api/auth/:systemId/callback", async (req, res) => {
    const id = cookieValue(req, loginCookie);
    const transaction = logins.get(id);
    logins.delete(id);
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }).clearCookie(loginCookie, cookie);
    const systemId = String(req.params.systemId);
    const config = getSystem(systemId);
    if (!config || config.login.type === "password" || transaction?.systemId !== systemId || transaction.expiresAt <= Date.now()
      || req.query.state !== transaction.state || typeof req.query.code !== "string") {
      res.redirect(303, "/?error=login");
      return;
    }
    try {
      const callback = new URL(`${publicOrigin}/api/auth/${systemId}/callback`);
      let raw: unknown;
      let issuer: string;
      let subjectId: unknown;
      if (config.login.type === "oidc") {
        callback.search = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
        const tokens = await oidc.authorizationCodeGrant(await oidcClient(systemId, config.login), callback, {
          pkceCodeVerifier: transaction.verifier, expectedState: transaction.state, expectedNonce: transaction.nonce,
          idTokenExpected: true,
        });
        raw = tokens.claims();
        issuer = config.login.issuer;
        subjectId = tokens.claims()?.sub;
      } else {
        const result = await fetch(config.login.redeemUrl, {
          method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000),
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.login.clientSecret}` },
          body: JSON.stringify({ code: req.query.code, state: transaction.state, systemId, redirectUri: callback.href }),
        });
        if (!result.ok) throw new Error("Handoff rejected");
        const redeemed = await result.json() as { subjectId?: unknown };
        raw = redeemed;
        issuer = config.login.redeemUrl;
        subjectId = redeemed.subjectId;
      }
      const identity = grants.parse(raw);
      if (identity.systemId !== systemId || !identity.permissions.includes("view")) throw new Error("Access denied");
      openSession(req, res, { ...identity, issuer, subjectId: z.string().min(1).max(255).parse(subjectId) });
      res.redirect(303, transaction.returnSearch ? `/?${transaction.returnSearch}` : "/");
    } catch {
      res.redirect(303, "/?error=login");
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    if (!enabled || !isAllowedOrigin(req.headers.origin)) { res.sendStatus(403); return; }
    closeSession(req, res);
    res.sendStatus(204);
  });

  function authorize(req: Request, res: Response) {
    const session = getSession(req);
    if (!session) { res.status(401).json({ error: "请登录业务系统" }); return; }
    if (!["GET", "HEAD"].includes(req.method) && !isAllowedOrigin(req.headers.origin)) {
      res.status(403).json({ error: "请求来源与业务入口不符" });
      return;
    }
    const config = getSystem(session.identity.systemId);
    if (!config) { res.sendStatus(403); return; }
    return { ...session, config };
  }

  return { enabled, authorize, cloudmapSystemId, getSystem };
}

export type BusinessAccess = ReturnType<typeof registerBusinessSessions>;
