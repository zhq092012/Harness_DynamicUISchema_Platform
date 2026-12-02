/**
 * 链路步骤 1–4 自动化冒烟（无 MapLibre / 浏览器）。
 */
import { satelliteMapData } from "../src/data/mockData.ts";
import { notifyDataSourcesChanged, dataSourceBindRevision } from "../src/data/dataSources.ts";
import { mergeBoundProps } from "../src/runtime/BindingEngine.ts";
import { summarizeSat001 } from "../src/dev/mapMockDataTrace.ts";

const features = satelliteMapData.featureCollection.features as Array<{
  id?: string;
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
}>;

const idx = features.findIndex((f) => String(f.id) === "SAT-001");
if (idx < 0) throw new Error("SAT-001 not in mock");
features[idx] = {
  ...features[idx],
  geometry: { type: "Point", coordinates: [121, 30] },
  properties: { ...features[idx].properties, status: "abnormal", name: "曙光一号" },
};
satelliteMapData.featureCollection = JSON.parse(
  JSON.stringify(satelliteMapData.featureCollection),
);

console.log("[verify] step1 mock", summarizeSat001(satelliteMapData.featureCollection));
notifyDataSourcesChanged();
console.log("[verify] step2 revision", dataSourceBindRevision.value);

const bound = mergeBoundProps(
  "map-2d",
  { title: "t", center: [116.4, 39.9], zoom: 5 },
  { geojson: { source: "satelliteMapData", path: "featureCollection" } },
);
const geojson = bound.props.geojson as { features: unknown[] };
console.log("[verify] step4 binding", summarizeSat001(geojson), "errors", bound.errors);
const sat = summarizeSat001(geojson);
if (sat?.coordinates?.[0] !== 121 || sat?.coordinates?.[1] !== 30) {
  process.exitCode = 1;
  console.error("FAIL: binding coordinates mismatch");
} else {
  console.log("OK: steps 1–4");
}