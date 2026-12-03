import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getDataSource } from "@/data/dataSources";
import { readDataPath } from "@/runtime/readDataPath";
import { normalizeGraphViewData } from "@/services/graphViewData";

/**
 * 回归：graph-view 曾误对所有 data 绑定做 normalizeGraphViewData，
 * 导致 bar-chart / data-table 收到 { nodes, edges } 对象。
 */
describe("BindingEngine data 绑定回归", () => {
  it("satelliteTypeStats.rows 为数组；误用图谱规范化会得到空图对象", () => {
    const root = getDataSource("satelliteTypeStats")!;
    const read = readDataPath(root, "rows");
    assert.ok(read.ok);
    assert.ok(Array.isArray(read.value));

    const wronglyGraph = normalizeGraphViewData(read.value);
    assert.equal(Array.isArray(wronglyGraph), false);
    assert.deepEqual(wronglyGraph, { nodes: [], edges: [] });
  });

  it("satelliteTopologyGraph.graph 适合图谱规范化", () => {
    const root = getDataSource("satelliteTopologyGraph")!;
    const read = readDataPath(root, "graph");
    assert.ok(read.ok);
    const normalized = normalizeGraphViewData(read.value);
    assert.ok(normalized.nodes.length > 0);
    assert.ok(normalized.edges.length > 0);
  });
});