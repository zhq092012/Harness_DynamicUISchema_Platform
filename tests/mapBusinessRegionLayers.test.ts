import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeatureCollection } from "geojson";
import {
  buildBusinessRegionLabelFilter,
  fingerprintRegionCollection,
  normalizeBusinessRegionGeoJson,
  regionFeatureIdExpression,
} from "../src/services/mapBusinessRegionLayers.ts";
import { MAP_2D_REGIONS_UI_SCHEMA, parseUiSchema } from "../src/schema/uiSchema.ts";

const sampleRegions: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      id: "AREA-001",
      properties: { id: "AREA-001", name: "A", color: "#3388ff" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
    },
    {
      type: "Feature",
      id: "AREA-002",
      properties: { id: "AREA-002", name: "B", color: "#ef4444" },
      geometry: {
        type: "MultiPolygon",
        coordinates: [
          [
            [
              [2, 0],
              [3, 0],
              [3, 1],
              [2, 1],
              [2, 0],
            ],
          ],
        ],
      },
    },
  ],
};

test("normalizeBusinessRegionGeoJson 接受 Polygon/MultiPolygon", () => {
  const normalized = normalizeBusinessRegionGeoJson(sampleRegions);
  assert.equal(normalized.features.length, 2);
});

test("regionFeatureIdExpression 合并 properties 与 feature id", () => {
  const expr = regionFeatureIdExpression();
  assert.equal(expr[0], "coalesce");
  assert.equal(expr[1]?.[0], "to-string");
});

test("buildBusinessRegionLabelFilter 的 all 子项为完整表达式", () => {
  const filter = buildBusinessRegionLabelFilter();
  assert.ok(Array.isArray(filter));
  assert.equal(filter![0], "all");
  assert.equal((filter as unknown[])[1]?.[0], "in");
  assert.equal((filter as unknown[])[2]?.[0], "!=");
});

test("fingerprintRegionCollection 区分区域", () => {
  const a = fingerprintRegionCollection(sampleRegions);
  assert.ok(a.includes("AREA-001"));
  assert.ok(a.includes("MultiPolygon"));
});

test("MAP_2D_REGIONS Schema 通过语义校验", () => {
  const parsed = parseUiSchema(JSON.stringify(MAP_2D_REGIONS_UI_SCHEMA));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const map = parsed.data.components[0];
  assert.equal(map.bindings?.regions?.path, "regionCollection");
  assert.equal(map.events?.["region-click"]?.action, "selectRegion");
});