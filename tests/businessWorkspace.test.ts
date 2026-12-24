import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import express from "express";
import { registerBusinessSessions } from "../server/businessSession.ts";
import { registerBusinessRuns } from "../server/businessRuns.ts";
import { registerDeepAnalysisProxy } from "../server/deepAnalysisProxy.ts";

test("业务会话限定实时结果、恢复、问答和实体查询的归属", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "harness-business-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const origin = "https://platform.example";
  const system = {
    label: "样例业务", upstream: "https://service.example",
    serviceToken: "test-upstream-token",
    chatUrl: "https://service.example/chat", ontologyUrl: "https://service.example/entities",
    login: { type: "handoff", loginUrl: "https://identity.example/login",
      redeemUrl: "https://identity.example/redeem", clientSecret: "test-redeem-token" },
  };
  const previous = {
    BUSINESS_SYSTEMS_JSON: process.env.BUSINESS_SYSTEMS_JSON,
    BUSINESS_PUBLIC_ORIGIN: process.env.BUSINESS_PUBLIC_ORIGIN,
    BUSINESS_RUN_DATA_DIR: process.env.BUSINESS_RUN_DATA_DIR,
  };
  Object.assign(process.env, {
    BUSINESS_SYSTEMS_JSON: JSON.stringify({
      cloudmap: system,
      "password-lab": { ...system, login: { type: "password", loginUrl: "https://identity.example/login",
        businessScopeId: "fixed-scope", rolePermissions: { reader: ["view"] } } },
    }), BUSINESS_PUBLIC_ORIGIN: origin, BUSINESS_RUN_DATA_DIR: directory,
  });
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const presentation = { version: 1, revision: 7, blocks: [{
    id: "graph", type: "graph",
    data: { nodes: [{ id: "g1", label: "目录", type: "collection", entityRef: "collection-1" }], edges: [] },
  }] };
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (url.hostname === "identity.example") {
      if (url.pathname === "/login") {
        assert.deepEqual(JSON.parse(String(init.body)), { username: "local-reader", password: "test-password" });
        return Response.json({ token: "upstream-only-token", userId: "reader-1", roles: ["reader", "unmapped"] });
      }
      assert.equal(headers.get("authorization"), "Bearer test-redeem-token");
      const body = JSON.parse(String(init.body));
      assert.equal(body.systemId, "cloudmap");
      return Response.json({
        subjectId: body.code, systemId: "cloudmap", businessScopeId: body.code === "alice" ? "scope-a" : "scope-b",
        permissions: ["view", "execute", "ask", "ontology"],
      });
    }
    assert.equal(url.hostname, "service.example");
    assert.equal(headers.get("authorization"), "Bearer test-upstream-token");
    if (headers.get("x-business-system") === "password-lab") {
      assert.equal(headers.get("x-business-scope"), "fixed-scope");
      assert.equal(headers.get("x-business-subject"), "reader-1");
      assert.equal(url.pathname, "/api/deep-analysis/bootstrap");
      return Response.json({ steps: [], contract: {} });
    }
    assert.equal(headers.get("x-business-scope"), "scope-a");
    assert.equal(headers.get("x-business-subject"), "alice");
    assert.equal(url.searchParams.has("businessScopeId"), false);
    if (url.pathname.endsWith("/bootstrap")) return Response.json({ runs: [{ run_id: "hidden" }], steps: [], contract: {} });
    if (url.pathname.endsWith("/runs")) {
      assert.equal(JSON.parse(String(init.body)).businessScopeId, undefined);
      return Response.json({ run_id: "run1" });
    }
    if (url.pathname.endsWith("/run")) {
      return new Response(`data: ${JSON.stringify({ type: "step_done", step_id: "review", presentations: { records: presentation } })}\n\n`,
        { headers: { "Content-Type": "text/event-stream" } });
    }
    if (url.pathname.endsWith("/result")) {
      return Response.json({ stages: [{ step_id: "review", outputs: { records: "原始摘要" }, presentations: { records: presentation } }] });
    }
    if (url.pathname === "/chat") {
      const body = JSON.parse(String(init.body));
      assert.equal(body.summary, "原始摘要");
      assert.equal(body.revision, 7);
      return Response.json({ answer: "这是档案清单。", presentation });
    }
    if (url.pathname === "/entities") {
      assert.equal(JSON.parse(String(init.body)).entityRef, "collection-1");
      return Response.json({ label: "目录", description: "档案所在目录" });
    }
    throw new Error(`Unexpected upstream route ${url.pathname}`);
  });

  const app = express();
  app.use(express.json());
  const access = registerBusinessSessions(app);
  const runs = registerBusinessRuns(app, access);
  registerDeepAnalysisProxy(app, access, runs);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const local = `http://127.0.0.1:${address.port}`;
  const api = (path: string, init?: RequestInit) => actualFetch(local + path, init);

  async function login(code: string) {
    const start = await api("/api/auth/cloudmap/start", { redirect: "manual" });
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get("location")!).searchParams.get("state");
    const callback = `/api/auth/cloudmap/callback?${new URLSearchParams({ code, state: state! })}`;
    const loginCookie = start.headers.getSetCookie()[0].split(";")[0];
    const response = await api(callback, { headers: { Cookie: loginCookie }, redirect: "manual" });
    assert.equal(response.headers.get("location"), "/");
    const cookie = response.headers.getSetCookie().at(-1)!;
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    const replay = await api(callback, { headers: { Cookie: loginCookie }, redirect: "manual" });
    assert.equal(replay.headers.get("location"), "/?error=login");
    return cookie.split(";")[0];
  }
  const alice = await login("alice");
  const bob = await login("bob");
  const post = (path: string, cookie: string, data: unknown, requestOrigin = origin) => api(path, {
    method: "POST", headers: { Cookie: cookie, Origin: requestOrigin, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const run = "/api/deep-analysis/runs/run1";
  const node = "/api/business/runs/run1";
  const scope = { stepId: "review", outputKey: "records" };
  const passwordResponse = await post("/api/auth/password-lab/password", "", {
    username: "local-reader", password: "test-password", businessScopeId: "browser-scope", roles: ["admin"],
  });
  assert.equal(passwordResponse.status, 204);
  assert.equal(await passwordResponse.text(), "");
  const passwordCookie = passwordResponse.headers.getSetCookie().at(-1)!;
  assert.match(passwordCookie, /Secure/i);
  const readerCookie = passwordCookie.split(";")[0];
  const reader = await api("/api/session", { headers: { Cookie: readerCookie } });
  assert.deepEqual((await reader.json()).permissions, ["view"]);
  assert.equal((await api("/api/deep-analysis/bootstrap", { headers: { Cookie: readerCookie } })).status, 200);
  assert.equal((await post("/api/deep-analysis/runs", readerCookie, { anomalies: [], case_name: "案例" })).status, 403);
  assert.equal((await api(run)).status, 401);
  const bootstrap = await api("/api/deep-analysis/bootstrap", { headers: { Cookie: alice } });
  assert.deepEqual((await bootstrap.json()).runs, []);
  assert.equal((await post("/api/deep-analysis/runs", alice, {}, "https://different.example")).status, 403);
  assert.equal((await post("/api/deep-analysis/runs", alice, { anomalies: [], case_name: "案例", businessScopeId: "scope-b" })).status, 200);
  assert.equal((await api(run + "/result", { headers: { Cookie: bob } })).status, 404);
  assert.deepEqual((await (await api("/api/business/runs", { headers: { Cookie: bob } })).json()).runs, []);
  const event = await post(run + "/steps/review/run?businessScopeId=scope-b", alice, {});
  assert.match(await event.text(), /"revision":7/);
  assert.equal((await post(node + "/questions", bob, { ...scope, question: "这是什么？" })).status, 404);
  const asked = await post(node + "/questions", alice, { ...scope, question: "这是什么？" });
  assert.equal(asked.status, 200);
  assert.equal((await asked.json()).turn.revision, 7);
  const historyUrl = node + "/questions?" + new URLSearchParams(scope);
  const history = await (await api(historyUrl, { headers: { Cookie: alice } })).json();
  assert.equal(history.turns[0].answer, "这是档案清单。");
  assert.equal((await post(node + "/entity", alice, { ...scope, blockId: "graph", entityRef: "different" })).status, 404);
  assert.equal((await post(node + "/entity", alice, { ...scope, blockId: "graph", entityRef: "collection-1" })).status, 200);
  assert.equal((await post("/api/auth/logout", alice, {})).status, 204);
  assert.equal((await api(run + "/result", { headers: { Cookie: alice } })).status, 401);
});

test("本地联调允许同机回环来源登录并拒绝其他来源", async (t) => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    BUSINESS_LOCAL_LOGIN: process.env.BUSINESS_LOCAL_LOGIN,
    HARNESS_API_HOST: process.env.HARNESS_API_HOST,
    BUSINESS_PUBLIC_ORIGIN: process.env.BUSINESS_PUBLIC_ORIGIN,
    BUSINESS_SYSTEMS_JSON: process.env.BUSINESS_SYSTEMS_JSON,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, {
    NODE_ENV: "development",
    BUSINESS_LOCAL_LOGIN: "1",
    HARNESS_API_HOST: "127.0.0.1",
    BUSINESS_PUBLIC_ORIGIN: "http://127.0.0.1:7310",
    BUSINESS_SYSTEMS_JSON: JSON.stringify({
      cloudmap: {
        label: "云图", upstream: "http://127.0.0.1:9999", serviceToken: "test-token",
        chatUrl: "http://127.0.0.1:9999/chat", ontologyUrl: "http://127.0.0.1:9999/entities",
        login: { type: "password", loginUrl: "http://127.0.0.1:9999/api/auth/login",
          businessScopeId: "scope", rolePermissions: { user: ["view", "execute"] } },
      },
    }),
  });
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    if (new URL(input).pathname === "/api/auth/login") {
      const { username, password } = JSON.parse(String(init.body)) as { username: string; password: string };
      if (username !== "cloudmap" || password !== "cloudmap") return new Response(null, { status: 401 });
      return Response.json({ token: "t", userId: "u", roles: ["user"] });
    }
    return actualFetch(input, init);
  });
  const app = express();
  app.use(express.json());
  registerBusinessSessions(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");
  const base = `http://127.0.0.1:${address.port}`;
  const login = (origin: string, username = "cloudmap", password = "cloudmap") =>
    fetch(`${base}/api/auth/cloudmap/password`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ username, password }),
    });
  assert.equal((await login("http://127.0.0.1:7310")).status, 204);
  assert.equal((await login("http://localhost:7310")).status, 204);
  assert.equal((await login("http://[::1]:7310")).status, 204);
  assert.equal((await login("http://evil.example:7310")).status, 403);
  assert.equal((await login("http://localhost:9999")).status, 403);
  assert.equal((await login("http://localhost:7310", "cloudmap", "wrong")).status, 401);
});

test("本地联调允许显式配置的局域网 HTTP 入口并下发非 Secure 会话 Cookie", async (t) => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    BUSINESS_LOCAL_LOGIN: process.env.BUSINESS_LOCAL_LOGIN,
    HARNESS_API_HOST: process.env.HARNESS_API_HOST,
    BUSINESS_PUBLIC_ORIGIN: process.env.BUSINESS_PUBLIC_ORIGIN,
    BUSINESS_SYSTEMS_JSON: process.env.BUSINESS_SYSTEMS_JSON,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, {
    NODE_ENV: "development",
    BUSINESS_LOCAL_LOGIN: "1",
    HARNESS_API_HOST: "127.0.0.1",
    BUSINESS_PUBLIC_ORIGIN: "http://192.168.52.43:7104",
    BUSINESS_SYSTEMS_JSON: JSON.stringify({
      cloudmap: {
        label: "云图", upstream: "http://192.168.52.57:18080", serviceToken: "test-token",
        anomalyAuth: "handoff", anomalyUrl: "http://192.168.51.198:8080/api/v1/anomalies?limit=100&ids={ids}",
        login: { type: "password", loginUrl: "http://192.168.51.198:8080/api/auth/login",
          businessScopeId: "workspace-001", rolePermissions: { admin: ["view", "execute", "ask", "ontology"] } },
      },
    }),
  });
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    if (new URL(input).pathname === "/api/auth/login") {
      return Response.json({ token: "t", userId: "admin", username: "admin", roles: ["user", "admin"],
        systemId: "cloudmap", subjectId: "admin", businessScopeId: "workspace-001",
        permissions: ["view", "execute", "ask", "ontology"] });
    }
    return actualFetch(input, init);
  });
  const app = express();
  app.use(express.json());
  registerBusinessSessions(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");
  const base = `http://127.0.0.1:${address.port}`;
  const login = await fetch(`${base}/api/auth/cloudmap/password`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://192.168.52.43:7104" },
    body: JSON.stringify({ username: "admin", password: "admin" }),
  });
  assert.equal(login.status, 204);
  const setCookie = login.headers.getSetCookie().join(";");
  assert.match(setCookie, /harness_local_session=/);
  assert.doesNotMatch(setCookie, /;\s*Secure/i);
  assert.equal((await fetch(`${base}/api/auth/cloudmap/password`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://evil.example:7104" },
    body: JSON.stringify({ username: "admin", password: "admin" }),
  })).status, 403);
});

test("系统最高权限账户建立调试开发会话并拥有全部权限", async (t) => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    BUSINESS_LOCAL_LOGIN: process.env.BUSINESS_LOCAL_LOGIN,
    HARNESS_API_HOST: process.env.HARNESS_API_HOST,
    BUSINESS_PUBLIC_ORIGIN: process.env.BUSINESS_PUBLIC_ORIGIN,
    BUSINESS_SYSTEMS_JSON: process.env.BUSINESS_SYSTEMS_JSON,
    BUSINESS_ROOT_USERNAME: process.env.BUSINESS_ROOT_USERNAME,
    BUSINESS_ROOT_PASSWORD: process.env.BUSINESS_ROOT_PASSWORD,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, {
    NODE_ENV: "development",
    BUSINESS_LOCAL_LOGIN: "1",
    HARNESS_API_HOST: "127.0.0.1",
    BUSINESS_PUBLIC_ORIGIN: "http://127.0.0.1:7310",
    BUSINESS_SYSTEMS_JSON: JSON.stringify({
      cloudmap: {
        label: "云图", upstream: "http://127.0.0.1:9999", serviceToken: "test-token",
        login: { type: "password", loginUrl: "http://127.0.0.1:9999/api/auth/login",
          businessScopeId: "workspace-001", rolePermissions: { admin: ["view"] } },
      },
    }),
  });
  const actualFetch = globalThis.fetch;
  let upstreamLoginCalls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    if (new URL(input).pathname === "/api/auth/login") {
      upstreamLoginCalls += 1;
      const { username, password } = JSON.parse(String(init.body)) as { username: string; password: string };
      if (username !== "admin" || password !== "admin") return new Response(null, { status: 401 });
      return Response.json({ token: "t", userId: "admin", roles: ["admin"],
        systemId: "cloudmap", subjectId: "admin", businessScopeId: "workspace-001",
        permissions: ["view"] });
    }
    return actualFetch(input, init);
  });
  const app = express();
  app.use(express.json());
  registerBusinessSessions(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");
  const base = `http://127.0.0.1:${address.port}`;
  const login = (username: string, password: string) => fetch(`${base}/api/auth/cloudmap/password`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:7310" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal((await login("root", "wrong")).status, 401);
  const beforeRootLogin = upstreamLoginCalls;
  const root = await login("root", "root");
  assert.equal(root.status, 204);
  /** root 直接建立调试会话，不调用云图登录接口 */
  assert.equal(upstreamLoginCalls, beforeRootLogin);
  const cookie = root.headers.getSetCookie().join(";").match(/harness_local_session=[^;]+/)?.[0] ?? "";
  assert.ok(cookie);
  const session = await (await fetch(`${base}/api/session`, { headers: { Cookie: cookie } })).json();
  assert.equal(session.debug, true);
  assert.equal(session.root, true);
  assert.equal(session.rootHint, true);
  assert.equal(session.system.id, "cloudmap");
  assert.equal(session.subjectId ?? "root", "root");
  assert.deepEqual(session.permissions, ["view", "execute", "ask", "ontology"]);
  const normal = await login("admin", "admin");
  assert.equal(normal.status, 204);
  const normalCookie = normal.headers.getSetCookie().join(";").match(/harness_local_session=[^;]+/)?.[0] ?? "";
  const normalSession = await (await fetch(`${base}/api/session`, { headers: { Cookie: normalCookie } })).json();
  assert.equal(normalSession.debug, false);
  assert.equal(normalSession.root, false);
  assert.deepEqual(normalSession.permissions, ["view"]);
});
