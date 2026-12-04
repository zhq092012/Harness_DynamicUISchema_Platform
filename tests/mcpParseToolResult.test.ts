import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractJsonPayloadFromMcpResult,
  normalizeRegistrySnapshotPayload,
  normalizeSatelliteListPayload,
  normalizeSatelliteMetricsPayload,
} from "../server/providers/mcp/parseMcpToolResult.ts";
import { buildFullMockRegistrySnapshot } from "../shared/data/registrySpatialFixtures.ts";

describe("MCP Tool 结果解析", () => {
  it("structuredContent 优先", () => {
    const payload = extractJsonPayloadFromMcpResult({
      structuredContent: { total: 1, returned: 1, items: [] },
    });
    assert.equal((payload as { total: number }).total, 1);
  });

  it("text JSON 可解析", () => {
    const payload = extractJsonPayloadFromMcpResult({
      content: [{ type: "text", text: '{"total":2,"returned":1,"items":[{"id":"a","name":"n","type":"t","status":"正常"}]}' }],
    });
    const list = normalizeSatelliteListPayload(payload);
    assert.equal(list.total, 2);
    assert.equal(list.items[0]?.id, "a");
  });

  it("isError 抛错", () => {
    assert.throws(() =>
      extractJsonPayloadFromMcpResult({ isError: true, content: [{ type: "text", text: "失败" }] }),
    );
  });

  it("harness-mcp-server 遥测数组可适配", () => {
    const metrics = normalizeSatelliteMetricsPayload({
      satelliteId: "sat-1",
      name: "Demo Sat",
      metrics: [
        { key: "batteryPercent", value: 77, unit: "%", timestamp: "2025-01-15T12:30:00.000Z" },
        { key: "signalDbm", value: -80, unit: "dBm", timestamp: "2025-01-15T12:30:00.000Z" },
      ],
    });
    assert.equal(metrics.overview.coverage, 77);
    assert.equal(metrics.trend.rows.length, 2);
  });

  it("get_registry_snapshot 整包可解析", () => {
    const raw = buildFullMockRegistrySnapshot();
    const snapshot = normalizeRegistrySnapshotPayload(raw);
    assert.equal(snapshot.satelliteOverview.total, raw.satelliteOverview.total);
    assert.ok(snapshot.satelliteMapData?.featureCollection);
    assert.ok(snapshot.satelliteTopologyGraph?.nodes.length);
    assert.equal(snapshot.simulationScenarioDefaults?.endTime, 60_000);
  });

  it("metrics 扁平字段可适配", () => {
    const metrics = normalizeSatelliteMetricsPayload({
      total: 10,
      normal: 8,
      abnormal: 2,
      coverage: 90,
      typeStatsRows: [{ category: "通信", count: 3 }],
      trendRows: [{ time: "08:00", normal: 8, abnormal: 2 }],
    });
    assert.equal(metrics.overview.total, 10);
    assert.equal(metrics.typeStats.rows.length, 1);
  });
});