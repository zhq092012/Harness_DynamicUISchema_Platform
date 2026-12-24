import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { buildCloudMapHandoffSearch } from "../shared/cloudmapHandoff.ts";
import { registerBusinessSessions } from "../server/businessSession.ts";
import { registerCloudMapHandoffRoutes } from "../server/cloudmapHandoff.ts";

const token = "eyJhbGciOiJIUzM4NCJ9.eyJzdWIiOiJhZG1pbiIsInVzZXJuYW1lIjoiYWRtaW4iLCJyb2xlcyI6WyJ1c2VyIiwiYWRtaW4iXSwiaWF0IjoxNzk4MTA0MzMwLCJleHAiOjE3OTg3MDkxMzB9.L7TZRv8lRZ0d9YfFmTe4QstNxMWvvplFbxHnB4fHOut0ynjHGPnF-7QXQd9Z8SQ_";
const handoffQuery = new URLSearchParams({
  anomalyIds: "d699f129d9174e29be810284a963ee98,05d9fe0e5b0a46d49bb59c7bc3a2c5bf",
  token,
  userId: "admin",
  username: "admin",
  systemId: "",
  subjectId: "",
  businessScopeId: "",
  permissions: "",
});

function systemConfig(label: string, anomalyUrl?: string) {
  return {
    label, upstream: "https://service.example", serviceToken: "test-upstream-token",
    tokenVerifyUrl: "https://identity.example/token-check",
    ...(anomalyUrl ? { anomalyUrl } : {}),
    login: { type: "handoff", loginUrl: "https://identity.example/login",
      redeemUrl: "https://identity.example/redeem", clientSecret: "test-redeem-token" },
  };
}

test("云图回跳只使用可信校验接口授予的身份和权限", async (t) => {
  const env = await startApp();
  t.after(() => env.close());
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    if (new URL(input).pathname !== "/token-check") return actualFetch(input, init);
    const bearer = new Headers(init?.headers).get("authorization");
    if (bearer !== "Bearer e30.eyJzdWIiOiJ1c2VyIn0.synthetic") return new Response(null, { status: 401 });
    return Response.json({ systemId: "cloudmap", subjectId: "verified-user",
      businessScopeId: "verified-workspace", permissions: ["view"] });
  });
  const body = { anomalyIds: "record-1", token: "e30.eyJzdWIiOiJ1c2VyIn0.synthetic",
    userId: "url-user", businessScopeId: "url-space", permissions: "view,execute" };
  const post = (path: string, value: unknown, cookie?: string) => fetch(env.base + path, {
    method: "POST",
    headers: { Origin: "https://platform.example", "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(value),
  });
  assert.equal((await post("/api/auth/cloudmap-token", { ...body, token: "e30.e30.invalid" })).status, 401);
  const login = await post("/api/auth/cloudmap-token", body);
  assert.equal(login.status, 204);
  const cookie = login.headers.getSetCookie().at(-1)?.split(";")[0];
  assert.ok(cookie);
  const result = await post("/api/business/handoff", body, cookie);
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.equal(payload.subjectId, "verified-user");
  assert.equal(payload.businessScopeId, "verified-workspace");
  assert.deepEqual(payload.permissions, ["view"]);
  assert.equal(payload.token, undefined);
});

async function startApp(anomalyUrl?: string) {
  const previous = {
    BUSINESS_SYSTEMS_JSON: process.env.BUSINESS_SYSTEMS_JSON,
    BUSINESS_PUBLIC_ORIGIN: process.env.BUSINESS_PUBLIC_ORIGIN,
    BUSINESS_CLOUDMAP_SYSTEM_ID: process.env.BUSINESS_CLOUDMAP_SYSTEM_ID,
  };
  Object.assign(process.env, {
    BUSINESS_SYSTEMS_JSON: JSON.stringify({
      cloudmap: systemConfig("云图", anomalyUrl),
      other: systemConfig("其他系统"),
    }),
    BUSINESS_PUBLIC_ORIGIN: "https://platform.example",
    BUSINESS_CLOUDMAP_SYSTEM_ID: "cloudmap",
  });
  const app = express();
  app.use(express.json());
  const access = registerBusinessSessions(app);
  registerCloudMapHandoffRoutes(app, access);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  return {
    base,
    close() {
      server.closeAllConnections();
      server.close();
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

async function login(base: string, systemId: string, subject: string) {
  const start = await fetch(`${base}/api/auth/${systemId}/start?${handoffQuery}`, { redirect: "manual" });
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get("location")!).searchParams.get("state");
  const loginCookie = start.headers.getSetCookie()[0].split(";")[0];
  const callback = `/api/auth/${systemId}/callback?${new URLSearchParams({ code: subject, state: state! })}`;
  const result = await fetch(base + callback, { headers: { Cookie: loginCookie }, redirect: "manual" });
  assert.equal(result.status, 303);
  const cookie = result.headers.getSetCookie().at(-1)!.split(";")[0];
  return { location: result.headers.get("location")!, cookie };
}

test("云图跳转参数在登录回调后保留，且只允许云图会话解析输入异常", async (t) => {
  const env = await startApp();
  t.after(() => env.close());
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "identity.example") {
      const body = JSON.parse(String(init?.body)) as { code?: string; systemId?: string };
      return Response.json({ subjectId: body.code, systemId: body.systemId,
        businessScopeId: "scope-a", permissions: ["view", "execute", "ask", "ontology"] });
    }
    return actualFetch(input, init);
  });

  const session = await fetch(`${env.base}/api/session`);
  assert.equal((await session.json()).cloudmapSystemId, "cloudmap");

  const expectedSearch = buildCloudMapHandoffSearch(handoffQuery);
  const cloudmap = await login(env.base, "cloudmap", "admin");
  assert.equal(cloudmap.location, `/?${expectedSearch}`);
  const other = await login(env.base, "other", "admin");
  assert.equal(other.location, `/?${expectedSearch}`);

  const unauthenticated = await fetch(`${env.base}/api/business/handoff?${handoffQuery}`);
  assert.equal(unauthenticated.status, 401);
  const forbidden = await fetch(`${env.base}/api/business/handoff?${handoffQuery}`, {
    headers: { Cookie: other.cookie },
  });
  assert.equal(forbidden.status, 403);

  const ok = await fetch(`${env.base}/api/business/handoff?${handoffQuery}`, {
    headers: { Cookie: cloudmap.cookie },
  });
  assert.equal(ok.status, 200);
  const payload = await ok.json();
  assert.equal(payload.detailStatus, "unconfigured");
  assert.deepEqual(payload.anomalyIds, [
    "d699f129d9174e29be810284a963ee98",
    "05d9fe0e5b0a46d49bb59c7bc3a2c5bf",
  ]);
  assert.equal(payload.userId, "admin");
  assert.equal(payload.username, "admin");
  assert.equal(payload.claims.sub, "admin");
  assert.equal(payload.token, undefined);
  assert.equal(payload.anomalies.length, 2);
  assert.equal(payload.anomalies[0].id, "d699f129d9174e29be810284a963ee98");

  const invalid = await fetch(`${env.base}/api/business/handoff?anomalyIds=bad%20id&token=${token}&userId=admin`, {
    headers: { Cookie: cloudmap.cookie },
  });
  assert.equal(invalid.status, 400);
});

test("配置异常详情接口后返回完整异常输入信息", async (t) => {
  const env = await startApp("https://cloudmap.example/api/anomalies/detail");
  t.after(() => env.close());
  const actualFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "identity.example") {
      return Response.json({ subjectId: "admin", systemId: "cloudmap",
        businessScopeId: "scope-a", permissions: ["view"] });
    }
    if (url.pathname === "/api/anomalies/detail") {
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.ids, ["AN-01", "AN-02"]);
      return Response.json({ anomalies: [
        { id: "AN-01", source: "IMINT", time: "D-1", object: "目标 A", desc: "异常描述 A" },
        { id: "AN-02", source: "SIGINT", time: "D-2", object: "目标 B", desc: "异常描述 B" },
      ] });
    }
    return actualFetch(input, init);
  });
  const cloudmap = await login(env.base, "cloudmap", "admin");
  const query = new URLSearchParams({ anomalyIds: "AN-01,AN-02", token, userId: "admin", username: "admin" });
  const response = await fetch(`${env.base}/api/business/handoff?${query}`, {
    headers: { Cookie: cloudmap.cookie },
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.detailStatus, "ready");
  assert.deepEqual(payload.anomalies, [
    { id: "AN-01", source: "IMINT", time: "D-1", object: "目标 A", desc: "异常描述 A" },
    { id: "AN-02", source: "SIGINT", time: "D-2", object: "目标 B", desc: "异常描述 B" },
  ]);
});
