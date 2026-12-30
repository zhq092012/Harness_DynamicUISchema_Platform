import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveBusinessWorkspace } from "../src/agent/businessWorkspaceRouting.ts";
import { isCloudMapBusinessConversation } from "../src/agent/uiWorkspaceConversation.ts";
import { sendCloudMapChat } from "../src/cloudmap/cloudMapAgentClient.ts";
import type { BusinessSessionView } from "../src/cloudmap/businessApi.ts";
import type { ConversationLocalState } from "../src/agent/sessionSchemaStore.ts";
import express from "express";
import { registerAgentProxy } from "../server/agentProxy.ts";
import type { AddressInfo } from "node:net";

const session: BusinessSessionView = {
  mode: "business", system: { id: "cloudmap", label: "云图" }, permissions: [], cloudmapSystemId: "cloudmap",
  systems: [{ id: "cloudmap", label: "云图", loginType: "password" }, { id: "other", label: "其他业务", loginType: "password" }],
};

test("root 使用 UI 引擎，云图单独路由，其他业务不会误进云图", () => {
  assert.equal(resolveBusinessWorkspace({ ...session, debug: true }), "ui-engine");
  assert.equal(resolveBusinessWorkspace(session), "cloudmap");
  assert.equal(resolveBusinessWorkspace({ ...session, system: { id: "other", label: "其他业务" } }), "unconfigured");
  assert.equal(resolveBusinessWorkspace({ ...session, cloudmapSystemId: "" }), "unconfigured");
  assert.equal(resolveBusinessWorkspace({ ...session, cloudmapSystemId: "", systems: [session.systems[0]] }), "cloudmap");
});

test("识别旧云图业务会话，普通 UI 会话不按标题或普通文字误判", () => {
  const bucket = { lastGenerationMode: "cloudmap", schemaHistory: [] } as unknown as ConversationLocalState;
  assert.equal(isCloudMapBusinessConversation(bucket, []), true);
  assert.equal(isCloudMapBusinessConversation(undefined, [{ role: "user", content: "用户问题：\n分析异常" }]), true);
  assert.equal(isCloudMapBusinessConversation(undefined, [{ role: "user", content: "生成云图业务系统的 UI 设计" }]), false);
});

test("云图客户端使用独立业务接口且不发送 UI 生成模式", async () => {
  const original = globalThis.fetch;
  let calledUrl = "";
  let body: Record<string, unknown> = {};
  globalThis.fetch = (async (input, init) => {
    calledUrl = String(input);
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ success: true, assistantMessage: "结果" }), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const result = await sendCloudMapChat({ conversationId: "conv_test", message: "分析异常" });
    assert.equal(result.success, true);
    assert.equal(calledUrl, "/api/cloudmap/agent/chat");
    assert.equal(body.message, "分析异常");
    assert.equal("generationMode" in body, false);
  } finally { globalThis.fetch = original; }
});

test("云图业务接口和旧代理均校验 Agent 并返回真实上游结果", async () => {
  const upstream = express();
  upstream.use(express.json());
  upstream.get("/api/conversations", (_req, res) => res.json([{ id: "conv_cloud", agent_id: "cloud-agent" }, { id: "conv_ui", agent_id: "ui-agent" }]));
  upstream.get("/api/conversations/:id", (req, res) => res.json({ id: req.params.id, agent_id: req.params.id === "conv_ui" ? "ui-agent" : "cloud-agent", messages: [] }));
  upstream.post("/api/conversations/:id/chat", (_req, res) => res.json({ status: "done", final: "云图分析结果" }));
  const upstreamServer = upstream.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => upstreamServer.once("listening", resolve));
  const old = { ...process.env };
  process.env.HARNESS_BASE_URL = `http://127.0.0.1:${(upstreamServer.address() as AddressInfo).port}`;
  process.env.CLOUDMAP_HARNESS_AGENT_ID = "cloud-agent";
  process.env.HARNESS_AGENT_ID = "ui-agent";
  delete process.env.HARNESS_ALLOWED_CONVERSATION_IDS;
  const proxy = express(); proxy.use(express.json()); registerAgentProxy(proxy);
  const server = proxy.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const list = await (await fetch(`${base}/api/harness/conversations`)).json() as { conversations: Array<{ id: string; businessScope?: string }> };
    assert.equal(list.conversations.find(item => item.id === "conv_cloud")?.businessScope, "cloudmap");
    assert.equal(list.conversations.find(item => item.id === "conv_ui")?.businessScope, undefined);
    for (const [path, body] of [["/api/cloudmap/agent/chat", { conversationId: "conv_cloud", message: "分析异常" }], ["/api/harness/agent/chat", { conversationId: "conv_cloud", message: "分析异常", generationMode: "cloudmap" }]] as const) {
      const response = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json() as Record<string, unknown>;
      assert.equal(response.status, 200);
      assert.equal(result.assistantMessage, "云图分析结果");
      assert.equal(result.generationMode, path.startsWith("/api/cloudmap") ? undefined : "cloudmap");
    }
    const denied = await fetch(`${base}/api/cloudmap/agent/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: "conv_ui", message: "分析异常" }) });
    assert.equal(denied.status, 409);
  } finally {
    server.close(); upstreamServer.close();
    for (const key of ["HARNESS_BASE_URL", "CLOUDMAP_HARNESS_AGENT_ID", "HARNESS_AGENT_ID", "HARNESS_ALLOWED_CONVERSATION_IDS"]) {
      if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];
    }
  }
});
