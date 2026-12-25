import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getDataSource } from "@/data/dataSources";
import { readDataPath } from "@/runtime/readDataPath";
import { normalizeGraphViewData } from "@/services/graphViewData";
import { parseUiSchema } from "@/schema/uiSchema";
import { hasRegistryBindings } from "../shared/agent/inlineSchemaData.ts";

it("同一页可内嵌图谱、地图、表格和图表，只绑定本地筛选状态", () => {
  const rows = [{ id: "r1", category: "纸质", count: 8 }];
  const graph = { nodes: [{ id: "r1", label: "记录 A" }], edges: [] };
  const geojson = { type: "FeatureCollection", features: [
    { type: "Feature", properties: { id: "r1" }, geometry: { type: "Point", coordinates: [121, 25] } },
  ] };
  const result = parseUiSchema(JSON.stringify({
    version: "1.0", title: "档案盘点", components: [
      { id: "graph", type: "graph-view", props: { data: graph } },
      { id: "map", type: "map-2d", props: { geojson, enableBusinessFeatureClick: true } },
      { id: "table", type: "data-table",
        props: { title: "清单", columns: [{ field: "category", label: "类别" }], data: rows, filterField: "category" },
        bindings: { filterValue: { source: "uiState", path: "selectedType" } },
      },
      { id: "bar", type: "bar-chart", props: { title: "数量", categoryField: "category", valueField: "count", data: rows } },
      { id: "pie", type: "pie-chart", props: { title: "占比", categoryField: "category", valueField: "count", data: rows } },
    ],
  }));
  assert.equal(result.success, true, result.success ? undefined : result.errors.join("；"));
  assert.ok(result.success);
  assert.equal(hasRegistryBindings(result.data.components), false);
  for (const component of result.data.components) {
    assert.deepEqual(component.props.data ?? component.props.geojson,
      component.type === "graph-view" ? graph : component.type === "map-2d" ? geojson : rows);
  }
});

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
