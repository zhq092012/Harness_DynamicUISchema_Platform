import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { McpDataProvider } from "../server/providers/mcp/mcpDataProvider.ts";
import type { ProviderRuntimeConfig } from "../server/providers/providerConfig.ts";
import type { McpSession } from "../server/providers/mcp/mcpClientSession.ts";
import type { McpCallToolResultShape } from "../server/providers/mcp/parseMcpToolResult.ts";

const testConfig: ProviderRuntimeConfig = {
  dataProvider: "mcp",
  mcpFallbackToMock: false,
  mcp: {
    transport: "stdio",
    timeoutMs: 5000,
    tools: {
      satelliteList: "get_satellite_list",
      satelliteDetail: "get_satellite_detail",
      satelliteMetrics: "get_satellite_metrics",
    },
    stdio: { command: "node", args: [] },
    http: { url: "" },
  },
};

function jsonResult(data: unknown): McpCallToolResultShape {
  return { structuredContent: data };
}

describe("McpDataProvider（Mock Session）", () => {
  let session: McpSession;

  beforeEach(() => {
    session = {
      async listTools() {
        return [
          { name: "get_satellite_list" },
          { name: "get_satellite_detail" },
          { name: "get_satellite_metrics" },
        ];
      },
      async callTool(name: string) {
        if (name === "get_satellite_list") {
          return jsonResult({
            total: 2,
            returned: 2,
            items: [
              { id: "SAT-001", name: "A", type: "通信", status: "正常" },
              { id: "SAT-002", name: "B", type: "侦察", status: "异常" },
            ],
          });
        }
        if (name === "get_satellite_metrics") {
          return jsonResult({
            satelliteId: "SAT-001",
            name: "A",
            dataKind: "static_illustrative_sample",
            catalogReferenceDate: "2025-01-15",
            metrics: [
              { key: "batteryPercent", value: 88, unit: "%", timestamp: "2025-01-15T12:00:00.000Z" },
            ],
          });
        }
        if (name === "get_satellite_detail") {
          return jsonResult({ id: "SAT-001", name: "A", type: "通信", status: "正常" });
        }
        throw new Error(`未知 tool: ${name}`);
      },
      async close() {},
    };
  });

  it("tools/list 与 tools/call 组装 Registry", async () => {
    const provider = new McpDataProvider(testConfig, session);
    const snapshot = await provider.loadRegistrySnapshot();
    assert.equal(snapshot.satelliteOverview.total, 2);
    assert.equal(snapshot.satelliteInventory.rows.length, 2);
    await provider.close();
  });

  it("缺少必需 Tool 时报错", async () => {
    const shortSession: McpSession = {
      async listTools() {
        return [{ name: "get_satellite_list" }];
      },
      async callTool() {
        return jsonResult({});
      },
      async close() {},
    };
    const provider = new McpDataProvider(testConfig, shortSession);
    await assert.rejects(
      () => provider.getSatelliteMetrics({ id: "SAT-001" }),
      /缺少必需 Tool/,
    );
  });

  it("get_satellite_metrics 未提供 id 且未配置默认 id 时报错", async () => {
    const provider = new McpDataProvider(testConfig, session);
    await assert.rejects(() => provider.getSatelliteMetrics(), /需要必填参数 id/);
  });

  it("isError 向上抛出", async () => {
    const errorSession: McpSession = {
      async listTools() {
        return [
          { name: "get_satellite_list" },
          { name: "get_satellite_detail" },
          { name: "get_satellite_metrics" },
        ];
      },
      async callTool() {
        return { isError: true, content: [{ type: "text", text: "业务错误" }] };
      },
      async close() {},
    };
    const provider = new McpDataProvider(testConfig, errorSession);
    await assert.rejects(() => provider.getSatelliteList(), /业务错误/);
  });
});