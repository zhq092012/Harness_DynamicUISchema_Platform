import assert from "node:assert/strict";
import test from "node:test";
import type { FeatureCollection } from "geojson";
import { parseMapReplay, replayPoint, replayTracks } from "../shared/mapReplay.ts";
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
test("轨迹点按各段的时间插值，段间空档不生成位置", () => {
  const replay = parseMapReplay({ mode: "points", segments: [
    { points: [{ coordinate: [0, 0], time: 0 }, { coordinate: [4, 2], time: 2000 }] },
    { points: [{ coordinate: [9, 5], time: 4000 }, { coordinate: [11, 7], time: 6000 }] },
  ] });
  assert.ok(replay.segments);
  const [first, second] = replay.segments;
  assert.deepEqual(replayPoint(first, 1000), [2, 1]);
  assert.equal(replayPoint(first, 3000), undefined);
  assert.equal(replayPoint(second, 3000), undefined);
  assert.deepEqual(replayPoint(second, 6000), [11, 7]);
  assert.notEqual(first.color, second.color);
});

test("原始 MultiLineString 保留各段坐标与时标，等高线可随区域输入", () => {
  const geometry = { type: "MultiLineString", coordinates: [[[0, 0], [2, 2]], [[6, 6], [8, 8]]] };
  const geojson = { type: "Feature", geometry, properties: { times: [[0, 1000], [3000, 4500]] } };
  const replay = parseMapReplay({ mode: "geojson", geojson,
    regions: { type: "FeatureCollection", features: [{ type: "Feature", geometry }] },
  });
  assert.ok(replay.segments);
  assert.deepEqual(replayTracks(replay.segments).features.map(feature => feature.geometry.coordinates), geometry.coordinates);
  assert.deepEqual(replay.segments[1].times, [3000, 4500]);
  assert.equal(replay.data.regions?.features[0].geometry.type, "MultiLineString");
  assert.equal(normalizeBusinessTrackGeoJson(geometry).features.length, 2);
  assert.ok(parseMapReplay({ mode: "geojson", geojson: {
    ...geojson, properties: { times: [[0, 1000], [3000]] },
  } }).error);
  const untimed = parseMapReplay({ mode: "geojson", geojson: geometry });
  assert.equal(untimed.hasTimes, false);
  assert.deepEqual(untimed.segments?.[1].times, [2000, 3000]);
});
