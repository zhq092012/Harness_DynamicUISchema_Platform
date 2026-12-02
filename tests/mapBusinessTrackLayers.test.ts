import assert from "node:assert/strict";
import test from "node:test";
import type { FeatureCollection } from "geojson";
import {
  fingerprintTrackCollection,
  normalizeBusinessTrackGeoJson,
} from "../src/services/mapBusinessTrackLayers.ts";

const sampleTracks: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "TRACK-SAT-001",
      geometry: {
        type: "LineString",
        coordinates: [
          [116.0, 39.0],
          [116.4, 39.9],
        ],
      },
      properties: {
        id: "SAT-001",
        kind: "satellite-track",
        name: "曙光一号轨迹",
      },
    },
  ],
};

test("normalizeBusinessTrackGeoJson 接受 FeatureCollection", () => {
  const out = normalizeBusinessTrackGeoJson(sampleTracks);
  assert.equal(out.features.length, 1);
});

test("normalizeBusinessTrackGeoJson 非法输入返回空集合", () => {
  const out = normalizeBusinessTrackGeoJson({ type: "Point" });
  assert.equal(out.features.length, 0);
});

test("fingerprintTrackCollection 随 LineString 坐标变化", () => {
  const a = fingerprintTrackCollection(sampleTracks);
  const mutated = JSON.parse(JSON.stringify(sampleTracks)) as FeatureCollection;
  const line = mutated.features[0]?.geometry;
  if (line && line.type === "LineString") {
    line.coordinates[0] = [117.0, 40.0];
  }
  const b = fingerprintTrackCollection(mutated);
  assert.notEqual(a, b);
});

test("fingerprintTrackCollection 不同卫星 id 指纹不同", () => {
  const other = JSON.parse(JSON.stringify(sampleTracks)) as FeatureCollection;
  const props = other.features[0]?.properties as Record<string, string>;
  props.id = "SAT-002";
  assert.notEqual(
    fingerprintTrackCollection(sampleTracks),
    fingerprintTrackCollection(other),
  );
});