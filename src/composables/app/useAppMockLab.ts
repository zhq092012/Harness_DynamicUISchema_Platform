/**
 * Mock 面板：指标表单、地图点/轨迹、视角、新增卫星、watch 同步
 */
import { computed, ref, watch, type Ref } from "vue";
import {
  satelliteInventory,
  satelliteMapData,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
} from "@/data/mockData";
import { notifyDataSourcesChanged } from "@/data/dataSources";
import { summarizeSat001, traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { parseUiSchema, type ParseUiSchemaResult, type UISchema } from "@/schema/uiSchema";

/** 地图业务点 GeoJSON Feature（Mock 联调） */
type MapGeoFeature = {
  id?: string;
  type: string;
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
};

/** 地图轨迹 Feature（Mock 联调） */
type MapTrackFeature = {
  id?: string;
  type: string;
  geometry: { type: string; coordinates: number[][] };
  properties: Record<string, unknown>;
};

/** `useAppMockLab` 入参 */
export interface UseAppMockLabOptions {
  /** 当前用于渲染的 Schema */
  activeSchema: Ref<UISchema | null>;
  /** 左侧 Schema JSON 文本 */
  schemaText: Ref<string>;
  /** 最近一次校验通过的 Schema 文本 */
  lastGoodSchemaText: Ref<string>;
  /** 主状态栏消息（联调失败时同步展示） */
  agentStatusMessage: Ref<string>;
  /**
   * 解析 schemaText 并写入渲染区。
   *
   * @param applyToView - 是否更新 activeSchema
   */
  applySchemaFromText: (applyToView?: boolean) => ParseUiSchemaResult;
}

/**
 * 本地 Mock 联调：指标/表格 DataSource 表单、地图点位与轨迹、map-2d 视角。
 * 不修改 Agent 流程，仅用于右侧 Mock 面板与示例地图验收。
 */
export function useAppMockLab(options: UseAppMockLabOptions) {
  const mockLabMessage = ref("");

  const mapViewForm = ref({
    centerLon: 116.4,
    centerLat: 39.9,
    zoom: 5,
    showSatelliteTracks: true,
  });

  const mapTrackMockForm = ref({
    satelliteId: "SAT-001",
    lng: 115.6,
    lat: 39.5,
  });

  const mapGeoMockForm = ref({
    featureId: "SAT-001",
    lng: 116.4,
    lat: 39.9,
    status: "normal",
    name: "曙光一号",
  });

  const hasMap2dInActiveSchema = computed(() =>
    Boolean(options.activeSchema.value?.components.some((c) => c.type === "map-2d")),
  );

  const hasSatelliteMapBinding = computed(() =>
    Boolean(
      options.activeSchema.value?.components.some(
        (c) => c.type === "map-2d" && c.bindings && "geojson" in c.bindings,
      ),
    ),
  );

  const hasSatelliteTrackBinding = computed(() =>
    Boolean(
      options.activeSchema.value?.components.some(
        (c) => c.type === "map-2d" && c.bindings && "tracks" in c.bindings,
      ),
    ),
  );

  /**
   * 计算已有地图业务点选项。
   * 返回 { id, label } 列表，供卫星 id 输入框 datalist 使用。
   */
  const mapGeoFeaturePickerOptions = computed(() => {
    const features = satelliteMapData.featureCollection.features as MapGeoFeature[];
    return features.map((f) => {
      const id = String(f.id ?? f.properties?.id ?? "");
      const name = String(f.properties?.name ?? id);
      return { id, label: `${id} · ${name}` };
    });
  });

  function getCommStatRow(): Record<string, unknown> | undefined {
    return satelliteTypeStats.rows.find((row) => row.category === "通信");
  }

  function getTrendLastRow(): Record<string, unknown> | undefined {
    const rows = satelliteTrend.rows;
    return rows.length > 0 ? rows[rows.length - 1] : undefined;
  }

  function getSat001Row(): Record<string, unknown> | undefined {
    return satelliteInventory.rows.find((row) => row.id === "SAT-001");
  }

  const mockForm = ref({
    total: satelliteOverview.total,
    normal: satelliteOverview.normal,
    abnormal: satelliteOverview.abnormal,
    coverage: satelliteOverview.coverage,
    commCount: Number(getCommStatRow()?.count ?? 42),
    trendNormal: Number(getTrendLastRow()?.normal ?? 132),
    trendAbnormal: Number(getTrendLastRow()?.abnormal ?? 12),
    sat001Status: String(getSat001Row()?.status ?? "正常"),
  });

  /** 将 DataSource Store 当前值写回 Mock 表单（Registry 刷新后调用）。 */
  function syncMockFormFromDataSources(): void {
    mockForm.value = {
      total: satelliteOverview.total,
      normal: satelliteOverview.normal,
      abnormal: satelliteOverview.abnormal,
      coverage: satelliteOverview.coverage,
      commCount: Number(getCommStatRow()?.count ?? 42),
      trendNormal: Number(getTrendLastRow()?.normal ?? 132),
      trendAbnormal: Number(getTrendLastRow()?.abnormal ?? 12),
      sat001Status: String(getSat001Row()?.status ?? "正常"),
    };
  }

  function normalizeMapFeatureId(raw: string): string {
    const trimmed = String(raw).trim();
    const sep = trimmed.indexOf(" · ");
    if (sep > 0) return trimmed.slice(0, sep).trim();
    return trimmed;
  }

  function findMapGeoFeature(id: string): MapGeoFeature | undefined {
    const featureId = normalizeMapFeatureId(id);
    const features = satelliteMapData.featureCollection.features as MapGeoFeature[];
    return features.find(
      (f) => String(f.id) === featureId || String(f.properties?.id) === featureId,
    );
  }

  function allocateNextMapSatelliteId(features: MapGeoFeature[]): string {
    let max = 0;
    const used = new Set<string>();
    for (const f of features) {
      const raw = String(f.id ?? f.properties?.id ?? "").trim();
      if (raw) {
        used.add(raw);
      }
      const matched = /^SAT-(\d+)$/i.exec(raw);
      if (matched) {
        max = Math.max(max, Number(matched[1]));
      }
    }
    for (let n = max + 1; n < max + 1000; n += 1) {
      const candidate = `SAT-${String(n).padStart(3, "0")}`;
      if (!used.has(candidate)) {
        return candidate;
      }
    }
    throw new Error("无法分配新的 SAT 编号：编号区间已满");
  }

  function syncMapGeoFormFromMock(): void {
    const f = findMapGeoFeature(mapGeoMockForm.value.featureId);
    if (!f || f.geometry.type !== "Point") return;
    mapGeoMockForm.value.lng = Number(f.geometry.coordinates[0] ?? 116.4);
    mapGeoMockForm.value.lat = Number(f.geometry.coordinates[1] ?? 39.9);
    mapGeoMockForm.value.status = String(f.properties.status ?? "normal");
    mapGeoMockForm.value.name = String(f.properties.name ?? "");
  }

  function findMapTrackFeature(satelliteId: string): MapTrackFeature | undefined {
    const features = satelliteMapData.trackCollection.features as MapTrackFeature[];
    return features.find((f) => String(f.properties?.id) === satelliteId);
  }

  function syncMapTrackFormFromMock(): void {
    const f = findMapTrackFeature(mapTrackMockForm.value.satelliteId);
    if (!f || f.geometry.type !== "LineString") return;
    const first = f.geometry.coordinates[0];
    if (!first) return;
    mapTrackMockForm.value.lng = Number(first[0]);
    mapTrackMockForm.value.lat = Number(first[1]);
  }

  function publishTrackCollection(): void {
    const next = JSON.parse(
      JSON.stringify(satelliteMapData.trackCollection),
    ) as typeof satelliteMapData.trackCollection;
    satelliteMapData.trackCollection = next;
    notifyDataSourcesChanged();
  }

  function applyMapTrackMockFromForm(): void {
    const satId = mapTrackMockForm.value.satelliteId;
    const features = satelliteMapData.trackCollection.features as MapTrackFeature[];
    const idx = features.findIndex((f) => String(f.properties?.id) === satId);
    if (idx < 0) return;
    const prev = features[idx];
    if (!prev || prev.geometry.type !== "LineString") return;
    const coords = prev.geometry.coordinates.map((c) => [...c]);
    if (coords[0]) {
      coords[0] = [Number(mapTrackMockForm.value.lng), Number(mapTrackMockForm.value.lat)];
    }
    features[idx] = {
      ...prev,
      geometry: { type: "LineString", coordinates: coords },
    };
    publishTrackCollection();
  }

  function publishMapFeatureCollection(): void {
    const next = JSON.parse(
      JSON.stringify(satelliteMapData.featureCollection),
    ) as typeof satelliteMapData.featureCollection;
    satelliteMapData.featureCollection = next;
    traceMapMockPipeline(1, "Mock featureCollection 已写入", {
      sat001: summarizeSat001(next),
      featureCount: next.features.length,
    });
    notifyDataSourcesChanged();
  }

  function applyMapGeoMockFromForm(): void {
    const id = normalizeMapFeatureId(mapGeoMockForm.value.featureId);
    mapGeoMockForm.value.featureId = id;
    const features = satelliteMapData.featureCollection.features as MapGeoFeature[];
    const idx = features.findIndex(
      (f) => String(f.id) === id || String(f.properties?.id) === id,
    );
    if (idx < 0) return;
    const prev = features[idx];
    if (!prev || prev.geometry.type !== "Point") return;
    const lng = Number(mapGeoMockForm.value.lng);
    const lat = Number(mapGeoMockForm.value.lat);
    features[idx] = {
      ...prev,
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: {
        ...prev.properties,
        status: mapGeoMockForm.value.status,
        name: mapGeoMockForm.value.name,
      },
    };
    publishMapFeatureCollection();
  }

  function applyMockDataFromForm(): void {
    satelliteOverview.total = Number(mockForm.value.total);
    satelliteOverview.normal = Number(mockForm.value.normal);
    satelliteOverview.abnormal = Number(mockForm.value.abnormal);
    satelliteOverview.coverage = Number(mockForm.value.coverage);

    const commRow = getCommStatRow();
    if (commRow) {
      commRow.count = Number(mockForm.value.commCount);
    }

    const sat001 = getSat001Row();
    if (sat001) {
      sat001.status = String(mockForm.value.sat001Status);
    }

    const trendLast = getTrendLastRow();
    if (trendLast) {
      trendLast.normal = Number(mockForm.value.trendNormal);
      trendLast.abnormal = Number(mockForm.value.trendAbnormal);
    }

    if (hasSatelliteMapBinding.value) {
      applyMapGeoMockFromForm();
    } else {
      notifyDataSourcesChanged();
    }
  }

  function onApplyMapGeoMockOnly(): void {
    if (!hasSatelliteMapBinding.value) {
      options.agentStatusMessage.value = "当前 Schema 未绑定 geojson，请先加载「卫星态势地图」";
      return;
    }
    applyMapGeoMockFromForm();
    const id = normalizeMapFeatureId(mapGeoMockForm.value.featureId);
    const applied = findMapGeoFeature(id);
    const c = applied?.geometry?.coordinates;
    const msg = c
      ? `已应用 ${id} → Mock 数据 [${c[0]}, ${c[1]}] status=${String(applied?.properties?.status ?? "")}`
      : `应用失败：未找到 Feature id「${id}」（可从列表选择或新增卫星）`;
    options.agentStatusMessage.value = msg;
    mockLabMessage.value = msg;
  }

  function onAddMockSatellite(): void {
    mockLabMessage.value = "";
    if (!hasSatelliteMapBinding.value) {
      mockLabMessage.value =
        "当前 Schema 未绑定 geojson，请先加载「卫星态势地图」等含地图绑定的示例。";
      return;
    }
    const nameTrimmed = mapGeoMockForm.value.name.trim();
    if (!nameTrimmed) {
      mockLabMessage.value = "请先填写卫星名称，再点「新增卫星并显示」。";
      return;
    }
    const lng = Number(mapGeoMockForm.value.lng);
    const lat = Number(mapGeoMockForm.value.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      mockLabMessage.value = "经度、纬度必须是有效数字。";
      return;
    }

    const features = satelliteMapData.featureCollection.features as MapGeoFeature[];
    let id = normalizeMapFeatureId(mapGeoMockForm.value.featureId);
    const idLooksLikeExisting = Boolean(findMapGeoFeature(id));
    const idLooksLikeSat = /^SAT-\d+$/i.test(id);
    if (!id || idLooksLikeExisting || !idLooksLikeSat) {
      id = allocateNextMapSatelliteId(features);
    }
    if (findMapGeoFeature(id)) {
      mockLabMessage.value = `id「${id}」已存在，请换用其他 id 或清空 id 以自动分配。`;
      return;
    }

    const status = mapGeoMockForm.value.status === "abnormal" ? "abnormal" : "normal";
    features.push({
      type: "Feature",
      id,
      geometry: { type: "Point", coordinates: [lng, lat] },
      properties: {
        id,
        name: nameTrimmed,
        kind: "satellite",
        satelliteType: "通信卫星",
        status,
      },
    });

    const inventoryHas = satelliteInventory.rows.some((row) => String(row.id) === id);
    if (!inventoryHas) {
      satelliteInventory.rows.push({
        id,
        name: nameTrimmed,
        type: "通信",
        status: status === "abnormal" ? "异常" : "正常",
      });
    }

    if (hasSatelliteTrackBinding.value) {
      const trackFeatures = satelliteMapData.trackCollection.features as MapTrackFeature[];
      const hasTrack = trackFeatures.some((f) => String(f.properties?.id) === id);
      if (!hasTrack) {
        trackFeatures.push({
          type: "Feature",
          id: `${id}-track`,
          geometry: {
            type: "LineString",
            coordinates: [
              [lng, lat],
              [lng + 0.25, lat + 0.12],
              [lng + 0.45, lat + 0.05],
            ],
          },
          properties: { id, name: `${nameTrimmed}轨迹` },
        });
        publishTrackCollection();
      }
    }

    publishMapFeatureCollection();
    mapGeoMockForm.value.featureId = id;
    mapGeoMockForm.value.name = nameTrimmed;
    mapGeoMockForm.value.status = status;
    mockLabMessage.value = `已新增 ${id}（${nameTrimmed}）→ [${lng}, ${lat}]，地图已刷新。`;
    options.agentStatusMessage.value = mockLabMessage.value;
  }

  function onApplyMetricsMockOnly(): void {
    mockLabMessage.value = "";
    applyMockDataFromForm();
    mockLabMessage.value = hasSatelliteMapBinding.value
      ? "已应用指标与表格 Mock。"
      : "已应用指标与表格 Mock（未改动地图点位）。";
    options.agentStatusMessage.value = mockLabMessage.value;
  }

  function onApplyMapMockBundle(): void {
    mockLabMessage.value = "";
    const parts: string[] = [];
    if (hasSatelliteMapBinding.value) {
      applyMapGeoMockFromForm();
      parts.push("业务点");
    }
    if (hasSatelliteTrackBinding.value) {
      applyMapTrackMockFromForm();
      parts.push("轨迹");
    }
    if (hasMap2dInActiveSchema.value) {
      onApplyMapViewFromForm();
      parts.push("视角");
    }
    if (parts.length === 0) {
      mockLabMessage.value = "当前 Schema 无 map-2d，无法应用地图 Mock。";
      return;
    }
    mockLabMessage.value = `已应用地图 Mock：${parts.join("、")}。`;
    options.agentStatusMessage.value = mockLabMessage.value;
  }

  function onRemoveMockMapFeature(): void {
    const id = mapGeoMockForm.value.featureId;
    const features = satelliteMapData.featureCollection.features as MapGeoFeature[];
    const idx = features.findIndex(
      (f) => String(f.id) === id || String(f.properties?.id) === id,
    );
    if (idx >= 0) {
      features.splice(idx, 1);
      publishMapFeatureCollection();
      const first = features[0];
      if (first) {
        mapGeoMockForm.value.featureId = String(first.id ?? first.properties?.id ?? "SAT-001");
      }
      syncMapGeoFormFromMock();
    }
  }

  function syncMapFormFromSchema(): void {
    const result = parseUiSchema(options.schemaText.value);
    if (!result.success) return;
    const mapComp = result.data.components.find((c) => c.type === "map-2d");
    if (!mapComp) return;
    const center = mapComp.props.center;
    if (Array.isArray(center) && center.length >= 2) {
      mapViewForm.value.centerLon = Number(center[0]);
      mapViewForm.value.centerLat = Number(center[1]);
    }
    if (typeof mapComp.props.zoom === "number") {
      mapViewForm.value.zoom = mapComp.props.zoom;
    }
    if (typeof mapComp.props.showSatelliteTracks === "boolean") {
      mapViewForm.value.showSatelliteTracks = mapComp.props.showSatelliteTracks;
    }
  }

  function onApplyMapViewFromForm(): void {
    let parsed: UISchema | null = null;
    try {
      parsed = JSON.parse(options.schemaText.value) as UISchema;
    } catch {
      options.agentStatusMessage.value = "Schema JSON 无效，无法应用地图视角";
      return;
    }
    const mapComp = parsed.components.find((c) => c.type === "map-2d");
    if (!mapComp) {
      options.agentStatusMessage.value = "当前 Schema 无 map-2d 组件";
      return;
    }
    mapComp.props.center = [mapViewForm.value.centerLon, mapViewForm.value.centerLat];
    mapComp.props.zoom = mapViewForm.value.zoom;
    mapComp.props.showSatelliteTracks = mapViewForm.value.showSatelliteTracks;
    options.schemaText.value = JSON.stringify(parsed, null, 2);
    options.lastGoodSchemaText.value = options.schemaText.value;
    options.applySchemaFromText(true);
    options.agentStatusMessage.value = `已应用地图视角 [${mapViewForm.value.centerLon}, ${mapViewForm.value.centerLat}] zoom ${mapViewForm.value.zoom}`;
  }

  function onPresetMockUpdate(): void {
    mockForm.value = {
      total: 150,
      normal: 115,
      abnormal: 8,
      coverage: 97.2,
      commCount: 55,
      trendNormal: 140,
      trendAbnormal: 15,
      sat001Status: "维护中",
    };
    applyMockDataFromForm();
  }

  /**
   * 监听地图 Feature id 与轨迹卫星 id，从 Mock 同步表单。
   * 回调不返回清理函数。
   */
  watch(
    () => mapGeoMockForm.value.featureId,
    () => {
      syncMapGeoFormFromMock();
    },
  );

  watch(
    () => mapTrackMockForm.value.satelliteId,
    () => {
      syncMapTrackFormFromMock();
    },
  );

  return {
    mockLabMessage,
    mockForm,
    mapViewForm,
    mapTrackMockForm,
    mapGeoMockForm,
    hasMap2dInActiveSchema,
    hasSatelliteMapBinding,
    hasSatelliteTrackBinding,
    mapGeoFeaturePickerOptions,
    syncMockFormFromDataSources,
    applyMockDataFromForm,
    onApplyMapGeoMockOnly,
    onAddMockSatellite,
    onApplyMetricsMockOnly,
    onApplyMapMockBundle,
    onRemoveMockMapFeature,
    syncMapFormFromSchema,
    syncMapGeoFormFromMock,
    onApplyMapViewFromForm,
    onPresetMockUpdate,
  };
}

export type AppMockLab = ReturnType<typeof useAppMockLab>;