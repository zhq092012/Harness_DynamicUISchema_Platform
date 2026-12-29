import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCAL_EXAMPLE_JSON_BY_ID } from "../src/composables/app/localExamplePresets.ts";
import { resolveAction } from "../src/runtime/ActionRegistry.ts";
import { simulationMapView, simulationState } from "../src/data/simulationState.ts";
import {
  MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA,
  MAP_2D_LINKAGE_TRACKS_UI_SCHEMA,
  MAP_2D_LINKAGE_UI_SCHEMA,
  parseUiSchema,
} from "../src/schema/uiSchema.ts";

function mapComponent(schema: ReturnType<typeof parseUiSchema> & { success: true }) {
  return schema.data.components.find((c) => c.id === "satellite-map");
}

test("场景A 联动 Schema 无轨迹", () => {
  const raw = JSON.stringify(MAP_2D_LINKAGE_UI_SCHEMA);
  const parsed = parseUiSchema(raw);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const map = mapComponent(parsed);
  assert.ok(map);
  assert.equal(map.props.showSatelliteTracks, false);
  assert.equal(map.bindings?.tracks, undefined);
  assert.equal(
    parsed.data.components.some((c) => c.type === "simulation-timeline"),
    false,
  );
});

test("场景B 静态轨迹 Schema", () => {
  const raw = JSON.stringify(MAP_2D_LINKAGE_TRACKS_UI_SCHEMA);
  const parsed = parseUiSchema(raw);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const map = mapComponent(parsed);
  assert.ok(map?.bindings?.tracks);
  assert.equal(map.props.showSatelliteTracks, true);
  assert.equal(
    parsed.data.components.some((c) => c.type === "simulation-timeline"),
    false,
  );
});

test("场景C 动态 Schema 含时间轴与 simulationMapView", () => {
  const raw = JSON.stringify(MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA);
  const parsed = parseUiSchema(raw);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const map = mapComponent(parsed);
  assert.equal(map?.bindings?.geojson?.source, "simulationMapView");
  assert.equal(map?.bindings?.tracks?.source, "simulationMapView");
  const timeline = parsed.data.components.find((c) => c.type === "simulation-timeline");
  assert.ok(timeline);
  assert.equal(timeline?.events?.play?.action, "playSimulation");
});

test("本地地图时间轴示例可加载，拖动动作更新仿真地图", () => {
  const parsed = parseUiSchema(LOCAL_EXAMPLE_JSON_BY_ID["map-simulation"]);
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.ok(parsed.data.components.some((c) => c.type === "map-2d"));
  assert.ok(parsed.data.components.some((c) => c.type === "simulation-timeline"));
  const seek = resolveAction("setSimulationTime");
  assert.ok(seek);
  const midpoint = (simulationState.startTime + simulationState.endTime) / 2;
  seek.execute({ time: midpoint });
  assert.equal(simulationState.currentTime, midpoint);
  assert.ok(simulationMapView.featureCollection.features.length > 0);
  assert.ok(simulationMapView.trackCollection.features.length > 0);
  resolveAction("resetSimulation")?.execute({});
});
