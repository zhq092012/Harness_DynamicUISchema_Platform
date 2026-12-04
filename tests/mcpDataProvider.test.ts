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
      dataSourceCatalog: "get_data_source_catalog",
      satelliteList: "get_satellite_list",
      satelliteDetail: "get_satellite_detail",
      satelliteMetrics: "get_satellite_metrics",
      registrySnapshot: "get_registry_snapshot",
      fleetSummary: "get_satellite_fleet_summary",
      mapBundle: "get_satellite_map_bundle",
      topologyGraph: "get_satellite_topology_graph",
      simulationDefaults: "get_simulation_scenario_defaults",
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
          { name: "get_registry_snapshot" },
        ];
      },
      async callTool(name: string, _args?: Record<string, unknown>) {
        if (name === "get_registry_snapshot") {
          return jsonResult({
            satelliteOverview: { total: 2, normal: 1, abnormal: 1, coverage: 90 },
            satelliteTypeStats: { rows: [{ category: "通信", count: 1 }] },
            satelliteTrend: { rows: [{ time: "10:00", normal: 1, abnormal: 1 }] },
            satelliteInventory: {
              rows: [
                { id: "SAT-001", name: "A", type: "通信", status: "正常" },
                { id: "SAT-002", name: "B", type: "侦察", status: "异常" },
              ],
            },
          });
        }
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
        return [{ name: "get_satellite_detail" }];
      },
      async callTool() {
        return jsonResult({});
      },
      async close() {},
    };
    const provider = new McpDataProvider(testConfig, shortSession);
    await assert.rejects(() => provider.loadRegistrySnapshot(), /缺少 Registry 刷新所需 Tool/);
  });

  it("get_satellite_metrics 未提供 id 且未配置默认 id 时报错", async () => {
    const provider = new McpDataProvider(testConfig, session);
    await assert.rejects(() => provider.getSatelliteMetrics(), /需要必填参数 id/);
  });

  it("get_satellite_metrics 向 MCP 同时传 satelliteId 与 id", async () => {
    let capturedArgs: Record<string, unknown> | undefined;
    const metricsSession: McpSession = {
      ...session,
      async callTool(name: string, args: Record<string, unknown>) {
        if (name === "get_satellite_metrics") {
          capturedArgs = args;
          return jsonResult({
            satelliteId: "SAT-001",
            metrics: [{ key: "batteryPercent", value: 50, unit: "%" }],
          });
        }
        return session.callTool(name, args);
      },
    };
    const provider = new McpDataProvider(testConfig, metricsSession);
    await provider.getSatelliteMetrics({ id: "SAT-001" });
    assert.equal(capturedArgs?.satelliteId, "SAT-001");
    assert.equal(capturedArgs?.id, "SAT-001");
    await provider.close();
  });

  it("isError 向上抛出", async () => {
    const errorSession: McpSession = {
      async listTools() {
        return [
          { name: "get_satellite_list" },
          { name: "get_satellite_detail" },
          { name: "get_satellite_metrics" },
          { name: "get_registry_snapshot" },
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