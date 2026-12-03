import assert from "node:assert/strict";
import { test } from "node:test";
import { MAP_2D_LINKAGE_UI_SCHEMA } from "../src/schema/uiSchema.ts";
import { applySchemaOperations } from "../src/schema/schemaOperationApply.ts";
import { planRegionMapUpdate } from "../src/schema/schemaRegionMapRepair.ts";
import { parseUiSchema } from "../src/schema/uiSchema.ts";

test("planRegionMapUpdate 为 map-2d 增加区域绑定与 region-click", () => {
  const plan = planRegionMapUpdate(MAP_2D_LINKAGE_UI_SCHEMA);
  assert.equal(plan.operations.length, 1);
  const repaired = applySchemaOperations(MAP_2D_LINKAGE_UI_SCHEMA, plan.operations);
  const parsed = parseUiSchema(JSON.stringify(repaired));
  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  const map = parsed.data.components.find((c) => c.type === "map-2d");
  assert.equal(map?.props.showRegions, true);
  assert.equal(map?.bindings?.regions?.path, "regionCollection");
  assert.equal(map?.events?.["region-click"]?.action, "selectRegion");
});