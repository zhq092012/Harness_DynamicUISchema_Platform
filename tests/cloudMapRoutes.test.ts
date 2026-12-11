/**
 * 云图代理路由集成测试。
 * 用注入的 MCP 会话代替真实连接，检查工具名、入参和失败时的 502。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import test from "node:test";
import express from "express";
import { registerCloudMapRoutes } from "../server/cloudmapProxy.ts";
import {
  setMcpSessionForTests,
  type McpSession,
} from "../server/providers/mcp/mcpClientSession.ts";
import type { McpCallToolResultShape } from "../server/providers/mcp/parseMcpToolResult.ts";

interface RecordedCall {
  /** 实际传给 MCP 会话的工具名。 */
  name: string;
  /** 实际传给 MCP 会话的参数。 */
  args: Record<string, unknown>;
}

/**
 * 记录工具调用的假会话。
 *
 * @param respond - 按工具名返回 MCP 结果，或抛出传输错误
 */
function recordingSession(
  respond: (call: RecordedCall) => Promise<McpCallToolResultShape>,
): { session: McpSession; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const session: McpSession = {
    async listTools() {
      return [];
    },
    async callTool(name, args) {
      const call = { name, args };
      calls.push(call);
      return respond(call);
    },
    async close() {
      return undefined;
    },
  };
  return { session, calls };
}

/**
 * @param value - 成功 envelope
 */
function structured(value: unknown): McpCallToolResultShape {
  return { structuredContent: value };
}

/**
 * 启动只包含云图路由的本地服务。
 *
 * @param run - 使用基址发请求
 */
async function withCloudMapServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json());
  registerCloudMapRoutes(app);
  const server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("测试服务没有 TCP 端口");
  }
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await closeServer(server);
    setMcpSessionForTests(null);
  }
}

/**
 * @param server - 测试 HTTP 服务
 */
function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

test("入口注册了场景和异常查询，浏览器源码不直连 MCP", () => {
  const index = readFileSync(new URL("../server/index.ts", import.meta.url), "utf8");
  assert.match(index, /registerCloudMapRoutes\(app\)/);
  const browserFiles = [
    "../src/cloudmap/cloudMapAdapter.ts",
    "../src/cloudmap/useCloudMapPreparation.ts",
    "../src/cloudmap/CloudMapWorkspace.vue",
    "../src/cloudmap/CloudMapQueryPanel.vue",
    "../src/cloudmap/CloudMapAnomalyList.vue",
    "../src/cloudmap/CloudMapMapView.vue",
  ];
  for (const relativePath of browserFiles) {
    const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
    assert.doesNotMatch(source, /MCP_HTTP_BEARER|Bearer /);
    assert.doesNotMatch(source, /callTool\s*\(/);
    assert.doesNotMatch(source, /:5182\/mcp/);
  }
  const client = readFileSync(new URL("../src/cloudmap/useCloudMapPreparation.ts", import.meta.url), "utf8");
  assert.match(client, /\/api\/cloudmap\/scenario/);
  assert.match(client, /\/api\/cloudmap\/anomalies/);
});

test("场景和异常查询把契约入参交给对应工具，并原样返回 mock 标记", async () => {
  const { session, calls } = recordingSession(async (call) => {
    if (call.name === "get_cloudmap_scenario") {
      return structured({
        contractVersion: "0.1.0",
        status: "success",
        data: { scenarioId: "cloudmap", name: "云图模拟场景" },
        meta: { source: "cloudmap-mock-fixture", mock: false },
        error: null,
      });
    }
    return structured({
      contractVersion: "0.1.0",
      status: "success",
      data: {
        items: [{ anomalyId: "anom_evt_663" }],
        total: 1,
        querySnapshotId: "qs_test",
      },
      meta: { source: "cloudmap-mock-fixture", mock: false },
      error: null,
    });
  });
  setMcpSessionForTests(session);
  await withCloudMapServer(async (baseUrl) => {
    const scenario = await fetch(`${baseUrl}/api/cloudmap/scenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const scenarioBody = (await scenario.json()) as { meta?: { mock?: boolean } };
    assert.equal(scenario.status, 200);
    assert.equal(scenarioBody.meta?.mock, false);

    const query = {
      anomalyTypes: ["EVENT", "TRAJECTORY"],
      timeRange: {
        start: "2026-12-01T00:00:00.000Z",
        end: "2026-12-11T00:00:00.000Z",
      },
      region: { type: "bbox", bbox: [50, 20, 60, 30] },
      keyword: "区域",
      page: 1,
      pageSize: 100,
      sort: [{ field: "observedAt", direction: "desc" }],
    };
    const anomalies = await fetch(`${baseUrl}/api/cloudmap/anomalies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(query),
    });
    const anomalyBody = (await anomalies.json()) as { data?: { total?: number }; meta?: { mock?: boolean } };
    assert.equal(anomalies.status, 200);
    assert.equal(anomalyBody.data?.total, 1);
    assert.equal(anomalyBody.meta?.mock, false);
  });
  assert.deepEqual(
    calls.map((call) => call.name),
    ["get_cloudmap_scenario", "query_cloudmap_anomalies"],
  );
  assert.deepEqual(calls[1]?.args.anomalyTypes, ["EVENT", "TRAJECTORY"]);
  assert.deepEqual(calls[1]?.args.region, { type: "bbox", bbox: [50, 20, 60, 30] });
  assert.equal(calls[1]?.args.keyword, "区域");
  assert.equal(calls.some((call) => call.name === "get_cloudmap_intent_candidates"), false);
});

test("异常查询空结果仍返回工具的 total=0", async () => {
  const { session, calls } = recordingSession(async () =>
    structured({
      status: "success",
      data: { items: [], total: 0, querySnapshotId: "qs_empty" },
      meta: { source: "cloudmap-mock-fixture", mock: true },
      error: null,
    }),
  );
  setMcpSessionForTests(session);
  await withCloudMapServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/cloudmap/anomalies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ anomalyTypes: ["EVENT"] }),
    });
    const body = (await response.json()) as { data?: { total?: number; items?: unknown[] } };
    assert.equal(response.status, 200);
    assert.equal(body.data?.total, 0);
    assert.deepEqual(body.data?.items, []);
  });
  assert.deepEqual(calls.map((call) => call.name), ["query_cloudmap_anomalies"]);
});

test("不符合契约的字段返回 400，且不调用工具", async () => {
  const { session, calls } = recordingSession(async () => structured({}));
  setMcpSessionForTests(session);
  await withCloudMapServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/cloudmap/anomalies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unknownFilter: true }),
    });
    assert.equal(response.status, 400);
  });
  assert.equal(calls.length, 0);
});

test("MCP 抛错和 isError 都返回 502，不回退夹具", async () => {
  const failing = recordingSession(async () => {
    throw new Error("MCP connection closed");
  });
  setMcpSessionForTests(failing.session);
  await withCloudMapServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/cloudmap/scenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const body = (await response.json()) as { error?: string };
    assert.equal(response.status, 502);
    assert.match(body.error ?? "", /MCP connection closed/);
  });

  const flagged = recordingSession(async () => ({
    isError: true,
    content: [{ type: "text", text: "query_cloudmap_anomalies failed: upstream unavailable" }],
  }));
  setMcpSessionForTests(flagged.session);
  await withCloudMapServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/cloudmap/anomalies`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const body = (await response.json()) as { error?: string };
    assert.equal(response.status, 502);
    assert.match(body.error ?? "", /upstream unavailable/);
    assert.equal("items" in body, false);
  });
});
