/**
 * 验证地图 Mock 数据链路
 */
import { satelliteMapData } from "../src/data/mockData.ts";
import { notifyDataSourcesChanged, dataSourceBindRevision } from "../src/data/dataSources.ts";
import { mergeBoundProps } from "../src/runtime/BindingEngine.ts";
import { summarizeSat001 } from "../src/dev/mapMockDataTrace.ts";

/**
 * 获取卫星地图数据
 */
const features = satelliteMapData.featureCollection.features as Array<{
  id?: string;
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
}>;

/**
 * 找到 SAT-001 数据
 */
const idx = features.findIndex((f) => String(f.id) === "SAT-001");
if (idx < 0) throw new Error("SAT-001 not in mock");
/**
 * 修改 SAT-001 数据
 */
features[idx] = {
  ...features[idx],
  geometry: { type: "Point", coordinates: [121, 30] },
  properties: { ...features[idx].properties, status: "abnormal", name: "曙光一号" },
};
/**
 * 更新卫星地图数据
 */
satelliteMapData.featureCollection = JSON.parse(
  JSON.stringify(satelliteMapData.featureCollection),
);

/**
 * 打印第一步结果
 */
console.log("[verify] step1 mock", summarizeSat001(satelliteMapData.featureCollection));
/**
 * 通知数据源变化
 */
notifyDataSourcesChanged();
/**
 * 打印第二步结果
 */
console.log("[verify] step2 revision", dataSourceBindRevision.value);

/**
 * 合并绑定属性
 */
const bound = mergeBoundProps(
  "map-2d",
  { title: "t", center: [116.4, 39.9], zoom: 5 },
  { geojson: { source: "satelliteMapData", path: "featureCollection" } },
);
/**
 * 获取 GeoJSON 数据
 */
const geojson = bound.props.geojson as { features: unknown[] };
console.log("[verify] step4 binding", summarizeSat001(geojson), "errors", bound.errors);
/**
 * 打印第四步结果
 */
const sat = summarizeSat001(geojson);
/**
 * 检查坐标是否匹配
 */
if (sat?.coordinates?.[0] !== 121 || sat?.coordinates?.[1] !== 30) {
  process.exitCode = 1;
  console.error("FAIL: binding coordinates mismatch");
} else {
  console.log("OK: steps 1–4");
}