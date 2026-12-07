<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { createAgentClient, describeAgentClientMode } from "@/agent/createAgentClient";
import { isHarnessConversationId } from "@/agent/conversationId";
import {
  appendSchemaVersion,
  ensureConversationState,
  getPreviousSchemaText,
  loadSessionSchemaStore,
  resetConversationPageState,
  saveSessionSchemaStore,
  setActiveConversation,
  type SchemaVersionRecord,
  type SessionSchemaStore,
} from "@/agent/sessionSchemaStore";
import { findLatestSchemaInMessages } from "@/agent/tryExtractSchemaFromMessage";
import {
  type GenerationMode,
  GENERATION_MODES,
} from "@/agent/generationMode";
import type {
  AgentTurnMetadata,
  HarnessConversationDetail,
  HarnessConversationMessage,
  HarnessConversationSummary,
} from "@/agent/types";
import {
  satelliteInventory,
  satelliteMapData,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
} from "@/data/mockData";
import { notifyDataSourcesChanged } from "@/data/dataSources";
import {
  fetchDataServiceStatus,
  fetchDataSourceCatalog,
  fetchMcpToolNames,
  refreshBusinessDataFromServer,
  type DataRegistryResponse,
  type DataServiceStatus,
} from "@/data/dataServiceClient";
import { summarizeSat001, traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { resolveAction } from "@/runtime/ActionRegistry";
import HarnessSessionsPanel from "@/components/HarnessSessionsPanel.vue";
/** 全局主题偏好切换（浅色 / 深色 / 跟随系统） */
import ThemePreferenceControl from "@/components/ThemePreferenceControl.vue";
/** 右侧实时渲染区：宽度档位与全屏，内嵌 Schema / Report 渲染器 */
import PreviewShell from "@/components/preview/PreviewShell.vue";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import SchemaRenderer from "@/runtime/SchemaRenderer.vue";
import { parseReportDocument } from "@/schema/reportValidator";
import {
  commitAgentSchemaIncrementally,
  resolveBaselineSchema,
  type AgentSchemaCommitDiagnostics,
} from "@/schema/schemaIncrementalCommit";
import { repairFromBaselineIntentOnly } from "@/schema/schemaRepairEngine";
import {
  buildGraphViewOnlyPageSchema,
  shouldPreferGraphViewIntent,
} from "@/schema/schemaGraphViewRepair";
import { validateUILayoutSemantics } from "@/runtime/layoutValidation";
import { collectSemanticsErrorsByComponent } from "@/schema/schemaValidator";
import {
  DEFAULT_UI_SCHEMA_JSON,
  DEFAULT_WITH_PIE_UI_SCHEMA_JSON,
  LINE_CHART_DUAL_UI_SCHEMA_JSON,
  LINE_CHART_SINGLE_UI_SCHEMA_JSON,
  MAP_2D_CHINA_UI_SCHEMA_JSON,
  MAP_2D_DEFAULT_UI_SCHEMA_JSON,
  MAP_2D_TMS_UI_SCHEMA_JSON,
  MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON,
  MAP_2D_WORLD_FULL_UI_SCHEMA_JSON,
  MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON,
  MAP_2D_SATELLITE_UI_SCHEMA_JSON,
  MAP_2D_LINKAGE_UI_SCHEMA_JSON,
  GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA_JSON,
  PIE_CHART_DONUT_UI_SCHEMA_JSON,
  PIE_CHART_TEST_UI_SCHEMA_JSON,
  parseUiSchema,
  parseUiSchemaStructure,
  type ParseUiSchemaResult,
  type UISchema,
} from "@/schema/uiSchema";

/** 服务端 Data Provider 状态 */
const dataServiceStatus = ref<DataServiceStatus | null>(null);
const dataRefreshBusy = ref(false);
const dataRefreshError = ref("");
const lastDataRefreshMeta = ref<DataRegistryResponse["meta"] | null>(null);
/** MCP tools/list 缓存（Dev 联调） */
const mcpToolNames = ref<string[]>([]);
const mcpToolsBusy = ref(false);
const mcpToolsError = ref("");
/** DataSource catalog 拉取状态（Dev） */
const catalogOrigin = ref("");
const catalogBusy = ref(false);
const catalogError = ref("");

/** 实时渲染区当前产物：UI 页面或业务报告 */
const renderArtifact = ref<"ui-schema" | "business-report">("ui-schema");

/** Agent 生成的 ReportDocument JSON 原文 */
const agentReportDocumentJson = ref<string | null>(null);

/** 报告解析结果（供状态栏） */
const lastReportParseResult = ref<ReturnType<typeof parseReportDocument> | null>(null);

/** 是否需要升级到含图表/表格/事件联动的默认 Schema */
function needsSchemaUpgrade(raw: string): boolean {
  if (
    !raw.includes('"bar-chart"') &&
    !raw.includes('"data-table"') &&
    raw.includes('"metric-card"')
  ) {
    return true;
  }
  if (raw.includes('"bar-chart"') && !raw.includes('"events"')) {
    return true;
  }
  if (
    raw.includes("satelliteInventory") &&
    raw.includes('"path": "rows"') &&
    raw.includes('"data-table"')
  ) {
    return true;
  }
  if (raw.includes("satelliteTypeDistribution") || raw.includes("satelliteList")) {
    return true;
  }
  if (raw.includes("selectedRow") && !raw.includes("selectedRowId")) {
    return true;
  }
  return false;
}

/** Harness Agent 客户端（Mock 或 HTTP） */
const agentClient = createAgentClient();
const agentClientMode = describeAgentClientMode();

/** 用户自然语言需求 */
const naturalLanguageInput = ref(
  "生成卫星态势页面：展示总数、正常数、异常数三个指标；用柱状图按类型筛选卫星；下方表格列出卫星并支持点击高亮与清除筛选。",
);

/** Agent 业务生成模式（与 renderArtifact 产物类型独立；切换不清会话/Schema） */
const generationMode = ref<GenerationMode>("situation-dashboard");

/**
 * 生成模式下拉展示文案。
 *
 * @param mode - GenerationMode
 */
function generationModeLabel(mode: GenerationMode): string {
  switch (mode) {
    case "data-dashboard":
      return "数据中台大屏";
    case "situation-dashboard":
      return "态势监控大屏";
    case "report":
      return "报告";
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
}

/** 本地 Schema 仓库（按 conversationId 隔离） */
const sessionStore = ref<SessionSchemaStore>(loadSessionSchemaStore());

/** 当前 Harness conversationId */
const harnessConversationId = ref(sessionStore.value.activeConversationId ?? "");

/** Harness 历史会话列表 */
const conversationList = ref<HarnessConversationSummary[]>([]);

/** 当前会话标题 */
const currentConversationTitle = ref("");

/** 当前会话 Harness messages（详情接口） */
const harnessMessages = ref<HarnessConversationMessage[]>([]);

/** 当前会话本地 Schema 历史 */
const schemaHistory = ref<SchemaVersionRecord[]>([]);

/** 最近一轮诊断信息 */
const lastMetadata = ref<AgentTurnMetadata | undefined>();

/** 上一次校验通过后用于渲染的 Schema JSON */
const lastGoodSchemaText = ref(DEFAULT_UI_SCHEMA_JSON);

/** 列表/详情加载状态 */
const sessionBusy = ref(false);

/** Agent 生成状态 */
const generateStatus = ref<"idle" | "loading" | "success" | "error">("idle");
const agentStatusMessage = ref("");

/** Agent 返回的 UI Schema 展示（主路径只读；高级模式可编辑） */
const schemaText = ref("");
const schemaAdvancedEdit = ref(false);

/** 当前用于渲染的 Schema（结构变更才替换；不含业务数据） */
const activeSchema = ref<UISchema | null>(null);

/** 最近一次校验结果（底部状态栏） */
const lastParseResult = ref<ParseUiSchemaResult | null>(null);

/** 被拒绝的 Agent 原文，页面仍保持上一版 */
const rejectedAgentSchemaText = ref("");

/** 最近一次 Agent 增量提交诊断 */
const lastAgentCommitDiagnostics = ref<AgentSchemaCommitDiagnostics | null>(null);

/** 页面存在历史 Manifest 问题时的提示（允许渲染但可能无法完全运行） */
const schemaLegacyWarnings = ref<string[]>([]);

/** 防抖定时器 id */
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * 当 id/type/bindings 结构一致时合并 Schema 元数据，避免 remount。
 *
 * @param next - 新解析的 Schema
 */
function commitSchema(next: UISchema): void {
  const current = activeSchema.value;
  const sameStructure =
    current &&
    current.version === next.version &&
    current.components.length === next.components.length &&
    current.components.every(
      (c, i) =>
        c.id === next.components[i]?.id &&
        c.type === next.components[i]?.type,
    );

  if (sameStructure && current) {
    current.title = next.title;
    for (let i = 0; i < next.components.length; i++) {
      const targetProps = current.components[i].props as Record<string, unknown>;
      const sourceProps = next.components[i].props;
      Object.keys(targetProps).forEach((k) => {
        if (!(k in sourceProps)) delete targetProps[k];
      });
      Object.assign(targetProps, sourceProps);

      const nextBindings = next.components[i].bindings;
      if (nextBindings) {
        current.components[i].bindings = JSON.parse(JSON.stringify(nextBindings));
      } else {
        delete current.components[i].bindings;
      }

      const nextEvents = next.components[i].events;
      if (nextEvents) {
        current.components[i].events = JSON.parse(JSON.stringify(nextEvents));
      } else {
        delete current.components[i].events;
      }
    }
    return;
  }

  activeSchema.value = JSON.parse(JSON.stringify(next)) as UISchema;
}

/**
 * 解析左侧 Schema 文本并写入渲染区。
 *
 * @param applyToView - 是否更新 activeSchema
 * @returns 最近一次 parseUiSchema 结果
 */
function applySchemaFromText(applyToView = true): ParseUiSchemaResult {
  const result = parseUiSchema(schemaText.value);
  lastParseResult.value = result;
  schemaLegacyWarnings.value = [];

  if (result.success && applyToView) {
    commitSchema(result.data);
    return result;
  }

  if (!result.success && applyToView && schemaText.value.trim()) {
    const structured = parseUiSchemaStructure(schemaText.value);
    if (structured.success) {
      const legacy = Object.values(collectSemanticsErrorsByComponent(structured.data)).flat();
      const layoutErrs = validateUILayoutSemantics(structured.data);
      schemaLegacyWarnings.value = [...legacy, ...layoutErrs];
      if (layoutErrs.length === 0) {
        commitSchema(structured.data);
      }
    }
  }
  return result;
}

/**
 * Agent 增量提交失败时，若整页 Schema 合法则仍渲染（避免左侧有 JSON、右侧空白）。
 *
 * @param agentSchemaText - Agent 返回的 JSON 文本
 * @param commitErrors - 增量提交错误
 */
function tryRenderFullAgentSchema(
  agentSchemaText: string,
  commitErrors: string[],
): boolean {
  const full = parseUiSchema(agentSchemaText);
  lastParseResult.value = full;
  if (!full.success) {
    return false;
  }
  schemaText.value = agentSchemaText;
  schemaAdvancedEdit.value = false;
  lastGoodSchemaText.value = agentSchemaText;
  schemaLegacyWarnings.value = commitErrors;
  commitSchema(full.data);
  generateStatus.value = "success";
  agentStatusMessage.value = [
    "增量提交未通过，但 Agent Schema 整页校验通过，已渲染。",
    commitErrors.length ? `原因：${commitErrors.join("；")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return true;
}

/** 用户点击「渲染」 */
function onRenderClick(): void {
  if (renderArtifact.value === "business-report") {
    applyReportFromText();
    return;
  }
  applySchemaFromText(true);
}

/** 加载含 BarChart / DataTable 的默认 Schema（本地演示，不经 Agent） */
function onLoadDefaultSchema(): void {
  schemaText.value = DEFAULT_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = DEFAULT_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载本地默认 Schema（未调用 Agent）";
}

/** 加载仅饼图测试 Schema */
function onLoadPieChartTestSchema(): void {
  schemaText.value = PIE_CHART_TEST_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = PIE_CHART_TEST_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载饼图测试 Schema（satelliteTypeStats.rows）";
}

/** 加载环形图测试 Schema */
function onLoadPieDonutTestSchema(): void {
  schemaText.value = PIE_CHART_DONUT_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = PIE_CHART_DONUT_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载环形图测试 Schema";
}

/** 默认页 + 饼图（保留原有指标/柱图/表格） */
function onLoadDefaultWithPieSchema(): void {
  schemaText.value = DEFAULT_WITH_PIE_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = DEFAULT_WITH_PIE_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载默认页 + PieChart";
}

/** 加载双系列折线图测试 Schema */
function onLoadLineChartDualSchema(): void {
  schemaText.value = LINE_CHART_DUAL_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = LINE_CHART_DUAL_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载双系列折线图（satelliteTrend.rows）";
}

/** 加载单系列折线图测试 Schema */
function onLoadLineChartSingleSchema(): void {
  schemaText.value = LINE_CHART_SINGLE_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = LINE_CHART_SINGLE_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载单系列折线图";
}

/** 地图测试：离线底图 XYZ */
function onLoadMap2dDefaultSchema(): void {
  schemaText.value = MAP_2D_DEFAULT_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_DEFAULT_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "已加载离线地图（scheme: xyz）";
}

/** 地图测试：中国区域高缩放 */
function onLoadMap2dChinaSchema(): void {
  schemaText.value = MAP_2D_CHINA_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_CHINA_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "已加载中国视角 zoom 7";
}

/** 地图测试：TMS scheme 对比 */
function onLoadMap2dTmsSchema(): void {
  schemaText.value = MAP_2D_TMS_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_TMS_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "已加载 TMS scheme 对比（待人工确认方向）";
}

function onLoadMapWorldFullSchema(): void {
  schemaText.value = MAP_2D_WORLD_FULL_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_WORLD_FULL_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "场景A：底图+国界+填充";
}

function onLoadMapWorldBoundarySchema(): void {
  schemaText.value = MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "场景B：仅国界";
}

function onLoadMapWorldRasterOnlySchema(): void {
  schemaText.value = MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  agentStatusMessage.value = "场景C：纯离线底图";
}

/** 卫星/地面站业务点地图 Schema */
function onLoadMapSatelliteSchema(): void {
  schemaText.value = MAP_2D_SATELLITE_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_SATELLITE_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  syncMapGeoFormFromMock();
  agentStatusMessage.value = "已加载卫星态势地图（bindings.geojson）";
}

/** 地图与表格共用 selectedSatelliteId 的联动页 */
function onLoadMapLinkageSchema(): void {
  schemaText.value = MAP_2D_LINKAGE_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = MAP_2D_LINKAGE_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  syncMapFormFromSchema();
  syncMapGeoFormFromMock();
  agentStatusMessage.value = "已加载地图与表格联动 Schema";
}

/** graph-view 卫星通信拓扑 Schema */
function onLoadGraphViewSchema(): void {
  schemaText.value = GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA_JSON;
  lastGoodSchemaText.value = GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载卫星通信关系图谱（graph-view）";
}

/**
 * 通过 clearSatelliteSelection Action 清空选中，不直接写 uiState。
 */
function onClearSatelliteSelection(): void {
  const action = resolveAction("clearSatelliteSelection");
  if (!action) {
    agentStatusMessage.value = "未注册 clearSatelliteSelection";
    return;
  }
  const parsed = action.schema.safeParse({});
  if (!parsed.success) {
    agentStatusMessage.value = "clearSatelliteSelection 参数无效";
    return;
  }
  action.execute(parsed.data);
  agentStatusMessage.value = "已清除卫星选中（uiState.selectedSatelliteId = null）";
}

/** 地图视角表单（修改 center/zoom 后点「应用」触发 Map2D watch，不强制 remount） */
const mapViewForm = ref({
  centerLon: 116.4,
  centerLat: 39.9,
  zoom: 5,
  showSatelliteTracks: true,
});

/** 当前 Schema 是否包含 map-2d */
const hasMap2dInActiveSchema = computed(() =>
  Boolean(activeSchema.value?.components.some((c) => c.type === "map-2d")),
);

/** 当前 Schema 是否包含绑定 geojson 的 map-2d */
const hasSatelliteMapBinding = computed(() =>
  Boolean(
    activeSchema.value?.components.some(
      (c) =>
        c.type === "map-2d" &&
        c.bindings &&
        "geojson" in c.bindings,
    ),
  ),
);

/** 当前 Schema 是否绑定卫星轨迹 tracks */
const hasSatelliteTrackBinding = computed(() =>
  Boolean(
    activeSchema.value?.components.some(
      (c) =>
        c.type === "map-2d" &&
        c.bindings &&
        "tracks" in c.bindings,
    ),
  ),
);

type MapTrackFeature = {
  id?: string;
  type: string;
  geometry: { type: string; coordinates: number[][] };
  properties: Record<string, unknown>;
};

/** 轨迹 Mock：平移轨迹首点以观察线条变化 */
const mapTrackMockForm = ref({
  satelliteId: "SAT-001",
  lng: 115.6,
  lat: 39.5,
});

type MapGeoFeature = {
  id?: string;
  type: string;
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
};

/** 地图业务点 Mock 编辑表单 */
const mapGeoMockForm = ref({
  featureId: "SAT-001",
  lng: 116.4,
  lat: 39.9,
  status: "normal",
  name: "曙光一号",
});

/**
 * 下拉若未设置 option value，v-model 可能为 `SAT-001 · 曙光一号`，需还原为 id。
 *
 * @param raw - 表单中的 Feature id
 */
function normalizeMapFeatureId(raw: string): string {
  const trimmed = String(raw).trim();
  const sep = trimmed.indexOf(" · ");
  if (sep > 0) return trimmed.slice(0, sep).trim();
  return trimmed;
}

function findMapGeoFeature(id: string): MapGeoFeature | undefined {
  const featureId = normalizeMapFeatureId(id);
  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
  return features.find(
    (f) =>
      String(f.id) === featureId || String(f.properties?.id) === featureId,
  );
}

/** 从 Mock 同步地图点编辑表单 */
function syncMapGeoFormFromMock(): void {
  const f = findMapGeoFeature(mapGeoMockForm.value.featureId);
  if (!f || f.geometry.type !== "Point") return;
  mapGeoMockForm.value.lng = Number(f.geometry.coordinates[0] ?? 116.4);
  mapGeoMockForm.value.lat = Number(f.geometry.coordinates[1] ?? 39.9);
  mapGeoMockForm.value.status = String(f.properties.status ?? "normal");
  mapGeoMockForm.value.name = String(f.properties.name ?? "");
}

/**
 * 写回后拷贝 features 数组，确保 BindingEngine / Map2D 捕获列表级变更。
 */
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
    coords[0] = [
      Number(mapTrackMockForm.value.lng),
      Number(mapTrackMockForm.value.lat),
    ];
  }
  features[idx] = {
    ...prev,
    geometry: { type: "LineString", coordinates: coords },
  };
  publishTrackCollection();
}

function onApplyMapTrackMockOnly(): void {
  if (!hasSatelliteTrackBinding.value) {
    agentStatusMessage.value = "当前 Schema 未绑定 tracks，请先加载「卫星态势地图」";
    return;
  }
  applyMapTrackMockFromForm();
  agentStatusMessage.value = `已应用轨迹 ${mapTrackMockForm.value.satelliteId} 首点 [${mapTrackMockForm.value.lng}, ${mapTrackMockForm.value.lat}]`;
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

/**
 * 将地图点表单写回 satelliteMapData（Schema 不变，地图 setData 刷新）。
 */
function applyMapGeoMockFromForm(): void {
  const id = normalizeMapFeatureId(mapGeoMockForm.value.featureId);
  mapGeoMockForm.value.featureId = id;
  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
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

/** 仅应用地图业务点 Mock（不改动 Metric/Chart 表单） */
function onApplyMapGeoMockOnly(): void {
  if (!hasSatelliteMapBinding.value) {
    agentStatusMessage.value = "当前 Schema 未绑定 geojson，请先加载「卫星态势地图」";
    return;
  }
  applyMapGeoMockFromForm();
  const id = normalizeMapFeatureId(mapGeoMockForm.value.featureId);
  const applied = findMapGeoFeature(id);
  const c = applied?.geometry?.coordinates;
  agentStatusMessage.value = c
    ? `已应用 ${id} → Mock 数据 [${c[0]}, ${c[1]}] status=${String(applied?.properties?.status ?? "")}`
    : `应用失败：未找到 Feature id「${id}」（请从下拉重新选择）`;
}

/** 新增一颗演示卫星（Mock） */
function onAddMockSatellite(): void {
  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
  const next = features.filter((f) => String(f.id).startsWith("SAT-")).length + 1;
  const id = `SAT-${String(next).padStart(3, "0")}`;
  features.push({
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates: [116.5, 39.7] },
    properties: {
      id,
      name: `新卫星${next}`,
      kind: "satellite",
      satelliteType: "通信卫星",
      status: "normal",
    },
  });
  publishMapFeatureCollection();
  mapGeoMockForm.value.featureId = id;
  syncMapGeoFormFromMock();
}

/** 删除当前选中 Feature（Mock） */
function onRemoveMockMapFeature(): void {
  const id = mapGeoMockForm.value.featureId;
  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
  const idx = features.findIndex(
    (f) => String(f.id) === id || String(f.properties?.id) === id,
  );
  if (idx >= 0) {
    features.splice(idx, 1);
    publishMapFeatureCollection();
    const first = features[0];
    if (first) {
      mapGeoMockForm.value.featureId = String(
        first.id ?? first.properties?.id ?? "SAT-001",
      );
    }
    syncMapGeoFormFromMock();
  }
}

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

/**
 * 从当前 Schema 文本同步地图表单。
 */
function syncMapFormFromSchema(): void {
  const result = parseUiSchema(schemaText.value);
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

/**
 * 将表单中的 center/zoom 写回 Schema 并重新渲染（同一 component id，验证地图不重复创建）。
 */
function onApplyMapViewFromForm(): void {
  let parsed: UISchema | null = null;
  try {
    const json = JSON.parse(schemaText.value) as UISchema;
    parsed = json;
  } catch {
    agentStatusMessage.value = "Schema JSON 无效，无法应用地图视角";
    return;
  }
  const mapComp = parsed.components.find((c) => c.type === "map-2d");
  if (!mapComp) {
    agentStatusMessage.value = "当前 Schema 无 map-2d 组件";
    return;
  }
  mapComp.props.center = [mapViewForm.value.centerLon, mapViewForm.value.centerLat];
  mapComp.props.zoom = mapViewForm.value.zoom;
  mapComp.props.showSatelliteTracks = mapViewForm.value.showSatelliteTracks;
  schemaText.value = JSON.stringify(parsed, null, 2);
  lastGoodSchemaText.value = schemaText.value;
  applySchemaFromText(true);
  agentStatusMessage.value = `已应用地图视角 [${mapViewForm.value.centerLon}, ${mapViewForm.value.centerLat}] zoom ${mapViewForm.value.zoom}`;
}

/**
 * 清空页面 Schema 与渲染状态（新建 Harness 会话后调用）。
 */
function clearPageSchemaState(): void {
  schemaText.value = "";
  activeSchema.value = null;
  lastParseResult.value = null;
  lastMetadata.value = undefined;
  schemaHistory.value = [];
  harnessMessages.value = [];
  generateStatus.value = "idle";
}

/**
 * 将本地仓库中的会话状态应用到页面。
 *
 * @param conversationId - Harness id
 * @param title - 会话标题
 */
function applyLocalConversationState(conversationId: string, title: string): void {
  const bucket = ensureConversationState(sessionStore.value, conversationId, title);
  schemaHistory.value = [...bucket.schemaHistory];
  if (bucket.currentSchemaText) {
    schemaText.value = bucket.currentSchemaText;
    lastGoodSchemaText.value = bucket.currentSchemaText;
    applySchemaFromText(true);
    return;
  }
  clearPageSchemaState();
}

/**
 * 拉取 Harness 历史会话列表。
 */
async function refreshConversationList(): Promise<void> {
  const result = await agentClient.listConversations();
  if (!result.success) {
    agentStatusMessage.value = result.error ?? "无法加载会话列表";
    generateStatus.value = "error";
    return;
  }
  conversationList.value = result.conversations.sort((a, b) =>
    (b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
  );
}

/**
 * 新建真实 Harness 会话并清空页面。
 */
async function onCreateHarnessConversation(): Promise<void> {
  sessionBusy.value = true;
  generateStatus.value = "loading";
  agentStatusMessage.value = "正在创建 Harness 会话…";
  const created = await agentClient.createConversation("新会话");
  sessionBusy.value = false;
  if (!created.success || !created.conversationId) {
    generateStatus.value = "error";
    agentStatusMessage.value = created.error ?? "创建会话失败";
    return;
  }
  resetConversationPageState(sessionStore.value, created.conversationId, created.title ?? "新会话");
  harnessConversationId.value = created.conversationId;
  currentConversationTitle.value = created.title ?? "新会话";
  naturalLanguageInput.value = "";
  clearPageSchemaState();
  await refreshConversationList();
  generateStatus.value = "idle";
  agentStatusMessage.value = `已创建会话 ${created.conversationId}`;
}

/**
 * 加载会话详情：Harness messages + 本地 Schema 历史。
 *
 * @param conversationId - 目标 id
 */
async function loadConversationDetail(conversationId: string): Promise<HarnessConversationDetail | null> {
  const detail = await agentClient.getConversation(conversationId);
  if (!detail.success || !detail.conversation) {
    agentStatusMessage.value = detail.error ?? "无法加载会话详情";
    generateStatus.value = "error";
    return null;
  }
  harnessMessages.value = detail.conversation.messages ?? [];
  currentConversationTitle.value = detail.conversation.title ?? currentConversationTitle.value;
  ensureConversationState(
    sessionStore.value,
    conversationId,
    detail.conversation.title ?? "新会话",
  );
  return detail.conversation;
}

/**
 * 切换到历史 Harness 会话。
 *
 * @param conversationId - 目标 id
 */
async function onSelectConversation(conversationId: string): Promise<void> {
  if (generateStatus.value === "loading" || sessionBusy.value) {
    return;
  }
  sessionBusy.value = true;
  harnessConversationId.value = conversationId;
  setActiveConversation(sessionStore.value, conversationId);
  const summary = conversationList.value.find((item) => item.id === conversationId);
  currentConversationTitle.value = summary?.title ?? conversationId;
  applyLocalConversationState(conversationId, currentConversationTitle.value);
  const detail = await loadConversationDetail(conversationId);
  sessionBusy.value = false;
  if (!detail) {
    return;
  }
  const bucket = ensureConversationState(sessionStore.value, conversationId, detail.title ?? "新会话");
  if (!bucket.currentSchemaText) {
    const fromMessages = findLatestSchemaInMessages(detail.messages ?? []);
    if (fromMessages) {
      schemaText.value = fromMessages;
      lastGoodSchemaText.value = fromMessages;
      applySchemaFromText(true);
      agentStatusMessage.value = "已从 Harness 历史消息恢复最近一份 Schema";
    } else {
      agentStatusMessage.value = "该会话暂无本地 Schema，且消息中未找到可校验的 UI Schema";
    }
  } else {
    agentStatusMessage.value = `已恢复会话 ${conversationId} 的本地 Schema 历史`;
  }
  generateStatus.value = activeSchema.value ? "success" : "idle";
}

/**
 * 恢复上一版本 Schema。
 */
function onRestorePreviousSchemaVersion(): void {
  if (!harnessConversationId.value) {
    return;
  }
  const bucket = sessionStore.value.conversations[harnessConversationId.value];
  if (!bucket) {
    return;
  }
  const previous = getPreviousSchemaText(bucket);
  if (!previous) {
    agentStatusMessage.value = "没有可恢复的上一版本";
    generateStatus.value = "error";
    return;
  }
  schemaText.value = previous;
  bucket.currentSchemaText = previous;
  bucket.updatedAt = new Date().toISOString();
  saveSessionSchemaStore(sessionStore.value);
  lastGoodSchemaText.value = previous;
  applySchemaFromText(true);
  schemaHistory.value = [...bucket.schemaHistory];
  agentStatusMessage.value = "已恢复上一版本 Schema";
  generateStatus.value = "success";
}

/**
 * 从 Schema JSON 中摘出组件 id 和 type，供轮次记录对照。
 *
 * @param raw - 完整 Schema JSON 文本
 * @returns 组件 type 与 id；解析失败时两个列表都为空
 */
function summarizeSchema(raw: string): { types: string[]; ids: string[] } {
  try {
    const parsed = JSON.parse(raw) as {
      components?: Array<{ id?: unknown; type?: unknown }>;
    };
    const components = Array.isArray(parsed.components) ? parsed.components : [];
    return {
      types: components.map((item) => (typeof item.type === "string" ? item.type : "?")),
      ids: components.map((item) => (typeof item.id === "string" ? item.id : "?")),
    };
  } catch {
    return { types: [], ids: [] };
  }
}

/**
 * 激活某个历史版本到编辑区与渲染区。
 *
 * @param record - 本地版本记录
 */
function onActivateSchemaVersion(record: SchemaVersionRecord): void {
  schemaText.value = record.uiSchemaText;
  schemaAdvancedEdit.value = false;
  lastGoodSchemaText.value = record.uiSchemaText;
  if (harnessConversationId.value) {
    const bucket = sessionStore.value.conversations[harnessConversationId.value];
    if (bucket) {
      bucket.currentSchemaText = record.uiSchemaText;
      bucket.updatedAt = new Date().toISOString();
      saveSessionSchemaStore(sessionStore.value);
    }
  }
  applySchemaFromText(true);
}

/**
 * 调用 Harness Qwen3 Agent 生成整页 UI Schema。
 * currentSchema 会放进 Harness goal 的数据块，请求字段仍然只有 goal。
 */
async function onGenerateFromNaturalLanguage(): Promise<void> {
  const message = naturalLanguageInput.value.trim();
  if (!message) {
    agentStatusMessage.value = "请输入自然语言需求";
    generateStatus.value = "error";
    return;
  }

  const harnessId = harnessConversationId.value.trim();
  if (!isHarnessConversationId(harnessId)) {
    agentStatusMessage.value = "请先新建或选择 Harness 会话";
    generateStatus.value = "error";
    return;
  }

  generateStatus.value = "loading";
  agentStatusMessage.value = "正在通过本地代理请求 Harness…";

  const baselineSchema = resolveBaselineSchema(lastGoodSchemaText.value, activeSchema.value);
  const result = await agentClient.generatePage({
    message,
    conversationId: harnessId,
    currentSchema: baselineSchema,
    generationMode: generationMode.value,
  });

  lastMetadata.value = result.metadata;

  if (result.artifactType === "business-report") {
    if (result.success && result.reportDocumentText) {
      agentReportDocumentJson.value = result.reportDocumentText;
      renderArtifact.value = "business-report";
      applyReportFromText();
      generateStatus.value = "success";
      agentStatusMessage.value =
        result.message ?? result.assistantMessage ?? "业务报告生成完成";
      return;
    }
    agentReportDocumentJson.value = null;
    renderArtifact.value = "ui-schema";
    lastReportParseResult.value = null;
    generateStatus.value = "error";
    agentStatusMessage.value =
      result.error ??
      result.message ??
      "业务报告生成失败：ReportDocument 未通过提取或校验";
  }

  if (!result.success || !result.uiSchemaText) {
    if (result.artifactType === "business-report") {
      return;
    }
    const extractError =
      result.error ??
      result.message ??
      result.assistantMessage ??
      `Agent 未返回有效 Schema（模式: ${result.adapterMode}）`;

    if (baselineSchema) {
      const fallback = repairFromBaselineIntentOnly(baselineSchema, message, {
        toolCalls: result.metadata?.toolCalls,
        currentSchemaEmbeddedInGoal: result.currentSchemaEmbeddedInGoal,
      });
      if (fallback.success && fallback.schema) {
        const committedSchemaText = JSON.stringify(fallback.schema, null, 2);
        schemaText.value = committedSchemaText;
        lastGoodSchemaText.value = committedSchemaText;
        commitSchema(fallback.schema);
        renderArtifact.value = "ui-schema";
        generateStatus.value = "success";
        agentStatusMessage.value = [extractError, ...fallback.warnings].join("；");
        return;
      }
    } else if (shouldPreferGraphViewIntent(message)) {
      const preset = buildGraphViewOnlyPageSchema();
      const committedSchemaText = JSON.stringify(preset, null, 2);
      schemaText.value = committedSchemaText;
      lastGoodSchemaText.value = committedSchemaText;
      commitSchema(preset);
      renderArtifact.value = "ui-schema";
      generateStatus.value = "success";
      agentStatusMessage.value = [
        extractError,
        "Agent 返回无法解析为 UI Schema，已加载预设「卫星通信关系图」（graph-view）。",
      ].join("；");
      return;
    }

    rejectedAgentSchemaText.value = "";
    generateStatus.value = "error";
    agentStatusMessage.value = extractError;
    return;
  }

  const commitResult = commitAgentSchemaIncrementally(
    result.uiSchemaText,
    baselineSchema,
    message,
    {
      toolCalls: result.metadata?.toolCalls,
      currentSchemaEmbeddedInGoal: result.currentSchemaEmbeddedInGoal,
    },
  );
  lastAgentCommitDiagnostics.value = commitResult.diagnostics;

  if (!commitResult.ok || !commitResult.data) {
    rejectedAgentSchemaText.value = result.uiSchemaText;
    if (tryRenderFullAgentSchema(result.uiSchemaText, commitResult.errors)) {
      rejectedAgentSchemaText.value = "";
      return;
    }
    schemaText.value = lastGoodSchemaText.value;
    applySchemaFromText(true);
    generateStatus.value = "error";
    const diag = commitResult.diagnostics;
    const detailParts = [
      ...commitResult.errors,
      diag.newIntroducedErrors.length
        ? `本轮新增错误：${diag.newIntroducedErrors.join("；")}`
        : "",
      diag.changedComponentErrors.length
        ? `修改组件错误：${diag.changedComponentErrors.join("；")}`
        : "",
      diag.baselineComponents.length
        ? `基准组件：${diag.baselineComponents.map((item) => `${item.id}(${item.type})`).join(", ")}`
        : "",
      diag.agentComponents.length
        ? `Agent 组件：${diag.agentComponents.map((item) => `${item.id}(${item.type})`).join(", ")}`
        : "",
      diag.addedComponentIds.length ? `新增 id：${diag.addedComponentIds.join(", ")}` : "",
      diag.agentUnauthorizedComponentIds?.length
        ? `Agent 未授权新增：${diag.agentUnauthorizedComponentIds.join(", ")}`
        : "",
      diag.currentSchemaEmbeddedInGoal === undefined
        ? "currentSchemaEmbeddedInGoal=—"
        : `currentSchemaEmbeddedInGoal=${diag.currentSchemaEmbeddedInGoal}`,
      `toolCalls=${result.metadata?.toolCalls ?? "—"} steps=${result.metadata?.steps ?? "—"}`,
    ].filter(Boolean);
    agentStatusMessage.value = `Schema 校验未通过，已保留上一版页面：${detailParts.join("；")}`;
    return;
  }

  const usedLocalRepair = Boolean(commitResult.diagnostics.localSchemaRepairKind);
  rejectedAgentSchemaText.value = usedLocalRepair ? result.uiSchemaText : "";
  const committedSchemaText = usedLocalRepair
    ? JSON.stringify(commitResult.data, null, 2)
    : result.uiSchemaText;
  schemaText.value = committedSchemaText;
  schemaAdvancedEdit.value = false;
  lastGoodSchemaText.value = committedSchemaText;
  schemaLegacyWarnings.value = commitResult.diagnostics.preExistingErrors;
  commitSchema(commitResult.data);
  lastParseResult.value = parseUiSchema(committedSchemaText);

  const summary = summarizeSchema(committedSchemaText);
  const version = appendSchemaVersion(sessionStore.value, {
    conversationId: harnessId,
    title: currentConversationTitle.value,
    userMessage: message,
    uiSchemaText: committedSchemaText,
    componentTypes: summary.types,
    metadata: result.metadata,
  });
  schemaHistory.value = [...sessionStore.value.conversations[harnessId].schemaHistory];

  const detail = await loadConversationDetail(harnessId);
  if (detail) {
    void version;
  }

  renderArtifact.value = "ui-schema";
  generateStatus.value = "success";
  const statusLines = [result.message ?? result.assistantMessage ?? "页面生成完成"];
  if (commitResult.warnings.length > 0) {
    statusLines.push(commitResult.warnings[0]);
  }
  if (commitResult.diagnostics.toolCallWarning) {
    statusLines.push(commitResult.diagnostics.toolCallWarning);
  }
  agentStatusMessage.value = statusLines.join("；");
}

/**
 * 读取服务端 DATA_PROVIDER 配置（不暴露 MCP 密钥）。
 */
async function loadDataServiceStatus(): Promise<void> {
  try {
    dataServiceStatus.value = await fetchDataServiceStatus();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataRefreshError.value = message;
  }
}

/**
 * 拉取 MCP tools/list（仅 DATA_PROVIDER=mcp 时有效）。
 */
async function onListMcpTools(): Promise<void> {
  mcpToolsBusy.value = true;
  mcpToolsError.value = "";
  try {
    const result = await fetchMcpToolNames();
    mcpToolNames.value = result.tools;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    mcpToolsError.value = message;
    mcpToolNames.value = [];
  } finally {
    mcpToolsBusy.value = false;
  }
}

/**
 * 拉取 DataSource 契约（MCP 或 demo 静态回退）。
 */
async function onFetchDataCatalog(): Promise<void> {
  catalogBusy.value = true;
  catalogError.value = "";
  try {
    const result = await fetchDataSourceCatalog();
    catalogOrigin.value = result.catalogOrigin ?? result.provider ?? "ok";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    catalogError.value = message;
    catalogOrigin.value = "";
  } finally {
    catalogBusy.value = false;
  }
}

/**
 * 从服务端 Provider 刷新业务 DataSource（不触发 Agent / 不改变 Schema）。
 */
async function onRefreshBusinessData(): Promise<void> {
  dataRefreshBusy.value = true;
  dataRefreshError.value = "";
  try {
    const result = await refreshBusinessDataFromServer();
    lastDataRefreshMeta.value = result.meta;
    if (result.meta.degraded) {
      dataRefreshError.value = result.meta.message ?? "MCP 已显式降级为 Mock";
    }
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
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataRefreshError.value = message;
  } finally {
    dataRefreshBusy.value = false;
    await loadDataServiceStatus();
  }
}

onMounted(async () => {
  await refreshConversationList();
  await loadDataServiceStatus();
  void onRefreshBusinessData();
  const active = sessionStore.value.activeConversationId;
  if (active && isHarnessConversationId(active)) {
    harnessConversationId.value = active;
    const summary = conversationList.value.find((item) => item.id === active);
    currentConversationTitle.value = summary?.title ?? active;
    applyLocalConversationState(active, currentConversationTitle.value);
    await loadConversationDetail(active);
  }
  // HMR 或会话状态不同步时：左侧有 JSON 但未写入 activeSchema
  if (schemaText.value.trim() && !activeSchema.value) {
    applySchemaFromText(true);
  }
});

/**
 * Schema 文本变更后自动刷新（防抖）；合法 JSON 则更新渲染区。
 */
watch(schemaText, () => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    applySchemaFromText(true);
  }, 400);
});

if (schemaText.value.trim()) {
  if (needsSchemaUpgrade(schemaText.value)) {
    schemaText.value = DEFAULT_UI_SCHEMA_JSON;
  }
  applySchemaFromText(true);
  lastGoodSchemaText.value = schemaText.value;
}

const validationSummary = computed(() => {
  const r = lastParseResult.value;
  if (!r) return { ok: false, message: "尚未校验" };
  if (r.success) return { ok: true, message: "校验通过" };
  return { ok: false, message: r.errors.join("；") };
});

const generateStatusLabel = computed(() => {
  const map = {
    idle: "待命",
    loading: "生成中…",
    success: "成功",
    error: "失败",
  } as const;
  return map[generateStatus.value];
});

/** 诊断信息的可读 JSON，trace 与 usage 原样展示 */
const metadataPreview = computed(() =>
  lastMetadata.value ? JSON.stringify(lastMetadata.value, null, 2) : "",
);

const componentCount = computed(() => activeSchema.value?.components.length ?? 0);

/** 已通过校验、用于 ReportRenderer 的文档 */
const activeReportDocument = computed(() =>
  lastReportParseResult.value?.success ? lastReportParseResult.value.data : null,
);

const reportValidationSummary = computed(() => {
  if (renderArtifact.value !== "business-report") {
    return { ok: true, message: "—" };
  }
  const r = lastReportParseResult.value;
  if (!r) return { ok: false, message: "尚未校验报告" };
  if (r.success) return { ok: true, message: "报告校验通过" };
  return { ok: false, message: r.errors.join("；") };
});

/**
 * 左侧 JSON 编辑器：按当前产物类型读写 Schema 或 Report。
 */
const artifactEditorText = computed({
  get() {
    return renderArtifact.value === "business-report"
      ? agentReportDocumentJson.value ?? ""
      : schemaText.value;
  },
  set(value: string) {
    if (renderArtifact.value === "business-report") {
      agentReportDocumentJson.value = value;
    } else {
      schemaText.value = value;
    }
  },
});

/** 从 Report JSON 文本刷新解析与渲染 */
function applyReportFromText(): void {
  const text = agentReportDocumentJson.value?.trim() ?? "";
  if (!text) {
    lastReportParseResult.value = null;
    return;
  }
  lastReportParseResult.value = parseReportDocument(text);
}

const componentTypes = computed(() => {
  if (!activeSchema.value) return [];
  const types = new Set(activeSchema.value.components.map((c) => c.type));
  return [...types].sort();
});

function getCommStatRow(): Record<string, unknown> | undefined {
  return satelliteTypeStats.rows.find((row) => row.category === "通信");
}

/** 折线图 Mock 最后一行（11:00） */
function getTrendLastRow(): Record<string, unknown> | undefined {
  const rows = satelliteTrend.rows;
  return rows.length > 0 ? rows[rows.length - 1] : undefined;
}

function getSat001Row(): Record<string, unknown> | undefined {
  return satelliteInventory.rows.find((row) => row.id === "SAT-001");
}

/** Mock 表单：覆盖 MetricCard / BarChart / DataTable 绑定的 DataSource */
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

/**
 * 将表单值写入 Mock DataSource（不修改 Schema JSON）。
 */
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

/**
 * 一键验收：仅改 DataSource（如 total → 150），Schema 保持绑定 path 不变。
 */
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
</script>

<template>
  <div class="app">
    <header class="app__top">
      <div class="app__top-row">
        <h1 class="app__title">Harness Agent · 态势页面与业务报告</h1>
        <ThemePreferenceControl />
      </div>
      <p class="app__hint">
        同一 Agent 可生成 <strong>UI Schema 页面</strong>（地图/图表/大屏）或 <strong>ReportDocument 报告</strong>；
        生成结果在右侧「实时渲染」区展示。本地代理仅向 Harness 发送 <code>goal</code>（含服务端判定的产物模式标记）。
        当前：<code>{{ agentClientMode }}</code> · 渲染：
        <code>{{ renderArtifact === "business-report" ? "业务报告" : "UI 页面" }}</code>
      </p>
    </header>

    <section class="app__nl" aria-label="自然语言需求">
      <div class="app__session">
        <div class="app__session-head">
          <h2 class="app__session-title">Harness 会话</h2>
          <div class="app__actions">
            <button
              type="button"
              class="app__btn app__btn--primary"
              :disabled="generateStatus === 'loading' || sessionBusy"
              @click="onCreateHarnessConversation"
            >
              新建会话
            </button>
            <button
              type="button"
              class="app__btn"
              :disabled="sessionBusy"
              @click="refreshConversationList"
            >
              刷新列表
            </button>
          </div>
        </div>
        <p class="app__patch-note">
          标题：<strong>{{ currentConversationTitle || "未选择" }}</strong> · conversationId：
          <code>{{ harnessConversationId || "—" }}</code>
        </p>
        <ul v-if="conversationList.length" class="app__conv-list">
          <li v-for="item in conversationList" :key="item.id">
            <button
              type="button"
              class="app__conv-btn"
              :class="{ 'app__conv-btn--active': item.id === harnessConversationId }"
              :disabled="sessionBusy || generateStatus === 'loading'"
              @click="onSelectConversation(item.id)"
            >
              <span class="app__conv-title">{{ item.title || item.id }}</span>
              <span class="app__conv-meta">{{ item.id }} · {{ item.message_count ?? 0 }} 条</span>
            </button>
          </li>
        </ul>
        <p v-else class="app__patch-note">暂无历史会话，点击「新建会话」创建真实 Harness conversationId。</p>
        <details v-if="harnessMessages.length" class="app__meta">
          <summary>Harness 历史消息（{{ harnessMessages.length }}）</summary>
          <ul class="app__msg-list">
            <li v-for="msg in harnessMessages" :key="msg.id ?? msg.created_at">
              <strong>{{ msg.role }}</strong>：{{ (msg.content ?? "").slice(0, 120) }}
            </li>
          </ul>
        </details>
      </div>
      <div class="app__generation-mode">
        <label class="app__nl-label" for="generation-mode">生成模式</label>
        <select id="generation-mode" v-model="generationMode" class="app__select">
          <option v-for="mode in GENERATION_MODES" :key="mode" :value="mode">
            {{ generationModeLabel(mode) }}
          </option>
        </select>
        <p class="app__patch-note">
          两种大屏输出 UI Schema；报告输出 ReportDocument。模式写入 Agent goal，不会清空当前会话或 Schema 历史。
        </p>
      </div>
      <label class="app__nl-label" for="nl-input">自然语言需求</label>
      <textarea
        id="nl-input"
        v-model="naturalLanguageInput"
        class="app__nl-textarea"
        rows="3"
        placeholder="例如：在现有页面增加一张异常卫星指标卡…"
      />
      <div class="app__actions">
        <button
          type="button"
          class="app__btn app__btn--primary"
          :disabled="generateStatus === 'loading' || !harnessConversationId"
          @click="onGenerateFromNaturalLanguage"
        >
          Agent 生成
        </button>
        <button type="button" class="app__btn" :disabled="!harnessConversationId" @click="onRestorePreviousSchemaVersion">
          恢复上一版本
        </button>
        <button type="button" class="app__btn" @click="onLoadDefaultSchema">本地默认页（不经 Agent）</button>
        <button type="button" class="app__btn" @click="onLoadPieChartTestSchema">饼图测试 Schema</button>
        <button type="button" class="app__btn" @click="onLoadPieDonutTestSchema">环形图测试 Schema</button>
        <button type="button" class="app__btn" @click="onLoadDefaultWithPieSchema">默认页 + 饼图</button>
        <button type="button" class="app__btn" @click="onLoadLineChartDualSchema">折线图（双系列）</button>
        <button type="button" class="app__btn" @click="onLoadLineChartSingleSchema">折线图（单系列）</button>
        <button type="button" class="app__btn" @click="onLoadMap2dDefaultSchema">地图（离线 XYZ）</button>
        <button type="button" class="app__btn" @click="onLoadMap2dChinaSchema">地图（中国视角）</button>
        <button type="button" class="app__btn" @click="onLoadMap2dTmsSchema">地图（TMS 对比）</button>
        <button type="button" class="app__btn" @click="onLoadMapWorldFullSchema">国界场景A（全图层）</button>
        <button type="button" class="app__btn" @click="onLoadMapWorldBoundarySchema">国界场景B（仅线）</button>
        <button type="button" class="app__btn" @click="onLoadMapWorldRasterOnlySchema">国界场景C（纯底图）</button>
        <button type="button" class="app__btn" @click="onLoadMapSatelliteSchema">卫星态势地图</button>
        <button type="button" class="app__btn" @click="onLoadGraphViewSchema">通信关系图谱</button>
        <button type="button" class="app__btn" @click="onLoadMapLinkageSchema">地图表格联动</button>
        <button type="button" class="app__btn" @click="onClearSatelliteSelection">清除卫星选中</button>
      </div>
      <p class="app__agent-status" :class="generateStatus === 'error' ? 'app__err' : ''">
        状态：{{ generateStatusLabel }} · Harness {{ harnessConversationId || "未填写" }}
        <span v-if="lastMetadata">
          · steps {{ lastMetadata.steps ?? "—" }} · toolCalls {{ lastMetadata.toolCalls ?? "—" }} ·
          elapsed {{ lastMetadata.elapsed ?? "—" }}
        </span>
        <span v-if="agentStatusMessage"> — {{ agentStatusMessage }}</span>
      </p>
      <details v-if="rejectedAgentSchemaText" class="app__meta">
        <summary>本轮被拒绝的 Agent Schema</summary>
        <pre>{{ rejectedAgentSchemaText }}</pre>
      </details>
      <ul v-if="schemaHistory.length" class="app__rounds">
        <li v-for="(round, index) in schemaHistory" :key="round.versionId">
          <button type="button" class="app__btn" @click="onActivateSchemaVersion(round)">
            v{{ index + 1 }} · {{ round.componentTypes.join(", ") || "无组件" }}
          </button>
        </li>
      </ul>
      <details v-if="metadataPreview" class="app__meta">
        <summary>Harness 诊断</summary>
        <pre>{{ metadataPreview }}</pre>
      </details>
      <HarnessSessionsPanel
        :agent-client="agentClient"
        :conversation-id="harnessConversationId || undefined"
        :conversation-title="currentConversationTitle || undefined"
      />
    </section>

    <div class="app__main">
      <aside class="app__panel app__panel--editor" aria-label="Agent 产物 JSON 与 Mock 数据">
        <div class="app__panel-head">
          <h2>
            {{
              renderArtifact === "business-report"
                ? "Agent 返回的 ReportDocument"
                : "Agent 返回的 UI Schema"
            }}
          </h2>
          <label v-if="renderArtifact === 'ui-schema'" class="app__switch">
            <input v-model="schemaAdvancedEdit" type="checkbox" />
            高级：手动编辑 JSON
          </label>
          <label v-else class="app__switch">
            <input v-model="schemaAdvancedEdit" type="checkbox" />
            高级：手动编辑报告 JSON
          </label>
        </div>
        <textarea
          v-model="artifactEditorText"
          class="app__textarea"
          spellcheck="false"
          :readonly="!schemaAdvancedEdit"
          :aria-label="
            renderArtifact === 'business-report' ? 'ReportDocument（Agent 输出）' : 'UI Schema（Agent 输出）'
          "
        />
        <div class="app__actions">
          <button type="button" class="app__btn" @click="onRenderClick">重新校验并渲染</button>
          <p
            v-if="schemaText.trim() && componentCount === 0"
            class="app__schema-hint"
          >
            左侧已有 Schema 但未进入渲染区：请点「重新校验并渲染」，或勾选「高级：手动编辑 JSON」后保存。
          </p>
        </div>

        <div class="app__mock" aria-label="Mock DataSource 编辑">
          <h3 class="app__mock-title">Mock DataSource（Metric / Chart / Pie / Table）</h3>
          <div v-if="hasSatelliteMapBinding" class="app__mock-map">
            <h4 class="app__mock-subtitle">地图业务点 Mock（satelliteMapData）</h4>
            <div class="app__mock-grid">
              <label class="app__field">
                <span>Feature id</span>
                <select v-model="mapGeoMockForm.featureId">
                  <option
                    v-for="f in satelliteMapData.featureCollection.features"
                    :key="String(f.id)"
                    :value="String(f.id ?? (f.properties as Record<string, unknown>)?.id ?? '')"
                  >
                    {{ f.id }} · {{ (f.properties as Record<string, unknown>)?.name }}
                  </option>
                </select>
              </label>
              <label class="app__field">
                <span>经度</span>
                <input v-model.number="mapGeoMockForm.lng" type="number" step="0.01" />
              </label>
              <label class="app__field">
                <span>纬度</span>
                <input v-model.number="mapGeoMockForm.lat" type="number" step="0.01" />
              </label>
              <label class="app__field">
                <span>status</span>
                <select v-model="mapGeoMockForm.status">
                  <option value="normal">normal</option>
                  <option value="abnormal">abnormal</option>
                </select>
              </label>
              <label class="app__field">
                <span>名称</span>
                <input v-model="mapGeoMockForm.name" type="text" />
              </label>
            </div>
            <div class="app__actions">
              <button type="button" class="app__btn app__btn--primary" @click="onApplyMapGeoMockOnly">
                应用地图点 Mock
              </button>
              <button type="button" class="app__btn" @click="onAddMockSatellite">新增卫星</button>
              <button type="button" class="app__btn" @click="onRemoveMockMapFeature">删除当前点</button>
            </div>
            <p class="app__patch-note">
              顺序：下拉选择 Feature → 改经度/纬度/status/名称 → 点「应用地图点 Mock」。GeoJSON 为
              [经度, 纬度]。新增/删除会立即刷新地图。
            </p>
          </div>
          <div v-if="hasSatelliteTrackBinding" class="app__mock-map">
            <h4 class="app__mock-subtitle">卫星轨迹 Mock（trackCollection）</h4>
            <div class="app__mock-grid">
              <label class="app__field">
                <span>卫星 id</span>
                <select v-model="mapTrackMockForm.satelliteId">
                  <option
                    v-for="f in satelliteMapData.trackCollection.features"
                    :key="String(f.id)"
                    :value="String((f.properties as Record<string, unknown>)?.id ?? '')"
                  >
                    {{ (f.properties as Record<string, unknown>)?.name }}
                  </option>
                </select>
              </label>
              <label class="app__field">
                <span>轨迹首点经度</span>
                <input v-model.number="mapTrackMockForm.lng" type="number" step="0.01" />
              </label>
              <label class="app__field">
                <span>轨迹首点纬度</span>
                <input v-model.number="mapTrackMockForm.lat" type="number" step="0.01" />
              </label>
            </div>
            <button type="button" class="app__btn app__btn--primary" @click="onApplyMapTrackMockOnly">
              应用轨迹首点 Mock
            </button>
          </div>
          <div v-if="hasMap2dInActiveSchema" class="app__mock-map">
            <h4 class="app__mock-subtitle">地图视角（map-2d props）</h4>
            <div class="app__mock-grid">
              <label class="app__field">
                <span>经度 center[0]</span>
                <input v-model.number="mapViewForm.centerLon" type="number" step="0.1" />
              </label>
              <label class="app__field">
                <span>纬度 center[1]</span>
                <input v-model.number="mapViewForm.centerLat" type="number" step="0.1" />
              </label>
              <label class="app__field">
                <span>zoom</span>
                <input v-model.number="mapViewForm.zoom" type="number" min="4" max="8" step="0.5" />
              </label>
              <label class="app__field">
                <span>显示卫星轨迹</span>
                <input v-model="mapViewForm.showSatelliteTracks" type="checkbox" />
              </label>
            </div>
            <button type="button" class="app__btn" @click="onApplyMapViewFromForm">应用地图视角</button>
          </div>
          <div class="app__data-provider" aria-label="业务数据源">
            <p class="app__patch-note">
              业务数据由服务端 <code>DATA_PROVIDER</code> 提供（默认 MCP），经
              <code>POST /api/data/refresh</code> 写入现有 DataSource；不重新生成 Schema。
              当前：
              <code>{{ dataServiceStatus?.provider ?? "—" }}</code>
              <template v-if="lastDataRefreshMeta">
                · 有效来源 <code>{{ lastDataRefreshMeta.effectiveProvider }}</code>
              </template>
            </p>
            <div class="app__actions">
              <button
                type="button"
                class="app__btn"
                :disabled="dataRefreshBusy"
                @click="onRefreshBusinessData"
              >
                {{ dataRefreshBusy ? "刷新中…" : "从数据源刷新业务数据" }}
              </button>
              <button
                v-if="dataServiceStatus?.provider === 'mcp'"
                type="button"
                class="app__btn"
                :disabled="mcpToolsBusy"
                @click="onListMcpTools"
              >
                {{ mcpToolsBusy ? "列举中…" : "MCP tools/list" }}
              </button>
              <button
                type="button"
                class="app__btn"
                :disabled="catalogBusy"
                @click="onFetchDataCatalog"
              >
                {{ catalogBusy ? "拉取中…" : "DataSource catalog" }}
              </button>
            </div>
            <p v-if="catalogOrigin" class="app__patch-note">
              Catalog 来源：<code>{{ catalogOrigin }}</code>
            </p>
            <p v-if="catalogError" class="app__data-error" role="alert">
              {{ catalogError }}
            </p>
            <p
              v-if="mcpToolNames.length > 0"
              class="app__patch-note"
              aria-label="MCP 已发现工具"
            >
              MCP 工具（{{ mcpToolNames.length }}）：
              <code>{{ mcpToolNames.join(", ") }}</code>
            </p>
            <p v-if="mcpToolsError" class="app__data-error" role="alert">
              {{ mcpToolsError }}
            </p>
            <p v-if="dataRefreshError" class="app__data-error" role="alert">
              {{ dataRefreshError }}
            </p>
          </div>
          <div class="app__mock-grid">
            <label class="app__field">
              <span>卫星总数 total · 卡片</span>
              <input v-model.number="mockForm.total" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>正常数量 normal · 卡片</span>
              <input v-model.number="mockForm.normal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>异常数量 abnormal · 卡片</span>
              <input v-model.number="mockForm.abnormal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>覆盖率 coverage · 卡片</span>
              <input v-model.number="mockForm.coverage" type="number" step="0.1" min="0" max="100" />
            </label>
            <label class="app__field">
              <span>通信数量 commCount · 柱状图</span>
              <input v-model.number="mockForm.commCount" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>11:00 normal · 折线图</span>
              <input v-model.number="mockForm.trendNormal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>11:00 abnormal · 折线图</span>
              <input v-model.number="mockForm.trendAbnormal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>SAT-001 状态 · 表格</span>
              <input v-model="mockForm.sat001Status" type="text" />
            </label>
          </div>
          <div class="app__actions">
            <button type="button" class="app__btn" @click="applyMockDataFromForm">应用 Mock 数据</button>
            <button type="button" class="app__btn" @click="onPresetMockUpdate">
              修改数据（验收：total=150）
            </button>
          </div>
          <p class="app__patch-note">
            点击「应用 Mock 数据」会写入 satelliteOverview、satelliteTypeStats、satelliteTrend、satelliteInventory；
            Schema 不变，各图表经 BindingEngine 自动刷新。
          </p>
        </div>
      </aside>

      <section class="app__panel app__panel--preview" aria-label="渲染预览">
        <div class="app__panel-head">
          <h2>实时渲染</h2>
        </div>
        <!-- 预览内容区：Preview Shell 统一容器，内部分支仅切换渲染器 -->
        <div class="app__preview-body">
          <PreviewShell>
            <ReportRenderer
              v-if="renderArtifact === 'business-report' && activeReportDocument"
              :document="activeReportDocument"
            />
            <p
              v-else-if="renderArtifact === 'business-report'"
              class="app__empty app__err"
            >
              {{ reportValidationSummary.message }}
            </p>
            <SchemaRenderer v-else-if="activeSchema" :schema="activeSchema" />
            <p v-else class="app__empty">请输入合法 Schema 后点击「重新校验并渲染」</p>
          </PreviewShell>
        </div>
      </section>
    </div>

    <footer class="app__status" aria-live="polite">
      <div class="app__status-item">
        <span class="app__status-label">Agent</span>
        <span>{{ generateStatusLabel }}</span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">{{
          renderArtifact === "business-report" ? "报告校验" : "Schema 校验"
        }}</span>
        <span
          :class="
            (renderArtifact === 'business-report' ? reportValidationSummary : validationSummary).ok
              ? 'app__ok'
              : 'app__err'
          "
        >
          {{
            renderArtifact === "business-report"
              ? reportValidationSummary.message
              : validationSummary.message
          }}
        </span>
      </div>
      <div v-if="renderArtifact === 'ui-schema'" class="app__status-item">
        <span class="app__status-label">组件数量</span>
        <span>{{ componentCount }}</span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">组件类型</span>
        <span>{{ componentTypes.length ? componentTypes.join(", ") : "—" }}</span>
      </div>
    </footer>
  </div>
</template>

<style>
body {
  margin: 0;
  font-family:
    system-ui,
    -apple-system,
    "Segoe UI",
    Roboto,
    "Helvetica Neue",
    Arial,
    sans-serif;
  background: var(--color-page);
  color: var(--color-text-primary);
}

code {
  font-size: 0.88em;
  padding: 2px 6px;
  background: var(--color-surface-active);
  border-radius: var(--radius-sm);
  color: var(--color-text-primary);
}
</style>

<style scoped>
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  max-width: 1280px;
  margin: 0 auto;
  padding: 20px 20px 16px;
  box-sizing: border-box;
}

.app__top {
  margin-bottom: 12px;
}

.app__nl {
  background: var(--color-surface);
  border-radius: var(--radius-xl);
  padding: 14px 16px;
  margin-bottom: 14px;
  box-shadow: var(--shadow-md);
  color: var(--color-text-primary);
}

.app__nl-label {
  display: block;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}

.app__nl-input {
  width: 100%;
  margin-bottom: 8px;
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-sizing: border-box;
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 13px;
}

.app__session {
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}

.app__session-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.app__session-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.app__conv-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 180px;
  overflow: auto;
}

.app__conv-btn {
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-muted);
  cursor: pointer;
}

.app__conv-btn--active {
  border-color: var(--color-primary);
  background: var(--color-primary-subtle);
}

.app__conv-title {
  display: block;
  font-size: 13px;
  font-weight: 600;
}

.app__conv-meta {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--color-text-muted);
  font-family: ui-monospace, Consolas, monospace;
}

.app__msg-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__rounds {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.app__meta {
  margin-top: 10px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__meta pre {
  max-height: 220px;
  overflow: auto;
  padding: 8px 10px;
  background: var(--color-surface-muted);
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

.app__nl-textarea {
  width: 100%;
  min-height: 72px;
  resize: vertical;
  font-size: 14px;
  line-height: 1.5;
  padding: 10px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-sizing: border-box;
  font-family: inherit;
}

.app__agent-status {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.app__panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.app__panel-head h2 {
  margin: 0;
}

.app__switch {
  font-size: 12px;
  color: var(--color-text-muted);
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}

.app__textarea[readonly] {
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
}

.app__top-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}

.app__top-row .app__title {
  margin: 0;
}

.app__title {
  margin: 0 0 6px;
  font-size: 22px;
  font-weight: 600;
}

.app__hint {
  margin: 0;
  font-size: 13px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}

.app__main {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  min-height: 420px;
}

@media (max-width: 900px) {
  .app__main {
    grid-template-columns: 1fr;
  }
}

.app__panel {
  background: var(--color-surface);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-md);
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.app__panel-head h2 {
  font-size: 15px;
  font-weight: 600;
}

.app__textarea {
  flex: 1;
  min-height: 220px;
  width: 100%;
  resize: vertical;
  font-family: ui-monospace, "Cascadia Code", "Consolas", monospace;
  font-size: 12px;
  line-height: 1.45;
  padding: 10px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: 8px;
  box-sizing: border-box;
}

.app__textarea:focus {
  outline: 2px solid var(--color-focus-ring);
  border-color: var(--color-primary);
}

.app__mock {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--color-border);
}

.app__mock-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
}

.app__mock-map {
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}

.app__mock-subtitle {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.app__mock-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
}

.app__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__field input {
  padding: 6px 8px;
  border: 1px solid var(--color-border-strong);
  border-radius: 6px;
  font-size: 13px;
}

.app__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.app__btn {
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  cursor: pointer;
}

.app__btn:hover {
  background: var(--color-surface-hover);
}

.app__btn--primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-inverse);
}

.app__btn--primary:hover {
  background: var(--color-primary-hover);
}

.app__data-error {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--color-danger);
  line-height: 1.45;
}

.app__patch-note {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.app__preview-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.app__empty {
  color: var(--color-text-muted);
  font-size: 14px;
}

.app__status {
  margin-top: 14px;
  padding: 12px 16px;
  background: var(--color-surface);
  border-radius: var(--radius-xl);
  display: flex;
  flex-wrap: wrap;
  gap: 20px 32px;
  font-size: 13px;
  box-shadow: var(--shadow-sm);
  color: var(--color-text-primary);
}

.app__status-label {
  display: block;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-disabled);
  margin-bottom: 2px;
}

.app__ok {
  color: var(--color-success);
  font-weight: 500;
}

.app__schema-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--color-warning);
  line-height: 1.4;
}

.app__err {
  color: var(--color-danger);
  font-weight: 500;
}
</style>