import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildG6LayoutOptions,
  fingerprintGraphViewData,
  normalizeGraphViewData,
} from "../src/services/graphViewData.ts";
import {
  buildGraphHighlightStates,
  buildGraphSelectionStates,
  graphViewG6ElementOptions,
  matchGraphSearchNodeIds,
} from "../src/services/graphViewG6.ts";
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

test("选中节点时直接关联节点与关联边一起高亮，其余弱化", () => {
  const states = buildGraphSelectionStates({
    nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
    edges: [
      { id: "e1", source: "a", target: "b" },
      { id: "e2", source: "c", target: "a" },
      { id: "e3", source: "b", target: "d" },
    ],
  }, "a");
  assert.deepEqual(states, {
    a: ["selected"],
    b: ["neighbor"],
    c: ["neighbor"],
    d: ["inactive"],
    e1: ["selected"],
    e2: ["selected"],
    e3: ["inactive"],
  });
});

test("未选中或选中节点不存在时所有元素保持默认状态", () => {
  const data = {
    nodes: [{ id: "a" }, { id: "b" }],
    edges: [{ id: "e1", source: "a", target: "b" }],
  };
  assert.deepEqual(buildGraphSelectionStates(data, null), {
    a: [], b: [], e1: [],
  });
  assert.deepEqual(buildGraphSelectionStates(data, "missing"), {
    a: [], b: [], e1: [],
  });
});

test("检索按节点名称/ID匹配，并按检索深度高亮层级关系", () => {
  const data = {
    nodes: [
      { id: "a", data: { harnessLabel: "轨迹断点" } },
      { id: "b", data: { harnessLabel: "一跳节点" } },
      { id: "c", data: { harnessLabel: "二跳节点" } },
      { id: "d", data: { harnessLabel: "三跳节点" } },
    ],
    edges: [
      { id: "e1", source: "a", target: "b" },
      { id: "e2", source: "b", target: "c" },
      { id: "e3", source: "c", target: "d" },
    ],
  };
  assert.deepEqual(matchGraphSearchNodeIds(data, "轨迹"), ["a"]);
  assert.deepEqual(buildGraphHighlightStates(data, { searchQuery: "轨迹", searchDepth: 1 }), {
    a: ["selected"], b: ["neighbor"], c: ["inactive"], d: ["inactive"],
    e1: ["selected"], e2: ["inactive"], e3: ["inactive"],
  });
  assert.deepEqual(buildGraphHighlightStates(data, { searchQuery: "轨迹", searchDepth: 2 }), {
    a: ["selected"], b: ["neighbor"], c: ["neighbor"], d: ["inactive"],
    e1: ["selected"], e2: ["selected"], e3: ["inactive"],
  });
  assert.deepEqual(buildGraphHighlightStates(data, { searchQuery: "轨迹", searchDepth: 5 }), {
    a: ["selected"], b: ["neighbor"], c: ["neighbor"], d: ["neighbor"],
    e1: ["selected"], e2: ["selected"], e3: ["selected"],
  });
});

test("检索与选中同时存在时合并高亮", () => {
  const states = buildGraphHighlightStates({
    nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
    edges: [
      { id: "e1", source: "a", target: "b" },
      { id: "e2", source: "c", target: "d" },
    ],
  }, { selectedNodeId: "c", searchQuery: "a", searchDepth: 1 });
  assert.deepEqual(states, {
    a: ["selected"], b: ["neighbor"], c: ["selected"], d: ["neighbor"],
    e1: ["selected"], e2: ["selected"],
  });
});

test("无匹配检索结果时不弱化图谱", () => {
  const states = buildGraphHighlightStates({
    nodes: [{ id: "a" }, { id: "b" }],
    edges: [{ id: "e1", source: "a", target: "b" }],
  }, { searchQuery: "不存在" });
  assert.deepEqual(states, { a: [], b: [], e1: [] });
});

test("关联节点具备独立高亮样式", () => {
  const nodeStates = graphViewG6ElementOptions().node.state as Record<string, Record<string, unknown>>;
  assert.equal(nodeStates.neighbor?.stroke, nodeStates.selected?.stroke);
  assert.equal(nodeStates.neighbor?.halo, true);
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