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
  setDataProviderSelection,
  mergeDataServiceStatus,
  type DataRegistryResponse,
  type DataServiceStatus,
} from "@/data/dataServiceClient";
import { summarizeSat001, traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { resolveAction } from "@/runtime/ActionRegistry";
import HarnessSessionsPanel from "@/components/HarnessSessionsPanel.vue";
/** 左侧工作区：对话栏竖向 Tab + 可收缩内容 */
import AppWorkspaceLeftRail from "@/components/AppWorkspaceLeftRail.vue";
/** 右侧工作区：五宫格可收缩面板 */
import AppWorkspaceRightRail, {
  type RightWorkspacePanelId,
} from "@/components/AppWorkspaceRightRail.vue";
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
/** 切换 Mock / MCP Provider 进行中 */
const providerSwitchBusy = ref(false);
/** 切换数据源后的可读提示 */
const providerSwitchMessage = ref("");
/** 当前服务端是否支持页面内 Mock/MCP 切换（旧 server 进程为 false） */
const runtimeProviderSwitchSupported = ref(false);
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

/** Mock 联调区操作反馈（抽屉内） */
const mockLabMessage = ref("");

/**
 * 计算已有地图业务点选项。
 * 返回 { id, label } 列表，供卫星 id 输入框 datalist 使用。
 * 作用：支持选择已有卫星或输入新 id。
 */
const mapGeoFeaturePickerOptions = computed(() => {
  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
  return features.map((f) => {
    const id = String(f.id ?? f.properties?.id ?? "");
    const name = String(f.properties?.name ?? id);
    return { id, label: `${id} · ${name}` };
  });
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

/**
 * 在现有 SAT-*** 编号中取下一个未占用的卫星 id。
 *
 * @param features - 当前 featureCollection
 */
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
  const msg = c
    ? `已应用 ${id} → Mock 数据 [${c[0]}, ${c[1]}] status=${String(applied?.properties?.status ?? "")}`
    : `应用失败：未找到 Feature id「${id}」（可从列表选择或新增卫星）`;
  agentStatusMessage.value = msg;
  mockLabMessage.value = msg;
}

/**
 * 新增一颗演示卫星：使用表单中的名称与经纬度，立即刷新地图图层。
 * 同步追加 satelliteInventory 行，便于表格联动 Schema。
 */
function onAddMockSatellite(): void {
  mockLabMessage.value = "";
  if (!hasSatelliteMapBinding.value) {
    mockLabMessage.value = "当前 Schema 未绑定 geojson，请先加载「卫星态势地图」等含地图绑定的示例。";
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

  const features = satelliteMapData.featureCollection
    .features as MapGeoFeature[];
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
  agentStatusMessage.value = mockLabMessage.value;
}

/**
 * 一次应用指标/图表/表格 Mock（不含地图点位）。
 */
function onApplyMetricsMockOnly(): void {
  mockLabMessage.value = "";
  applyMockDataFromForm();
  if (hasSatelliteMapBinding.value) {
    mockLabMessage.value = "已应用指标与表格 Mock。";
  } else {
    mockLabMessage.value = "已应用指标与表格 Mock（未改动地图点位）。";
  }
  agentStatusMessage.value = mockLabMessage.value;
}

/**
 * 一次应用地图业务点、轨迹首点与 map-2d 视角（按 Schema 能力启用）。
 */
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
  agentStatusMessage.value = mockLabMessage.value;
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
  activeRightPanel.value = "schema";
  rightRailExpanded.value = true;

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
    const status = await fetchDataServiceStatus();
    dataServiceStatus.value = status;
    runtimeProviderSwitchSupported.value =
      status.capabilities?.runtimeProviderSwitch === true ||
      typeof status.envProvider === "string";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataRefreshError.value = message;
  }
}

/**
 * 将 Provider 切换 API 的响应写入状态，使顶部 Mock/MCP 按钮立即高亮。
 *
 * @param patch - POST /api/data/provider 响应
 */
function applyDataProviderSelectionToStatus(
  patch: Parameters<typeof mergeDataServiceStatus>[1],
): void {
  dataServiceStatus.value = mergeDataServiceStatus(dataServiceStatus.value, patch);
  runtimeProviderSwitchSupported.value = true;
}

/**
 * 计算服务端当前配置的 Provider（mock | mcp）。
 * 返回 null 表示尚未拉取状态或值非法。
 */
const configuredDataProvider = computed((): "mock" | "mcp" | null => {
  const provider = dataServiceStatus.value?.provider;
  if (provider === "mock" || provider === "mcp") {
    return provider;
  }
  return null;
});

/**
 * 计算最近一次刷新实际写入 Registry 的数据来源。
 * MCP 显式降级时可能与 configuredDataProvider 不同。
 */
const lastEffectiveDataProvider = computed((): "mock" | "mcp" | null => {
  const fromMeta = lastDataRefreshMeta.value?.effectiveProvider;
  if (fromMeta === "mock" || fromMeta === "mcp") {
    return fromMeta;
  }
  const fromStatus = dataServiceStatus.value?.lastEffectiveProvider;
  if (fromStatus === "mock" || fromStatus === "mcp") {
    return fromStatus;
  }
  return null;
});

/**
 * 计算切换 Provider 后用于验收的业务指标快照（来自当前 DataSource Store）。
 * 返回各字段数值与表格行数，供数据源抽屉展示「切换效果」。
 */
const businessDataEffectPreview = computed(() => ({
  total: satelliteOverview.total,
  normal: satelliteOverview.normal,
  abnormal: satelliteOverview.abnormal,
  coverage: satelliteOverview.coverage,
  inventoryRows: satelliteInventory.rows.length,
  refreshedAt:
    lastDataRefreshMeta.value?.refreshedAt ?? dataServiceStatus.value?.lastRefreshAt ?? null,
}));

/**
 * 是否出现「配置 MCP 但实际写入 Mock」等显式降级。
 */
const isDataProviderDegraded = computed((): boolean => {
  if (lastDataRefreshMeta.value?.degraded) {
    return true;
  }
  const configured = configuredDataProvider.value;
  const effective = lastEffectiveDataProvider.value;
  return Boolean(configured && effective && configured !== effective);
});

/**
 * 在数据源抽屉中切换业务 Provider，并自动刷新页面绑定数据以展示效果。
 *
 * @param kind - mock 或 mcp
 */
async function onSelectDataProvider(kind: "mock" | "mcp"): Promise<void> {
  if (providerSwitchBusy.value || dataRefreshBusy.value) {
    return;
  }
  if (!runtimeProviderSwitchSupported.value) {
    providerSwitchMessage.value = "";
    dataRefreshError.value =
      "当前后端未支持页面切换数据源（缺少 POST /api/data/provider）。请在项目目录停止并重新执行 npm run server 后重试。";
    return;
  }
  providerSwitchMessage.value = "";
  dataRefreshError.value = "";

  if (configuredDataProvider.value === kind) {
    providerSwitchMessage.value = "已是当前来源，正在重新拉取数据…";
    await onRefreshBusinessData();
    providerSwitchMessage.value = "已用当前来源重新刷新，右侧指标与图表已更新。";
    return;
  }

  providerSwitchBusy.value = true;
  try {
    const selection = await setDataProviderSelection(kind);
    applyDataProviderSelectionToStatus(selection);
    providerSwitchMessage.value =
      kind === "mock" ? "已切换为 Mock，正在写入演示数据…" : "已切换为 MCP，正在拉取远程 Registry…";
    await onRefreshBusinessData();
    providerSwitchMessage.value = `切换完成（${kind}）。下方指标为当前 Store 中的业务数据，预览区已同步。`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataRefreshError.value = message;
    providerSwitchMessage.value = "";
    await loadDataServiceStatus();
  } finally {
    providerSwitchBusy.value = false;
  }
}

/**
 * 清除进程内 Provider 覆盖，恢复仅跟随环境变量 DATA_PROVIDER。
 */
async function onResetDataProviderToEnv(): Promise<void> {
  if (providerSwitchBusy.value || dataRefreshBusy.value) {
    return;
  }
  if (!dataServiceStatus.value?.providerOverride) {
    providerSwitchMessage.value = "当前未覆盖环境变量，无需恢复。";
    return;
  }
  providerSwitchBusy.value = true;
  providerSwitchMessage.value = "";
  try {
    const selection = await setDataProviderSelection(null);
    applyDataProviderSelectionToStatus(selection);
    await loadDataServiceStatus();
    providerSwitchMessage.value = `已恢复环境默认（${dataServiceStatus.value?.envProvider ?? "—"}），正在刷新…`;
    await onRefreshBusinessData();
    providerSwitchMessage.value = "已恢复环境默认并完成数据刷新。";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    dataRefreshError.value = message;
  } finally {
    providerSwitchBusy.value = false;
  }
}

function isConfiguredProviderActive(kind: "mock" | "mcp"): boolean {
  return configuredDataProvider.value === kind;
}

function isEffectiveProviderActive(kind: "mock" | "mcp"): boolean {
  return lastEffectiveDataProvider.value === kind;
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

/** 左侧聊天区是否展开 */
const leftRailExpanded = ref(true);
/** 右侧工具区是否展开内容 */
const rightRailExpanded = ref(true);
/** 右侧当前面板 */
const activeRightPanel = ref<RightWorkspacePanelId>("schema");

/** 右侧五个竖向 Tab 的配置（顺序固定） */
const RIGHT_WORKSPACE_PANELS = [
  { id: "schema" as const, label: "Agent 返回的 UI Schema", short: "Schema" },
  { id: "session" as const, label: "会话管理", short: "会话" },
  { id: "tools" as const, label: "本地示例 Schema", short: "示例" },
  { id: "mock" as const, label: "Mock / 数据源", short: "Mock" },
  { id: "debug" as const, label: "运行日志（调试）", short: "日志" },
];

/**
 * 监听右侧 Mock 面板激活。
 * 回调不返回清理函数。
 * 作用：切到 Mock 时刷新 Provider 状态供切换与高亮展示。
 */
watch(activeRightPanel, (panel) => {
  if (panel === "mock") {
    void loadDataServiceStatus();
  }
});

/** 内置本地示例 Schema 的标识，与示例面板按钮一一对应 */
type LocalExamplePresetId =
  /** 本地默认态势页 */
  | "default"
  /** 饼图专项测试 */
  | "pie-test"
  /** 环形图测试 */
  | "pie-donut"
  /** 默认页附加饼图 */
  | "default-with-pie"
  /** 双系列折线图 */
  | "line-dual"
  /** 单系列折线图 */
  | "line-single"
  /** 离线 XYZ 底图 */
  | "map-default"
  /** 中国视角地图 */
  | "map-china"
  /** TMS 底图对比 */
  | "map-tms"
  /** 国界场景 A（全图层） */
  | "map-world-full"
  /** 国界场景 B（仅界线） */
  | "map-world-boundary"
  /** 国界场景 C（纯底图） */
  | "map-world-raster"
  /** 卫星态势地图 */
  | "map-satellite"
  /** 通信关系图谱 */
  | "graph-view"
  /** 地图与表格联动 */
  | "map-linkage";

/**
 * 规范化 Schema JSON 文本以便比较是否与某份内置示例完全一致。
 *
 * @param text - 原始 Schema 或示例 JSON 字符串
 * @returns 规范化后的字符串；非 JSON 时返回 trim 后的原文
 */
function normalizeSchemaTextForCompare(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }
  try {
    return JSON.stringify(JSON.parse(trimmed));
  } catch {
    return trimmed;
  }
}

/** 本地示例 id 与内置 JSON 映射（仅用于示例面板高亮判定） */
const LOCAL_EXAMPLE_JSON_BY_ID: Record<LocalExamplePresetId, string> = {
  default: DEFAULT_UI_SCHEMA_JSON,
  "pie-test": PIE_CHART_TEST_UI_SCHEMA_JSON,
  "pie-donut": PIE_CHART_DONUT_UI_SCHEMA_JSON,
  "default-with-pie": DEFAULT_WITH_PIE_UI_SCHEMA_JSON,
  "line-dual": LINE_CHART_DUAL_UI_SCHEMA_JSON,
  "line-single": LINE_CHART_SINGLE_UI_SCHEMA_JSON,
  "map-default": MAP_2D_DEFAULT_UI_SCHEMA_JSON,
  "map-china": MAP_2D_CHINA_UI_SCHEMA_JSON,
  "map-tms": MAP_2D_TMS_UI_SCHEMA_JSON,
  "map-world-full": MAP_2D_WORLD_FULL_UI_SCHEMA_JSON,
  "map-world-boundary": MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON,
  "map-world-raster": MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON,
  "map-satellite": MAP_2D_SATELLITE_UI_SCHEMA_JSON,
  "graph-view": GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA_JSON,
  "map-linkage": MAP_2D_LINKAGE_UI_SCHEMA_JSON,
};

/**
 * 计算当前编辑区 Schema 是否等于某内置本地示例。
 * 返回匹配的示例 id；非 UI 页面或内容不一致时为 null。
 */
const activeLocalExampleId = computed((): LocalExamplePresetId | null => {
  if (renderArtifact.value !== "ui-schema") {
    return null;
  }
  const current = normalizeSchemaTextForCompare(schemaText.value);
  if (!current) {
    return null;
  }
  for (const [id, json] of Object.entries(LOCAL_EXAMPLE_JSON_BY_ID) as Array<
    [LocalExamplePresetId, string]
  >) {
    if (normalizeSchemaTextForCompare(json) === current) {
      return id;
    }
  }
  return null;
});

/**
 * 计算当前 Schema 文本与会话历史中的哪一条版本记录一致。
 * 用于 v1 / v2 等版本按钮高亮。
 */
const activeSchemaVersionId = computed((): string | null => {
  if (renderArtifact.value !== "ui-schema") {
    return null;
  }
  const current = normalizeSchemaTextForCompare(schemaText.value);
  if (!current) {
    return null;
  }
  for (const round of schemaHistory.value) {
    if (normalizeSchemaTextForCompare(round.uiSchemaText) === current) {
      return round.versionId;
    }
  }
  return null;
});

/**
 * 判断示例面板中某个本地示例按钮是否应显示为选中。
 *
 * @param id - 本地示例预设 id
 */
function isLocalExampleActive(id: LocalExamplePresetId): boolean {
  return activeLocalExampleId.value === id;
}

/**
 * 判断某个 Schema 历史版本按钮是否应显示为选中。
 *
 * @param versionId - 版本记录 id
 */
function isSchemaVersionActive(versionId: string): boolean {
  return activeSchemaVersionId.value === versionId;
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
        中间为实时渲染；左侧为对话输入；右侧 Tab 可切换 Schema、会话、示例、Mock、日志。本地代理发送 <code>goal</code>（含产物模式标记）。
        当前：<code>{{ agentClientMode }}</code> · 渲染：
        <code>{{ renderArtifact === "business-report" ? "业务报告" : "UI 页面" }}</code>
      </p>
    </header>

    <div class="app__workspace">
      <AppWorkspaceLeftRail v-model:expanded="leftRailExpanded">
          <div class="app__session-compact">
            <div class="app__session-head">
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
                  刷新
                </button>
              </div>
            </div>
            <p class="app__patch-note app__patch-note--tight">
              <strong>{{ currentConversationTitle || "未选择" }}</strong>
              <code>{{ harnessConversationId || "—" }}</code>
            </p>
            <p class="app__patch-note">
              Schema 版本与 JSON 在右侧「Schema」Tab；本地示例、Mock 与日志在其它 Tab 切换。
            </p>
          </div>
          <div class="app__generation-mode">
            <label class="app__nl-label" for="generation-mode">生成模式</label>
            <select id="generation-mode" v-model="generationMode" class="app__select">
              <option v-for="mode in GENERATION_MODES" :key="mode" :value="mode">
                {{ generationModeLabel(mode) }}
              </option>
            </select>
          </div>
          <label class="app__nl-label" for="nl-input">自然语言需求</label>
          <textarea
            id="nl-input"
            v-model="naturalLanguageInput"
            class="app__nl-textarea app__nl-textarea--tall"
            rows="8"
            placeholder="例如：在现有页面增加一张异常卫星指标卡…"
          />
          <div class="app__actions app__actions--primary">
            <button
              type="button"
              class="app__btn app__btn--primary"
              :disabled="generateStatus === 'loading' || !harnessConversationId"
              @click="onGenerateFromNaturalLanguage"
            >
              Agent 生成
            </button>
            <button
              type="button"
              class="app__btn"
              :disabled="!harnessConversationId"
              @click="onRestorePreviousSchemaVersion"
            >
              恢复上一版本
            </button>
          </div>
          <p class="app__agent-status" :class="generateStatus === 'error' ? 'app__err' : ''">
            状态：{{ generateStatusLabel }} · {{ harnessConversationId || "未填写" }}
            <span v-if="lastMetadata">
              · steps {{ lastMetadata.steps ?? "—" }} · toolCalls {{ lastMetadata.toolCalls ?? "—" }}
            </span>
            <span v-if="agentStatusMessage"> — {{ agentStatusMessage }}</span>
          </p>
      </AppWorkspaceLeftRail>

      <section class="app__center app__panel app__panel--preview" aria-label="渲染预览">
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

      <AppWorkspaceRightRail
        v-model:expanded="rightRailExpanded"
        v-model:active-panel="activeRightPanel"
        :panels="RIGHT_WORKSPACE_PANELS"
      >
        <template #schema>
          <section v-if="schemaHistory.length" class="app__schema-versions" aria-label="本会话 Schema 版本">
            <p class="app__schema-versions-label">Agent 生成版本（点击切换编辑区与预览）</p>
            <ul class="app__schema-versions-list">
              <li v-for="(round, index) in schemaHistory" :key="round.versionId">
                <button
                  type="button"
                  class="app__schema-version-btn"
                  :class="{ 'app__schema-version-btn--active': isSchemaVersionActive(round.versionId) }"
                  @click="onActivateSchemaVersion(round)"
                >
                  <span class="app__schema-version-btn__title">v{{ index + 1 }}</span>
                  <span class="app__schema-version-btn__meta">
                    {{ round.componentTypes.join(", ") || "无组件" }}
                  </span>
                </button>
              </li>
            </ul>
          </section>
          <div class="app__panel-head app__panel-head--in-rail">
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
            class="app__textarea app__textarea--rail"
            spellcheck="false"
            :readonly="!schemaAdvancedEdit"
            :aria-label="
              renderArtifact === 'business-report' ? 'ReportDocument（Agent 输出）' : 'UI Schema（Agent 输出）'
            "
          />
          <div class="app__actions">
            <button type="button" class="app__btn" @click="onRenderClick">重新校验并渲染</button>
          </div>
          <p v-if="schemaText.trim() && componentCount === 0" class="app__schema-hint">
            Schema 未进入渲染区：点「重新校验并渲染」，或勾选「高级：手动编辑 JSON」。
          </p>
        </template>

        <template #session>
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
      <p v-else class="app__patch-note">暂无历史会话，请在左侧对话栏点击「新建会话」。</p>
      <details v-if="harnessMessages.length" class="app__meta">
        <summary>Harness 历史消息（{{ harnessMessages.length }}）</summary>
        <ul class="app__msg-list">
          <li v-for="msg in harnessMessages" :key="msg.id ?? msg.created_at">
            <strong>{{ msg.role }}</strong>：{{ (msg.content ?? "").slice(0, 200) }}
          </li>
        </ul>
      </details>
        </template>

        <template #tools>
      <p class="app__patch-note">本地加载示例页面，不经过 Agent。加载后左侧 JSON 与右侧预览会同步更新。</p>
      <div class="app__actions app__actions--wrap app__example-grid">
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('default') }"
          @click="onLoadDefaultSchema"
        >
          本地默认页（不经 Agent）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('pie-test') }"
          @click="onLoadPieChartTestSchema"
        >
          饼图测试 Schema
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('pie-donut') }"
          @click="onLoadPieDonutTestSchema"
        >
          环形图测试 Schema
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('default-with-pie') }"
          @click="onLoadDefaultWithPieSchema"
        >
          默认页 + 饼图
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('line-dual') }"
          @click="onLoadLineChartDualSchema"
        >
          折线图（双系列）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('line-single') }"
          @click="onLoadLineChartSingleSchema"
        >
          折线图（单系列）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-default') }"
          @click="onLoadMap2dDefaultSchema"
        >
          地图（离线 XYZ）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-china') }"
          @click="onLoadMap2dChinaSchema"
        >
          地图（中国视角）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-tms') }"
          @click="onLoadMap2dTmsSchema"
        >
          地图（TMS 对比）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-world-full') }"
          @click="onLoadMapWorldFullSchema"
        >
          国界场景A（全图层）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-world-boundary') }"
          @click="onLoadMapWorldBoundarySchema"
        >
          国界场景B（仅线）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-world-raster') }"
          @click="onLoadMapWorldRasterOnlySchema"
        >
          国界场景C（纯底图）
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-satellite') }"
          @click="onLoadMapSatelliteSchema"
        >
          卫星态势地图
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('graph-view') }"
          @click="onLoadGraphViewSchema"
        >
          通信关系图谱
        </button>
        <button
          type="button"
          class="app__btn app__btn--chip"
          :class="{ 'app__btn--active': isLocalExampleActive('map-linkage') }"
          @click="onLoadMapLinkageSchema"
        >
          地图表格联动
        </button>
        <button type="button" class="app__btn app__btn--chip" @click="onClearSatelliteSelection">
          清除卫星选中
        </button>
      </div>
      <details v-if="rejectedAgentSchemaText" class="app__meta app__meta--debug">
        <summary>本轮被拒绝的 Agent Schema</summary>
        <pre>{{ rejectedAgentSchemaText }}</pre>
      </details>
      <details v-if="metadataPreview" class="app__meta app__meta--debug">
        <summary>Harness 诊断</summary>
        <pre>{{ metadataPreview }}</pre>
      </details>
        </template>

        <template #mock>
      <div class="app__mock-unified" aria-label="本地 Mock 联调">
        <h3 class="app__mock-title">本地 Mock 联调（指标 / 地图 / 表格）</h3>
        <p class="app__patch-note">
          除下方「业务数据来源」外，指标、地图点位与表格数据集中在此编辑。新增卫星：填写<strong>名称</strong>与经纬度后点「新增卫星并显示」。
        </p>
        <p v-if="mockLabMessage" class="app__provider-msg" role="status">{{ mockLabMessage }}</p>

        <section class="app__mock-section">
          <h4 class="app__mock-subtitle">指标与表格</h4>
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
        </section>

        <section
          v-if="hasSatelliteMapBinding || hasSatelliteTrackBinding || hasMap2dInActiveSchema"
          class="app__mock-section"
        >
          <h4 class="app__mock-subtitle">地图（satelliteMapData / map-2d）</h4>
          <div v-if="hasSatelliteMapBinding" class="app__mock-grid">
            <label class="app__field">
              <span>卫星 id（可输入或从列表选）</span>
              <input
                v-model="mapGeoMockForm.featureId"
                type="text"
                list="map-geo-feature-ids"
                placeholder="SAT-001 或留空自动分配"
              />
              <datalist id="map-geo-feature-ids">
                <option
                  v-for="opt in mapGeoFeaturePickerOptions"
                  :key="opt.id"
                  :value="opt.id"
                  :label="opt.label"
                />
              </datalist>
            </label>
            <label class="app__field">
              <span>名称（新增时必填）</span>
              <input v-model="mapGeoMockForm.name" type="text" placeholder="例如：试验星一号" />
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
          </div>
          <div v-if="hasSatelliteTrackBinding" class="app__mock-grid">
            <label class="app__field">
              <span>轨迹卫星 id</span>
              <input
                v-model="mapTrackMockForm.satelliteId"
                type="text"
                list="map-track-satellite-ids"
              />
              <datalist id="map-track-satellite-ids">
                <option
                  v-for="f in satelliteMapData.trackCollection.features"
                  :key="String(f.id)"
                  :value="String((f.properties as Record<string, unknown>)?.id ?? '')"
                />
              </datalist>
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
          <div v-if="hasMap2dInActiveSchema" class="app__mock-grid">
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
            <label class="app__field app__field--checkbox">
              <span>显示卫星轨迹</span>
              <input v-model="mapViewForm.showSatelliteTracks" type="checkbox" />
            </label>
          </div>
        </section>

        <div class="app__actions app__actions--wrap">
          <button type="button" class="app__btn app__btn--primary" @click="onApplyMetricsMockOnly">
            应用指标与表格 Mock
          </button>
          <button
            v-if="hasSatelliteMapBinding || hasMap2dInActiveSchema"
            type="button"
            class="app__btn"
            @click="onApplyMapMockBundle"
          >
            应用地图 Mock
          </button>
          <button
            v-if="hasSatelliteMapBinding"
            type="button"
            class="app__btn"
            @click="onApplyMapGeoMockOnly"
          >
            更新当前点位
          </button>
          <button
            v-if="hasSatelliteMapBinding"
            type="button"
            class="app__btn app__btn--primary"
            @click="onAddMockSatellite"
          >
            新增卫星并显示
          </button>
          <button
            v-if="hasSatelliteMapBinding"
            type="button"
            class="app__btn"
            @click="onRemoveMockMapFeature"
          >
            删除当前点
          </button>
          <button type="button" class="app__btn" @click="onPresetMockUpdate">
            验收预设（total=150）
          </button>
        </div>

        <p v-if="!hasSatelliteMapBinding" class="app__patch-note">
          地图点位编辑需先加载「卫星态势地图」或「地图表格联动」等含 geojson 绑定的 Schema。
        </p>
      </div>

      <div class="app__data-provider" aria-label="业务数据来源">
          <h4 class="app__mock-subtitle">业务数据来源（Mock / MCP）</h4>
          <p
            v-if="!runtimeProviderSwitchSupported"
            class="app__data-error app__provider-unsupported"
            role="alert"
          >
            当前 <code>npm run server</code> 进程较旧，无法在页面切换 Mock/MCP。请停止终端中的 server
            后重新执行 <code>npm run server</code>，再打开本抽屉重试。
          </p>
          <div
            class="app__provider-switch"
            role="group"
            aria-label="切换服务端 Provider"
          >
            <button
              type="button"
              class="app__btn app__btn--chip app__provider-option"
              :class="{ 'app__btn--active': isConfiguredProviderActive('mock') }"
              :disabled="providerSwitchBusy || dataRefreshBusy || !runtimeProviderSwitchSupported"
              @click="onSelectDataProvider('mock')"
            >
              Mock 本地演示
            </button>
            <button
              type="button"
              class="app__btn app__btn--chip app__provider-option"
              :class="{ 'app__btn--active': isConfiguredProviderActive('mcp') }"
              :disabled="providerSwitchBusy || dataRefreshBusy || !runtimeProviderSwitchSupported"
              @click="onSelectDataProvider('mcp')"
            >
              MCP 远程服务
            </button>
          </div>
          <p class="app__patch-note app__provider-meta">
            当前配置：<strong>{{ configuredDataProvider ?? "—" }}</strong>
            · 环境变量默认：<code>{{ dataServiceStatus?.envProvider ?? "—" }}</code>
            <template v-if="dataServiceStatus?.providerOverride">
              · <span class="app__provider-override">已临时覆盖环境变量</span>
              <button
                type="button"
                class="app__link-btn"
                :disabled="providerSwitchBusy || dataRefreshBusy"
                @click="onResetDataProviderToEnv"
              >
                恢复环境默认
              </button>
            </template>
          </p>
          <div
            v-if="lastEffectiveDataProvider || businessDataEffectPreview.refreshedAt"
            class="app__provider-effect"
            aria-live="polite"
          >
            <p class="app__provider-effect-title">切换 / 刷新后的数据效果</p>
            <div class="app__provider-badges">
              <span
                class="app__provider-badge"
                :class="{ 'app__provider-badge--active': isEffectiveProviderActive('mock') }"
              >
                写入 Mock
              </span>
              <span
                class="app__provider-badge"
                :class="{ 'app__provider-badge--active': isEffectiveProviderActive('mcp') }"
              >
                写入 MCP
              </span>
            </div>
            <p v-if="isDataProviderDegraded" class="app__data-error app__provider-degraded" role="status">
              已配置 {{ configuredDataProvider }}，但实际写入
              {{ lastEffectiveDataProvider }}（MCP_FALLBACK_TO_MOCK 或 MCP 不可用）。
              若需要纯 Mock，请点上方「Mock 本地演示」切换配置（需新版 server）。
            </p>
            <ul class="app__provider-metrics">
              <li>卫星总数 <strong>{{ businessDataEffectPreview.total }}</strong></li>
              <li>正常 <strong>{{ businessDataEffectPreview.normal }}</strong></li>
              <li>异常 <strong>{{ businessDataEffectPreview.abnormal }}</strong></li>
              <li>覆盖率 <strong>{{ businessDataEffectPreview.coverage }}%</strong></li>
              <li>列表行数 <strong>{{ businessDataEffectPreview.inventoryRows }}</strong></li>
            </ul>
            <p v-if="businessDataEffectPreview.refreshedAt" class="app__patch-note">
              最近刷新：<code>{{ businessDataEffectPreview.refreshedAt }}</code>
            </p>
          </div>
          <p v-if="providerSwitchMessage" class="app__provider-msg" role="status">
            {{ providerSwitchMessage }}
          </p>
          <p class="app__patch-note">
            切换后自动调用 <code>POST /api/data/refresh</code> 写入 DataSource，右侧预览区图表/卡片会立即更新。
            <template v-if="dataServiceStatus?.mcpTransport">
              MCP 传输：<code>{{ dataServiceStatus.mcpTransport }}</code>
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
              v-if="configuredDataProvider === 'mcp'"
              type="button"
              class="app__btn"
              :disabled="mcpToolsBusy"
              @click="onListMcpTools"
            >
              {{ mcpToolsBusy ? "列举中…" : "MCP tools/list" }}
            </button>
            <button type="button" class="app__btn" :disabled="catalogBusy" @click="onFetchDataCatalog">
              {{ catalogBusy ? "拉取中…" : "DataSource catalog" }}
            </button>
          </div>
          <p v-if="catalogOrigin" class="app__patch-note">Catalog 来源：<code>{{ catalogOrigin }}</code></p>
          <p v-if="catalogError" class="app__data-error" role="alert">{{ catalogError }}</p>
          <p v-if="mcpToolNames.length > 0" class="app__patch-note">
            MCP 工具（{{ mcpToolNames.length }}）：<code>{{ mcpToolNames.join(", ") }}</code>
          </p>
          <p v-if="mcpToolsError" class="app__data-error" role="alert">{{ mcpToolsError }}</p>
          <p v-if="dataRefreshError" class="app__data-error" role="alert">{{ dataRefreshError }}</p>
        </div>
        </template>

        <template #debug>
          <HarnessSessionsPanel
            flat
            :agent-client="agentClient"
            :conversation-id="harnessConversationId || undefined"
            :conversation-title="currentConversationTitle || undefined"
          />
        </template>
      </AppWorkspaceRightRail>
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
  width: 100%;
  min-height: 100vh;
  height: 100vh;
  display: flex;
  flex-direction: column;
  max-width: none;
  margin: 0;
  padding: 12px 16px 16px;
  box-sizing: border-box;
  overflow: hidden;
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

.app__schema-versions {
  flex-shrink: 0;
  margin-bottom: 12px;
}

.app__schema-versions-label {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__schema-versions-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 160px;
  overflow-y: auto;
}

.app__schema-version-btn {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-surface-hover);
  color: var(--color-text-secondary);
  cursor: pointer;
  text-align: left;
  font: inherit;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}

.app__schema-version-btn:hover {
  background: var(--color-surface-active);
  color: var(--color-text-primary);
}

.app__schema-version-btn--active {
  background: var(--color-primary-subtle);
  color: var(--color-text-primary);
}

.app__schema-version-btn--active .app__schema-version-btn__title {
  color: var(--color-primary);
  font-weight: 700;
}

.app__schema-version-btn__title {
  font-size: 13px;
  font-weight: 600;
}

.app__schema-version-btn__meta {
  font-size: 11px;
  line-height: 1.35;
  color: var(--color-text-muted);
  word-break: break-word;
}

.app__schema-version-btn--active .app__schema-version-btn__meta {
  color: var(--color-text-secondary);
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
  color: var(--color-text-primary);
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
}

.app__meta--debug pre {
  background: var(--color-debug-bg);
  color: var(--color-debug-text);
  border: 1px solid var(--color-border);
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 11px;
}

.app__patch-note--tight {
  margin-top: 6px;
}

.app__aux-triggers {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.app__btn--ghost {
  background: transparent;
  border-color: var(--color-border);
  color: var(--color-text-secondary);
}

.app__btn--ghost:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.app__actions--primary {
  margin-top: 10px;
}

.app__actions--wrap {
  gap: 8px;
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

.app__workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: 0;
  min-width: 0;
  margin-left: -16px;
  margin-right: -16px;
  width: calc(100% + 32px);
  background: var(--color-page);
  overflow: hidden;
}

.app__workspace :deep(.ws-left-rail),
.app__workspace :deep(.ws-right-rail) {
  max-height: none;
}

.app__center {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--color-surface);
  box-shadow: none;
  border-radius: 0;
}

.app__center.app__panel--preview {
  min-height: min(56vh, 560px);
}

.app__nl-textarea--tall {
  flex: 1;
  min-height: 140px;
}

.app__panel-head--in-rail {
  margin-bottom: 8px;
  justify-content: flex-end;
}

.app__textarea--rail {
  min-height: min(48vh, 520px);
  flex: 1;
}

@media (max-width: 1100px) {
  .app__workspace {
    flex-direction: column;
    min-height: 0;
    overflow: visible;
  }

}

/** 工作区内嵌块：用底色区分，不用描边/卡片阴影 */
.app__workspace :deep(.app__nl) {
  background: transparent;
  box-shadow: none;
  border-radius: 0;
  padding: 0;
  margin-bottom: 0;
}

.app__workspace :deep(.app__session) {
  border-bottom: none;
  margin-bottom: 12px;
  padding-bottom: 0;
}

.app__workspace :deep(.app__conv-btn) {
  border: none;
  background: var(--color-surface-muted);
}

.app__workspace :deep(.app__conv-btn--active) {
  background: var(--color-surface-active);
  color: var(--color-text-primary);
}

.app__panel {
  background: var(--color-surface);
  border-radius: var(--radius-xl);
  box-shadow: var(--shadow-md);
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
}

.app__panel--preview {
  flex: 1;
}

.app__workspace .app__center.app__panel {
  box-shadow: none;
  border-radius: 0;
  background: var(--color-surface);
  padding-top: 12px;
}

.app__panel--editor .app__textarea {
  min-height: min(52vh, 640px);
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
  margin-top: 0;
  padding-top: 0;
  border-top: none;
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

.app__btn--chip {
  font-size: 12px;
  padding: 7px 12px;
}

.app__btn--version {
  width: 100%;
  text-align: left;
}

.app__btn--active:not(.app__btn--primary) {
  border-color: var(--color-primary);
  background: var(--color-primary-subtle);
  color: var(--color-text-primary);
  font-weight: 600;
  box-shadow: 0 0 0 1px var(--color-primary);
}

.app__example-grid {
  margin-top: 8px;
}

.app__mock-unified {
  margin-bottom: 12px;
}

.app__mock-section {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--color-border);
}

.app__field--checkbox {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}

.app__data-provider {
  margin-bottom: 18px;
  padding-bottom: 16px;
  border-top: 1px solid var(--color-border);
  padding-top: 16px;
}

.app__provider-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 10px 0 8px;
}

.app__provider-option {
  min-width: 9.5rem;
  justify-content: center;
}

.app__provider-meta {
  margin-top: 4px;
}

.app__provider-override {
  color: var(--color-warning, #b45309);
  font-weight: 600;
}

.app__link-btn {
  margin-left: 8px;
  padding: 0;
  border: none;
  background: none;
  color: var(--color-primary);
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
}

.app__link-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.app__provider-effect {
  margin-top: 12px;
  padding: 12px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
}

.app__provider-effect-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.app__provider-badges {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.app__provider-badge {
  font-size: 11px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--color-border-strong);
  color: var(--color-text-muted);
  background: var(--color-surface);
}

.app__provider-badge--active {
  border-color: var(--color-primary);
  background: var(--color-primary-subtle);
  color: var(--color-text-primary);
  font-weight: 600;
}

.app__provider-metrics {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.55;
}

.app__provider-msg {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--color-primary);
  line-height: 1.45;
}

.app__provider-degraded {
  margin: 0 0 8px;
  font-size: 12px;
}

.app__provider-unsupported {
  margin: 8px 0 10px;
  font-size: 12px;
  line-height: 1.5;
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
  max-height: 100%;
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