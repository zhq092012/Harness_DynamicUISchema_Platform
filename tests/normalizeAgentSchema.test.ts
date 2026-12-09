import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coerceRawAgentUiSchema,
  normalizeAgentUiSchema,
} from "../src/schema/normalizeAgentSchema.ts";
import { parseUiSchema, parseUiSchemaStructure } from "../src/schema/uiSchema.ts";

test("移除 bindings 与 props 重复的 min/max", () => {
  const raw = {
    version: "1.0" as const,
    title: "测试",
    components: [
      {
        id: "time-slider",
        type: "time-slider",
        props: {
          title: "时间轴",
          min: 0,
          max: 60000,
        },
        bindings: {
          min: { source: "simulationState", path: "startTime" },
          max: { source: "simulationState", path: "endTime" },
          value: { source: "simulationState", path: "currentTime" },
          isPlaying: { source: "simulationState", path: "isPlaying" },
          playbackSpeed: { source: "simulationState", path: "playbackSpeed" },
        },
        events: {
          play: { action: "playSimulation" },
          pause: { action: "pauseSimulation" },
        },
      },
    ],
  };

  const normalized = normalizeAgentUiSchema(raw);
  assert.equal("min" in normalized.components[0].props, false);
  assert.equal("max" in normalized.components[0].props, false);

  const parsed = parseUiSchema(JSON.stringify(normalized));
  assert.equal(parsed.success, true);
});

test("含 time-slider 时将 Map2D 轨迹切到 simulationMapView", () => {
  const raw = {
    version: "1.0" as const,
    title: "动态",
    components: [
      {
        id: "map",
        type: "map-2d",
        props: { title: "地图", showSatelliteTracks: false },
        bindings: {
          geojson: { source: "satelliteMapData", path: "featureCollection" },
          tracks: { source: "satelliteMapData", path: "trackCollection" },
        },
      },
      {
        id: "tl",
        type: "time-slider",
        props: { title: "t" },
        bindings: {
          min: { source: "simulationState", path: "startTime" },
          max: { source: "simulationState", path: "endTime" },
          value: { source: "simulationState", path: "currentTime" },
          isPlaying: { source: "simulationState", path: "isPlaying" },
          playbackSpeed: { source: "simulationState", path: "playbackSpeed" },
        },
      },
    ],
  };

  const normalized = normalizeAgentUiSchema(raw);
  const map = normalized.components.find((c) => c.id === "map");
  assert.equal(map?.bindings?.geojson?.source, "simulationMapView");
  assert.equal(map?.bindings?.tracks?.source, "simulationMapView");
  assert.equal(map?.props.showSatelliteTracks, true);
});

test("Agent 误用 name 无 id 时 coerce 后可通过结构校验", () => {
  const raw = {
    version: "1.0",
    title: "卫星态势页面",
    components: [
      {
        type: "metric-card",
        name: "指标卡片",
        props: { title: "卫星总数", unit: "颗", status: "normal" },
        bindings: { value: { source: "satelliteOverview", path: "total" } },
      },
      {
        type: "metric-card",
        name: "指标卡片",
        props: { title: "正常卫星数", unit: "颗", status: "success" },
        bindings: { value: { source: "satelliteOverview", path: "normal" } },
      },
      {
        type: "metric-card",
        name: "指标卡片",
        props: { title: "异常卫星数", unit: "颗", status: "danger" },
        bindings: { value: { source: "satelliteOverview", path: "abnormal" } },
      },
      {
        type: "bar-chart",
        name: "柱状图",
        props: {
          title: "卫星类型分布",
          categoryField: "category",
          valueField: "count",
          orientation: "vertical",
        },
        bindings: {
          data: { source: "satelliteTypeStats", path: "rows" },
          selectedCategory: { source: "uiState", path: "selectedType" },
        },
      },
      {
        type: "data-table",
        name: "数据表格",
        props: {
          title: "卫星列表",
          rowKey: "id",
          columns: [{ field: "id", label: "编号" }],
        },
        bindings: {
          data: { source: "satelliteView", path: "filteredSatellites" },
          selectedRowId: { source: "uiState", path: "selectedSatelliteId" },
        },
      },
    ],
  };

  const coerced = coerceRawAgentUiSchema(raw) as { components: { id: string; name?: string }[] };
  assert.equal(coerced.components[0].id, "metric-card-total");
  assert.equal(coerced.components[0].name, undefined);

  const structured = parseUiSchemaStructure(JSON.stringify(raw));
  assert.equal(structured.success, true);

  const parsed = parseUiSchema(JSON.stringify(raw));
  assert.equal(parsed.success, true);
});