import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeAgentUiSchema } from "../src/schema/normalizeAgentSchema.ts";
import { parseUiSchema } from "../src/schema/uiSchema.ts";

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