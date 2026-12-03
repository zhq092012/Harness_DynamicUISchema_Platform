import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildG6LayoutOptions,
  fingerprintGraphViewData,
  normalizeGraphViewData,
} from "../src/services/graphViewData.ts";
import {
  GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA,
  parseUiSchema,
} from "../src/schema/uiSchema.ts";

test("normalizeGraphViewData 过滤无效边并去重", () => {
  const normalized = normalizeGraphViewData({
    nodes: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    edges: [
      { id: "e1", source: "a", target: "b", label: "ok" },
      { id: "e2", source: "a", target: "missing" },
    ],
  });
  assert.equal(normalized.nodes.length, 2);
  assert.equal(normalized.edges.length, 1);
  assert.equal(normalized.edges[0]?.id, "e1");
});

test("fingerprintGraphViewData 随节点变化", () => {
  const base = normalizeGraphViewData({
    nodes: [{ id: "a", label: "A" }],
    edges: [],
  });
  const other = normalizeGraphViewData({
    nodes: [{ id: "b", label: "B" }],
    edges: [],
  });
  assert.notEqual(
    fingerprintGraphViewData(base),
    fingerprintGraphViewData(other),
  );
});

test("force 布局使用 d3-force 并开启 preventOverlap", () => {
  const options = buildG6LayoutOptions("force", { width: 800, height: 520 });
  assert.equal(options.type, "d3-force");
  assert.equal(options.preventOverlap, true);
  assert.equal(options.width, 800);
});

test("GRAPH_VIEW Schema 通过语义校验", () => {
  const parsed = parseUiSchema(JSON.stringify(GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const graph = parsed.data.components[0];
  assert.equal(graph.type, "graph-view");
  assert.equal(graph.bindings?.data?.path, "graph");
  assert.equal(graph.events?.["node-click"]?.action, "selectGraphNode");
});