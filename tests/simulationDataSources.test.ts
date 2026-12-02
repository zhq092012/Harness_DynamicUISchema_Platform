import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getBindablePathsForSource,
  isRegisteredDataSource,
} from "../src/manifests/dataSourceCatalog.ts";

test("simulationState 与 simulationMapView 已注册", () => {
  assert.equal(isRegisteredDataSource("simulationState"), true);
  assert.equal(isRegisteredDataSource("simulationMapView"), true);
  assert.ok(getBindablePathsForSource("simulationState").includes("currentTime"));
  assert.ok(getBindablePathsForSource("simulationMapView").includes("featureCollection"));
});