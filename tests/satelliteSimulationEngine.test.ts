import assert from "node:assert/strict";
import { test } from "node:test";
import { simulationState, simulationMapView } from "../src/data/simulationState.ts";
import {
  interpolateAlongLine,
  refreshSimulationMapView,
  simulationProgress,
  truncateTrackCoordinates,
} from "../src/services/satelliteSimulationEngine.ts";

test("interpolateAlongLine 端点与中点", () => {
  const line = [
    [0, 0],
    [10, 0],
    [10, 10],
  ] as [number, number][];
  assert.deepEqual(interpolateAlongLine(line, 0), [0, 0]);
  assert.deepEqual(interpolateAlongLine(line, 1), [10, 10]);
  const mid = interpolateAlongLine(line, 0.5);
  assert.ok(Math.abs(mid[0] - 10) < 1e-6 && Math.abs(mid[1] - 0) < 1e-6);
});

test("truncateTrackCoordinates 随进度变长", () => {
  const line = [
    [0, 0],
    [10, 0],
    [20, 0],
  ] as [number, number][];
  const short = truncateTrackCoordinates(line, 0.25);
  const long = truncateTrackCoordinates(line, 0.75);
  assert.ok(short.length <= long.length);
});

test("refreshSimulationMapView 在 t=0 与 t=end 生成可绑定集合", () => {
  simulationState.currentTime = simulationState.startTime;
  refreshSimulationMapView();
  const startCount = simulationMapView.featureCollection.features.length;
  assert.ok(startCount > 0);

  simulationState.currentTime = simulationState.endTime;
  refreshSimulationMapView();
  assert.ok(simulationMapView.trackCollection.features.length > 0);
  assert.equal(simulationProgress(simulationState.currentTime), 1);
});

test("simulationProgress 钳制在 0~1", () => {
  assert.equal(simulationProgress(simulationState.startTime - 100), 0);
  assert.equal(simulationProgress(simulationState.endTime + 100), 1);
});