/**
 * 云图准备态：查询入参、结果解析、选择同步和确认校验。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  anomaliesToMapCollections,
  buildCloudMapAnomalyQuery,
  canSubmitCloudMapQuery,
  confirmCloudMapAnalysis,
  parseCloudMapQueryResult,
  syncSelectionFromList,
  syncSelectionFromMapClick,
} from "../src/cloudmap/cloudMapAdapter.ts";
import { cloudMapAnomalyQuerySchema } from "../src/cloudmap/cloudMapQuerySchema.ts";
import type { CloudMapAnomalyView, CloudMapQueryContext, CloudMapQueryForm } from "../src/cloudmap/cloudMapTypes.ts";

const form: CloudMapQueryForm = {
  userQuery: "分析某区域近期异常活动",
  anomalyTypes: ["EVENT", "TRAJECTORY"],
  timeStart: "2026-12-01T00:00:00Z",
  timeEnd: "2026-12-11T00:00:00Z",
  keyword: "边境",
  useBbox: true,
  west: "50",
  south: "20",
  east: "60",
  north: "30",
  aircraftTypes: "F-16",
  minThreatScore: "30",
};

/**
 * @param anomalyId - 稳定 ID
 * @param anomalyType - 类别
 * @param mapRenderable - 是否有可画坐标
 */
function anomaly(anomalyId: string, anomalyType: "EVENT" | "TRAJECTORY", mapRenderable: boolean): CloudMapAnomalyView {
  return {
    anomalyId,
    anomalyType,
    title: anomalyId,
    summary: "摘要",
    observedAt: "2026-12-02T09:12:03.024Z",
    location: mapRenderable && anomalyType === "EVENT" ? { type: "Point", coordinates: [55.02, 25.29] } : "伊朗区域",
    entity: null,
    geometry:
      mapRenderable && anomalyType === "TRAJECTORY"
        ? { type: "LineString", coordinates: [[55.02, 25.29], [55.1, 25.3]] }
        : null,
    trackPoints: [],
    scores: { ruleScore: null, confidence: 60, threatScore: 50, deviationScore: null, threatLevel: "MEDIUM" },
    source: { system: anomalyType === "EVENT" ? "anomaly_event" : "trajectory", recordId: "663", mock: true },
    display: { mapRenderable, geometryKind: mapRenderable ? (anomalyType === "EVENT" ? "point" : "track") : "none" },
    raw: { articleId: "663" },
  };
}

/**
 * @param items - 放入成功 envelope 的原始记录
 */
function successEnvelope(items: unknown[]) {
  return {
    contractVersion: "0.1.0",
    requestId: "req_test",
    status: "success",
    data: {
      items,
      page: 1,
      pageSize: 100,
      total: items.length,
      hasMore: false,
      querySnapshotId: "qs_test",
      query: { anomalyTypes: ["EVENT", "TRAJECTORY"], timeRange: null, region: null },
    },
    meta: { source: "cloudmap-mock-fixture", mock: true, datasetVersion: "fixture-1", generatedAt: "2026-12-11T01:00:00Z", warnings: [] },
    error: null,
  };
}

test("查询参数只包含工具 schema 中的字段", () => {
  const built = buildCloudMapAnomalyQuery(form);
  assert.equal(built.ok, true);
  if (!built.ok) return;
  assert.equal(built.query.keyword, "边境");
  assert.deepEqual(built.query.region, { type: "bbox", bbox: [50, 20, 60, 30] });
  assert.deepEqual(built.query.aircraftTypes, ["F-16"]);
  assert.equal(built.query.minThreatScore, 30);
  assert.equal("userQuery" in built.query, false);
  const rejected = cloudMapAnomalyQuerySchema.safeParse({ ...built.query, unknownFilter: true });
  assert.equal(rejected.success, false);
});

test("查询成功、空结果和错误状态", () => {
  const event = anomaly("anom_evt_663", "EVENT", true);
  const ok = parseCloudMapQueryResult(successEnvelope([toRaw(event)]), formQuery());
  assert.equal(ok.status, "success");
  if (ok.status !== "success") return;
  assert.equal(ok.items[0]?.anomalyId, "anom_evt_663");
  assert.equal(ok.context.mock, true);
  const liveFlag = parseCloudMapQueryResult(
    {
      ...successEnvelope([toRaw(event)]),
      meta: { source: "upstream", mock: false, datasetVersion: "live-1", warnings: [] },
    },
    formQuery(),
  );
  assert.equal(liveFlag.status, "success");
  if (liveFlag.status !== "success") return;
  assert.equal(liveFlag.context.mock, false);
  assert.equal(liveFlag.context.source, "upstream");

  const empty = parseCloudMapQueryResult(successEnvelope([]), formQuery());
  assert.equal(empty.status, "empty");

  const failed = parseCloudMapQueryResult(
    { status: "error", data: null, error: { code: "INVALID_FILTER", message: "timeRange.start must be earlier than timeRange.end" } },
    formQuery(),
  );
  assert.equal(failed.status, "error");
  if (failed.status !== "error") return;
  assert.equal(failed.code, "INVALID_FILTER");
});

test("地图和列表用同一个 anomalyId 切换选择", () => {
  const initial = { selectedAnomalyIds: [] as string[], focusedAnomalyId: null };
  const fromList = syncSelectionFromList(initial, "anom_evt_663");
  assert.deepEqual(fromList.selectedAnomalyIds, ["anom_evt_663"]);
  const fromMap = syncSelectionFromMapClick(fromList, "anom_evt_663");
  assert.deepEqual(fromMap.selectedAnomalyIds, []);
  assert.equal(fromMap.focusedAnomalyId, "anom_evt_663");
  const added = syncSelectionFromMapClick(fromMap, "anom_track_1");
  assert.deepEqual(added.selectedAnomalyIds, ["anom_track_1"]);
});

test("没有坐标的异常不上图，有坐标的点和线保留经纬度", () => {
  const collections = anomaliesToMapCollections([
    anomaly("anom_evt_663", "EVENT", true),
    anomaly("anom_evt_text", "EVENT", false),
    anomaly("anom_track_1", "TRAJECTORY", true),
  ]);
  assert.equal(collections.points.features.length, 2);
  assert.equal(collections.points.features[0]?.properties?.marker, "event");
  assert.equal(collections.points.features[1]?.properties?.marker, "aircraft");
  assert.deepEqual(collections.points.features[0]?.geometry, { type: "Point", coordinates: [55.02, 25.29] });
  assert.equal(collections.tracks.features[0]?.properties?.id, "anom_track_1");
  assert.equal(collections.points.features[0]?.properties?.id, "anom_evt_663");
  const selected = syncSelectionFromList(
    { selectedAnomalyIds: [], focusedAnomalyId: null },
    String(collections.points.features[0]?.properties?.id),
  );
  assert.deepEqual(selected.selectedAnomalyIds, ["anom_evt_663"]);
  assert.deepEqual(collections.unmappedIds, ["anom_evt_text"]);
});

test("未选择、重复确认和查询进行中都不能开始", () => {
  const context: CloudMapQueryContext = {
    tool: "query_cloudmap_anomalies",
    querySnapshotId: "qs_test",
    filters: formQuery(),
    source: "cloudmap-mock-fixture",
    mock: true,
    datasetVersion: "fixture-1",
    warnings: [],
    total: 1,
    hasMore: false,
  };
  const base = {
    scenarioId: "cloudmap",
    userQuery: "分析某区域近期异常活动",
    queryStatus: "success" as const,
    context,
    anomalies: [anomaly("anom_evt_663", "EVENT", true)],
    selectedAnomalyIds: [] as string[],
    existingHandoff: null,
    pending: false,
    now: "2026-12-11T01:05:00Z",
    preparationId: "prep_1",
    selectionId: "sel_1",
  };
  assert.equal(confirmCloudMapAnalysis(base).ok, false);
  const tooMany = confirmCloudMapAnalysis({
    ...base,
    selectedAnomalyIds: Array.from({ length: 101 }, (_, index) => `anom_${index}`),
    anomalies: Array.from({ length: 101 }, (_, index) => anomaly(`anom_${index}`, "EVENT", false)),
  });
  assert.equal(tooMany.ok, false);
  if (!tooMany.ok) {
    assert.equal(tooMany.reason, "too-many");
  }
  const confirmed = confirmCloudMapAnalysis({ ...base, selectedAnomalyIds: ["anom_evt_663"] });
  assert.equal(confirmed.ok, true);
  if (!confirmed.ok) return;
  assert.deepEqual(confirmed.handoff.nextToolInput.selectedAnomalyIds, ["anom_evt_663"]);
  assert.equal(confirmed.handoff.source.mock, true);
  const duplicate = confirmCloudMapAnalysis({
    ...base,
    selectedAnomalyIds: ["anom_evt_663"],
    existingHandoff: confirmed.handoff,
  });
  assert.equal(duplicate.ok, false);
  if (duplicate.ok) return;
  assert.equal(duplicate.reason, "already-confirmed");
  const pending = confirmCloudMapAnalysis({ ...base, selectedAnomalyIds: ["anom_evt_663"], pending: true });
  assert.equal(pending.ok, false);
  assert.equal(canSubmitCloudMapQuery("loading"), false);
  assert.equal(canSubmitCloudMapQuery("success"), true);
  const again = confirmCloudMapAnalysis({
    ...base,
    selectedAnomalyIds: ["anom_evt_663"],
    existingHandoff: null,
    preparationId: "prep_2",
    selectionId: "sel_2",
  });
  assert.equal(again.ok, true);
  if (!again.ok) return;
  assert.equal(again.handoff.preparationId, "prep_2");
  assert.equal(again.handoff.nextTool, "get_cloudmap_intent_candidates");
  assert.equal("call" in again.handoff, false);
});

/**
 * @returns 测试用的已校验查询
 */
function formQuery() {
  const built = buildCloudMapAnomalyQuery(form);
  if (!built.ok) {
    throw new Error(built.errors.join("；"));
  }
  return built.query;
}

/**
 * @param item - 视图模型
 * @returns 接近工具响应的记录
 */
function toRaw(item: CloudMapAnomalyView): Record<string, unknown> {
  return { ...item };
}
