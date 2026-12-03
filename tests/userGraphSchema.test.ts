import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseUiSchema } from "../src/schema/uiSchema.ts";

const userSchema = {
  version: "1.0",
  title: "卫星态势监控",
  components: [
    {
      id: "satellite-total",
      type: "metric-card",
      props: { title: "卫星总数", unit: "颗", status: "normal" },
      bindings: { value: { source: "satelliteOverview", path: "total" } },
    },
    {
      id: "satellite-normal",
      type: "metric-card",
      props: { title: "正常卫星", unit: "颗", status: "success" },
      bindings: { value: { source: "satelliteOverview", path: "normal" } },
    },
    {
      id: "satellite-abnormal",
      type: "metric-card",
      props: { title: "异常卫星", unit: "颗", status: "danger" },
      bindings: { value: { source: "satelliteOverview", path: "abnormal" } },
    },
    {
      id: "satellite-type-bar",
      type: "bar-chart",
      props: {
        title: "卫星类型分布",
        categoryField: "category",
        valueField: "count",
      },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
        selectedCategory: { source: "uiState", path: "selectedType" },
      },
      events: {
        "category-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
    {
      id: "satellite-inventory-table",
      type: "data-table",
      props: {
        title: "卫星列表",
        rowKey: "id",
        columns: [
          { field: "id", label: "编号" },
          { field: "name", label: "名称" },
          { field: "type", label: "类型" },
          { field: "status", label: "状态" },
        ],
      },
      bindings: {
        data: { source: "satelliteView", path: "filteredSatellites" },
        selectedRowId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "row-click": { action: "selectSatellite", args: { id: "$event.id" } },
        "clear-filter": { action: "clearSatelliteFilter" },
      },
    },
    {
      id: "satellite-communication-graph",
      type: "graph-view",
      props: {
        title: "卫星通信关系图",
        layout: "force",
        height: 520,
        fitView: true,
        showNodeLabels: true,
        showEdgeLabels: true,
        selectable: true,
        draggable: true,
        zoomable: true,
      },
      bindings: {
        data: { source: "satelliteTopologyGraph", path: "graph" },
        selectedNodeId: { source: "uiState", path: "selectedGraphNodeId" },
      },
      events: {
        "node-click": { action: "selectGraphNode", args: { id: "$event.nodeId" } },
      },
    },
  ],
};

test("用户整页 Schema（含 graph-view）应通过 parseUiSchema", () => {
  const parsed = parseUiSchema(JSON.stringify(userSchema));
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.errors.join("; "));
});