import assert from "node:assert/strict";
import { test } from "node:test";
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