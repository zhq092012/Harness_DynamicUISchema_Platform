<script setup lang="ts">
/**
 * App 根壳：三栏工作区（对话 | 预览 | Schema/工具）。
 * - 主路径：Harness 会话、Agent 生成、Schema/报告渲染（本文件保留）。
 * - 联调/示例：见 composables/app（Mock 面板、数据源切换、本地示例 Schema）。
 */
import { computed, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { businessJson, type BusinessSessionView } from "@/cloudmap/businessApi";
import {
  buildCloudMapHandoffSearch,
  CLOUDMAP_HANDOFF_KEYS,
  isCloudMapHandoffQuery,
  parseCloudMapHandoff,
  type CloudMapHandoffPayload,
} from "../shared/cloudmapHandoff.ts";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import { renderMarkdown } from "@/services/markdown";
/** Agent 客户端 */
import { createAgentClient } from "@/agent/createAgentClient";
/** 会话 ID 验证 */
import { isHarnessConversationId } from "@/agent/conversationId";
/** 会话状态管理 */
import {
  appendAgentTurnLog,
  appendSchemaVersion,
  ensureConversationState,
  loadSessionSchemaStore,
  rememberConversationGenerationMode,
  rememberConversationSchemaPanel,
  resetConversationPageState,
  type ConversationLocalState,
  saveSessionSchemaStore,
  setActiveConversation,
  type AgentTurnLogEntry,
  type SchemaVersionRecord,
  type SessionSchemaStore,
} from "@/agent/sessionSchemaStore";

/** 会话 Schema 面板恢复 */
import {
  candidateToSnapshot,
  resolveConversationSchemaPanel,
  type ConversationSchemaPanelSnapshot,
} from "@/agent/conversationSchemaPanel";
import { tryExtractSchemaCandidateFromContent } from "@/agent/tryExtractSchemaFromMessage";
import {
  resolveGenerationModeForConversation,
  resolveUserPromptForConversation,
} from "@/agent/userPromptFromConversation";
/** 生成模式 */
import {
  type GenerationMode,// 生成模式
  GENERATION_MODES,// 生成模式列表
  readStoredGenerationMode,
  writeStoredGenerationMode,
} from "@/agent/generationMode";
import { shouldUseBaselineForAgentSchemaCommit } from "@/agent/uiSchemaGoalMode";
import CloudMapWorkspace from "@/cloudmap/CloudMapWorkspace.vue";
import { cloudMapGuideHintAnchorKey } from "@/cloudmap/cloudMapGuideHintAnchor";
import CloudMapChatBoard from "@/cloudmap/CloudMapChatBoard.vue";
import {
  cloudMapActiveTurnId,
  cloudMapCitation,
  cloudMapDraft,
  cloudMapTurns,
  registerCloudMapTurnPersist,
  resetCloudMapAgentSession,
  restoreCloudMapTurn,
} from "@/cloudmap/cloudMapAgentSession";
import {
  conversationLooksLikeCloudMap,
  hydrateCloudMapTurnsFromStore,
  rebuildCloudMapSessionStoreFromTurns,
  shouldResyncCloudMapFromHarness,
  syncCloudMapQaFromHarnessMessages,
} from "@/cloudmap/cloudMapSessionSync";
import { cloudMapStepLabel } from "@/cloudmap/cloudMapHarnessMessages";
import {
  applyCloudMapUiState,
  flushCloudMapUiState,
  registerCloudMapSchemaVersionWriter,
  registerCloudMapUiPersistenceContext,
  shouldUseLocalCloudMapTurns,
} from "@/cloudmap/cloudMapUiPersistence";

/** Agent 类型 */
import type {
  AgentTurnMetadata,// Agent 回合元数据
  HarnessConversationDetail,// Harness 会话详情
  HarnessConversationMessage,// Harness 会话消息
  HarnessConversationSummary,// Harness 会话摘要
} from "@/agent/types";

import { satelliteMapData } from "@/data/mockData";
import { useAppDataProviderLab } from "@/composables/app/useAppDataProviderLab";
import { useAppLocalExampleSchemas } from "@/composables/app/useAppLocalExampleSchemas";
import { normalizeSchemaTextForCompare } from "@/composables/app/schemaTextCompare";
import { useAppMockLab } from "@/composables/app/useAppMockLab";

/** 会话管理面板 */
import HarnessSessionsPanel from "@/components/HarnessSessionsPanel.vue";
/** 左侧工作区：对话栏竖向 Tab + 可收缩内容 */
import AppWorkspaceLeftRail from "@/components/AppWorkspaceLeftRail.vue";
/** 右侧工作区：五宫格可收缩面板（Schema、会话、示例、Mock、日志） */
import AppWorkspaceRightRail, {
  type RightWorkspacePanelId,// 右侧工作区面板 ID
} from "@/components/AppWorkspaceRightRail.vue";
/** 全局主题偏好切换（浅色 / 深色 / 跟随系统） */
import ThemePreferenceControl from "@/components/ThemePreferenceControl.vue";
/** 右侧实时渲染区：宽度档位与全屏，内嵌 Schema / Report 渲染器 */
import PreviewShell from "@/components/preview/PreviewShell.vue";
/** 报告渲染器 */
import AssistantMessageRenderer from "@/components/AssistantMessageRenderer.vue";
import type {
  ArtifactFallbackInfo,
  AssistantMessageArtifact,
  HarnessArtifactType,
} from "@/agent/artifacts";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
/** Schema 渲染器 */
import SchemaRenderer from "@/runtime/SchemaRenderer.vue";
/** 报告解析器 */
import { classifyAssistantMessageFormat } from "@/agent/extractAssistantMessage";
import { looksLikeReportDocumentRoot } from "@/agent/artifactNormalize";
import { parseReportDocument } from "@/schema/reportValidator";
/** 增量提交 */
import {
  commitAgentSchemaIncrementally,// 增量提交 Agent Schema
  resolveBaselineSchema,// 解析基准 Schema
  type AgentSchemaCommitDiagnostics,// Agent Schema 提交诊断
} from "@/schema/schemaIncrementalCommit";
/** 修复引擎 */
import { repairFromBaselineIntentOnly } from "@/schema/schemaRepairEngine";
/** 图表修复引擎 */
import {
  buildGraphViewOnlyPageSchema,// 构建仅图表视图页面 Schema
  shouldPreferGraphViewIntent,// 偏好图表视图意图
} from "@/schema/schemaGraphViewRepair";
/** 布局语义验证 */
import { validateUILayoutSemantics } from "@/runtime/layoutValidation";
/** 语义错误收集 */
import { collectSemanticsErrorsByComponent } from "@/schema/schemaValidator";
import {
  DEFAULT_UI_SCHEMA_JSON,
  parseUiSchema,
  parseUiSchemaStructure,
  type ParseUiSchemaResult,
  type UISchema,
} from "@/schema/uiSchema";

/** 实时渲染区当前产物：UI 页面或业务报告 */
const renderArtifact = ref<HarnessArtifactType>("ui-schema");
/** 普通对话产物 */
const assistantMessageArtifact = ref<AssistantMessageArtifact | null>(null);
/** 结构化失败回退信息 */
const assistantArtifactFallback = ref<ArtifactFallbackInfo | undefined>(undefined);
/** 本轮结构化生成是否成功 */
const assistantGenerationSucceeded = ref(true);

/** Agent 生成的 ReportDocument JSON 原文 */
const agentReportDocumentJson = ref<string | null>(null);

/** 报告解析结果（供状态栏） */
const lastReportParseResult = ref<ReturnType<typeof parseReportDocument> | null>(null);

/**
 * 若文本是 ReportDocument，则切换到报告渲染。
 * 会话历史里的报告 JSON 不能再交给 UI Schema 校验。
 *
 * @param text - 编辑器或会话消息中的 JSON
 * @returns 已按报告处理时为 true
 */
function tryApplyReportDocumentText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return false;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }
  const record = parsed as Record<string, unknown>;
  if (record.type !== "business-report" && !looksLikeReportDocumentRoot(record)) {
    return false;
  }
  const report = parseReportDocument(trimmed);
  agentReportDocumentJson.value = trimmed;
  lastReportParseResult.value = report;
  renderArtifact.value = "business-report";
  schemaAdvancedEdit.value = false;
  generateStatus.value = report.success ? "success" : "error";
  return true;
}

/** 从 Report JSON 文本刷新解析与渲染 */
function applyReportFromText(): void {
  const text = agentReportDocumentJson.value?.trim() ?? "";
  if (!text) {
    lastReportParseResult.value = null;
    return;
  }
  lastReportParseResult.value = parseReportDocument(text);
}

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

/** 用户自然语言需求 */
const naturalLanguageInput = ref(
  "生成卫星态势页面：展示总数、正常数、异常数三个指标；用柱状图按类型筛选卫星；下方表格列出卫星并支持点击高亮与清除筛选。",
);

/** Agent 业务生成模式。刷新后恢复上次选择，不回到态势大屏默认值。 */
const generationMode = ref<GenerationMode>(
  readStoredGenerationMode(localStorage) ?? "situation-dashboard",
);

/** 云图步骤说明 Teleport 挂载点（常驻 DOM，避免 v-if 导致挂载时报错）。 */
const cloudMapGuideHintAnchorEl = ref<HTMLElement | null>(null);
provide(cloudMapGuideHintAnchorKey, cloudMapGuideHintAnchorEl);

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
    case "assistant-chat":
      return "普通对话";
    case "cloudmap":
      return "云图分析";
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
/** 当前会话问答记录（含失败轮次） */
const turnLog = ref<AgentTurnLogEntry[]>([]);
/** 右侧版本列表当前选中的 versionId（点击或新生成时更新，不依赖 JSON 文本比对） */
const selectedSchemaVersionId = ref<string | null>(null);

/**
 * 计算云图模式下版本按钮数据源。
 * 返回 generationMode 为 cloudmap 的 schema 记录列表。
 * 作用：v1/v2/v3 与下方问答记录共用同一条 SchemaVersionRecord。
 */
const cloudMapSchemaHistory = computed(() =>
  schemaHistory.value.filter((record) => record.generationMode === "cloudmap"),
);

/**
 * 计算当前高亮云图版本记录。
 * 返回 selectedSchemaVersionId 对应的 cloudmap 记录。
 * 作用：问答记录区只展示该轮的问与答。
 */
const activeCloudMapSchemaRecord = computed((): SchemaVersionRecord | null => {
  const cloudmapOnly = cloudMapSchemaHistory.value;
  if (cloudmapOnly.length === 0) {
    return null;
  }
  if (selectedSchemaVersionId.value) {
    const matched = cloudmapOnly.find((record) => record.versionId === selectedSchemaVersionId.value);
    if (matched) {
      return matched;
    }
  }
  return cloudmapOnly[cloudmapOnly.length - 1] ?? null;
});

/**
 * 计算当前云图版本序号（从 1 起）。
 * 返回与版本按钮 vN 一致的数字。
 * 作用：问答记录标题与上方 v 标签对齐。
 */
const activeCloudMapSchemaIndex = computed((): number => {
  const record = activeCloudMapSchemaRecord.value;
  if (!record) {
    return 0;
  }
  const index = cloudMapSchemaHistory.value.findIndex((item) => item.versionId === record.versionId);
  return index >= 0 ? index + 1 : 0;
});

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

  /** 如果结构相同且当前存在，则更新标题和组件 props、bindings、events */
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

  /** 否则创建新 Schema 实例 */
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

  /** 如果解析成功且需要应用，则提交 Schema */
  if (result.success && applyToView) {
    commitSchema(result.data);
    return result;
  }

  /** 如果解析失败且需要应用，则解析 Schema 结构 */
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
  /** 返回解析结果 */
  return result;
}

/**
 * 将恢复的 Schema 快照写入右栏编辑器，并按会话内「当前生效页」决定预览区。
 *
 * @param snapshot - 面板 JSON 与校验结果
 * @param bucket - 本地会话桶，用于读取 last good 预览
 */
function applySchemaPanelSnapshot(
  snapshot: ConversationSchemaPanelSnapshot,
  bucket?: ConversationLocalState | null,
): void {
  if (tryApplyReportDocumentText(snapshot.schemaText)) {
    return;
  }
  renderArtifact.value = "ui-schema";
  schemaText.value = snapshot.schemaText;
  schemaAdvancedEdit.value = false;
  lastParseResult.value = snapshot.parseResult;
  schemaLegacyWarnings.value = [];
  rejectedAgentSchemaText.value = snapshot.parseResult.success ? "" : snapshot.schemaText;

  const previewText = bucket?.currentSchemaText?.trim() ?? "";
  if (previewText) {
    lastGoodSchemaText.value = previewText;
    const previewParse = parseUiSchema(previewText);
    if (previewParse.success) {
      commitSchema(previewParse.data);
      generateStatus.value = snapshot.parseResult.success ? "success" : "error";
      return;
    }
  }

  if (snapshot.parseResult.success) {
    lastGoodSchemaText.value = snapshot.schemaText;
    commitSchema(snapshot.parseResult.data);
    generateStatus.value = "success";
    return;
  }

  activeSchema.value = null;
  generateStatus.value = "error";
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
  /** 解析 Agent Schema */
  const full = parseUiSchema(agentSchemaText);
  lastParseResult.value = full;
  /** 如果解析失败，则返回 false */
  if (!full.success) {
    return false;
  }
  /** 设置 Schema 文本 */
  schemaText.value = agentSchemaText;
  /** 设置 Schema 编辑模式为普通模式 */
  schemaAdvancedEdit.value = false;
  /** 设置最近一次好的 Schema 文本 */
  lastGoodSchemaText.value = agentSchemaText;
  schemaLegacyWarnings.value = commitErrors;
  commitSchema(full.data);
  /** 设置生成状态为成功 */
  generateStatus.value = "success";
  /** 设置 Agent 状态消息 */
  agentStatusMessage.value = [
    "增量提交未通过，但 Agent Schema 整页校验通过，已渲染。",
    commitErrors.length ? `原因：${commitErrors.join("；")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const harnessId = harnessConversationId.value;
  if (harnessId) {
    rememberConversationSchemaPanel(
      sessionStore.value,
      harnessId,
      agentSchemaText,
      commitErrors,
      currentConversationTitle.value,
    );
  }
  return true;
}

/** 用户点击「渲染」 */
function onRenderClick(): void {
  const editorText =
    renderArtifact.value === "business-report"
      ? agentReportDocumentJson.value ?? ""
      : schemaText.value;
  if (tryApplyReportDocumentText(editorText)) {
    return;
  }
  /** 如果渲染产物为业务报告，则应用报告 */
  if (renderArtifact.value === "business-report") {
    applyReportFromText();
    return;
  }
  /** 应用 Schema */
  applySchemaFromText(true);
}

/** 左侧聊天区是否展开 */
const leftRailExpanded = ref(true);
/** 右侧工具区是否展开内容 */
const rightRailExpanded = ref(true);
/** 进入云图前两侧是否展开，离开云图时恢复。 */
let railsExpandedBeforeCloudmap = { left: true, right: true };

/**
 * 监听生成模式。
 * 回调不返回清理函数。
 * 作用：把选择写入本地；云图模式下收起左右面板，其他模式恢复进入云图前的展开状态。
 */
watch(generationMode, (mode, previous) => {
  writeStoredGenerationMode(localStorage, mode);
  if (mode === "cloudmap") {
    if (previous !== "cloudmap") {
      railsExpandedBeforeCloudmap = {
        left: leftRailExpanded.value,
        right: rightRailExpanded.value,
      };
    }
    leftRailExpanded.value = true;
    return;
  }
  if (previous === "cloudmap") {
    leftRailExpanded.value = railsExpandedBeforeCloudmap.left;
    rightRailExpanded.value = railsExpandedBeforeCloudmap.right;
  }
}, { immediate: true });

/**
 * 计算左右面板是否禁止展开。
 * 返回 boolean。云图模式为 true。
 * 作用：云图下刷新后也保持收起，展开按钮不再生效。
 */
const railsExpandLocked = computed(() => false);
const showLegacyCloudMap = ref(false);
const isCloudMapDemo = computed(() => generationMode.value === "cloudmap" && !showLegacyCloudMap.value);
/** 右侧当前面板 */
const activeRightPanel = ref<RightWorkspacePanelId>("schema");
const markdownDraft = ref("");
const markdownPreview = computed(() => renderMarkdown(markdownDraft.value));

/** 右侧五个竖向 Tab 的配置（顺序固定） */
const RIGHT_WORKSPACE_PANELS = [
  { id: "schema" as const, label: "Agent 返回的 UI Schema", short: "Schema" },
  { id: "session" as const, label: "会话管理", short: "会话" },
  { id: "tools" as const, label: "本地示例 Schema", short: "示例" },
  { id: "mock" as const, label: "Mock / 数据源", short: "Mock" },
  { id: "debug" as const, label: "运行日志（调试）", short: "日志" },
  { id: "markdown" as const, label: "Markdown 渲染调试", short: "Markdown" },
];

/** Mock 联调（指标 / 地图 / 轨迹） */
const mockLab = useAppMockLab({
  activeSchema,
  schemaText,
  lastGoodSchemaText,
  agentStatusMessage,
  applySchemaFromText,
});

/** 数据源 Mock/MCP 切换与 Registry 刷新 */
const dataProviderLab = useAppDataProviderLab({
  syncMockFormFromDataSources: mockLab.syncMockFormFromDataSources,
});

/** 本地内置示例 Schema 加载与高亮 */
const localExamples = useAppLocalExampleSchemas({
  schemaText,
  lastGoodSchemaText,
  agentStatusMessage,
  renderArtifact,
  agentReportDocumentJson,
  schemaHistory,
  selectedSchemaVersionId,
  applySchemaFromText,
  applyReportFromText,
  syncMapFormFromSchema: mockLab.syncMapFormFromSchema,
  syncMapGeoFormFromMock: mockLab.syncMapGeoFormFromMock,
});
/**
 * Mock 面板：指标表单、地图点/轨迹、视角、新增卫星、watch 同步
 */
const {
  mockLabMessage,
  mockForm,
  mapViewForm,
  mapTrackMockForm,
  mapGeoMockForm,
  hasMap2dInActiveSchema,
  hasSatelliteMapBinding,
  hasSatelliteTrackBinding,
  mapGeoFeaturePickerOptions,
  onApplyMapGeoMockOnly,
  onAddMockSatellite,
  onApplyMetricsMockOnly,
  onApplyMapMockBundle,
  onRemoveMockMapFeature,
  onPresetMockUpdate,
} = mockLab;

/**
 * 数据源提供者实验室：Mock/MCP 切换、Registry 刷新、MCP tools/list、catalog
 */
const {
  dataServiceStatus,
  dataRefreshBusy,
  dataRefreshError,
  providerSwitchBusy,
  providerSwitchMessage,
  runtimeProviderSwitchSupported,
  mcpToolNames,
  mcpToolsBusy,
  mcpToolsError,
  catalogOrigin,
  catalogBusy,
  catalogError,
  configuredDataProvider,
  lastEffectiveDataProvider,
  businessDataEffectPreview,
  isDataProviderDegraded,
  loadDataServiceStatus,
  onSelectDataProvider,
  onResetDataProviderToEnv,
  isConfiguredProviderActive,
  isEffectiveProviderActive,
  onListMcpTools,
  onFetchDataCatalog,
  onRefreshBusinessData,
} = dataProviderLab;

/**
 * 右侧「示例」面板：一键加载 Schema、示例/版本高亮、clearSatelliteSelection
 */
const {
  onLoadDefaultSchema,
  onLoadPieChartTestSchema,
  onLoadPieDonutTestSchema,
  onLoadDefaultWithPieSchema,
  onLoadLineChartDualSchema,
  onLoadLineChartSingleSchema,
  onLoadMap2dDefaultSchema,
  onLoadMap2dChinaSchema,
  onLoadMap2dTmsSchema,
  onLoadMapWorldFullSchema,
  onLoadMapWorldBoundarySchema,
  onLoadMapWorldRasterOnlySchema,
  onLoadMapSatelliteSchema,
  onLoadMapLinkageSchema,
  onLoadGraphViewSchema,
  onLoadSatelliteOperationsReportSchema,
  onClearSatelliteSelection,
  isLocalExampleActive,
  isSchemaVersionActive,
} = localExamples;

/**
 * 监听右侧 Mock 面板激活。
 * 回调不返回清理函数。
 * 作用：切到 Mock 时刷新 Provider 状态供切换与高亮展示。
 */
watch(activeRightPanel, (panel) => {
  if (panel === "mock") {
    /** 如果激活的是 Mock 面板，则加载数据源状态 */
    void loadDataServiceStatus();
  }
});

/**
 * 清空页面 Schema 与渲染状态（新建 Harness 会话后调用）。
 */
function clearPageSchemaState(): void {
  schemaText.value = "";
  activeSchema.value = null;
  lastParseResult.value = null;
  lastMetadata.value = undefined;
  schemaHistory.value = [];
  turnLog.value = [];
  selectedSchemaVersionId.value = null;
  harnessMessages.value = [];
  generateStatus.value = "idle";
}

/**
 * 若编辑区 JSON 与某条历史版本一致，则同步选中态。
 */
function syncSelectedSchemaVersionFromEditor(): void {
  if (renderArtifact.value !== "ui-schema") {
    return;
  }
  const current = normalizeSchemaTextForCompare(schemaText.value);
  if (!current) {
    return;
  }
  for (const round of schemaHistory.value) {
    if (normalizeSchemaTextForCompare(round.uiSchemaText) === current) {
      selectedSchemaVersionId.value = round.versionId;
      return;
    }
  }
}

/**
 * 会话历史默认选中最后一条成功版本。
 *
 * @param history - 本会话 schema 版本列表
 */
function applyDefaultSchemaVersionSelection(history: SchemaVersionRecord[]): void {
  if (history.length === 0) {
    selectedSchemaVersionId.value = null;
    return;
  }
  if (generationMode.value === "cloudmap") {
    const cloudmapRecords = history.filter((record) => record.generationMode === "cloudmap");
    selectedSchemaVersionId.value = cloudmapRecords[cloudmapRecords.length - 1]?.versionId
      ?? history[history.length - 1]?.versionId
      ?? null;
  } else {
    selectedSchemaVersionId.value = history[history.length - 1]?.versionId ?? null;
  }
  syncSelectedSchemaVersionFromEditor();
}

/**
 * 将本地仓库中的会话状态应用到页面。
 *
 * @param conversationId - Harness id
 * @param title - 会话标题
 */
/**
 * 刷新右侧 Schema 版本与问答记录。
 *
 * @param conversationId - 当前 Harness 会话
 */
function refreshSchemaSidebarFromStore(conversationId: string): void {
  const bucket = sessionStore.value.conversations[conversationId];
  schemaHistory.value = [...(bucket?.schemaHistory ?? [])];
  turnLog.value = [...(bucket?.turnLog ?? [])];
  applyDefaultSchemaVersionSelection(schemaHistory.value);
}

function applyLocalConversationState(conversationId: string, title: string): void {
  const bucket = ensureConversationState(sessionStore.value, conversationId, title);
  refreshSchemaSidebarFromStore(conversationId);
  if (generationMode.value === "cloudmap") {
    hydrateCloudMapTurnsFromStore(sessionStore.value, conversationId);
    applyCloudMapUiState(bucket);
  }
  const snapshot = resolveConversationSchemaPanel({ bucket, messages: [] });
  if (snapshot) {
    applySchemaPanelSnapshot(snapshot, bucket);
    syncSelectedSchemaVersionFromEditor();
    return;
  }
  /** 否则清空页面 Schema 状态 */
  clearPageSchemaState();
}

/**
 * 拉取 Harness 历史会话列表。
 */
async function refreshConversationList(): Promise<void> {
  /** 拉取 Harness 历史会话列表 */
  const result = await agentClient.listConversations();
  /** 如果拉取失败，则设置 Agent 状态消息为错误信息 */
  if (!result.success) {
    agentStatusMessage.value = result.error ?? "无法加载会话列表";
    generateStatus.value = "error";
    return;
  }
  /** 设置会话列表 */
  conversationList.value = result.conversations.sort((a, b) =>
    (b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
  );
}

/**
 * 新建真实 Harness 会话并清空页面。
 */
async function onCreateHarnessConversation(): Promise<void> {
  /** 设置会话忙碌状态 */
  sessionBusy.value = true;
  /** 设置生成状态为加载中 */
  generateStatus.value = "loading";
  agentStatusMessage.value = "正在创建 Harness 会话…";
  const created = await agentClient.createConversation(
    generationMode.value === "cloudmap" ? "云图分析" : "新会话",
    generationMode.value === "cloudmap" ? "cloudmap" : "default",
  );
  sessionBusy.value = false;
  if (!created.success || !created.conversationId) {
    generateStatus.value = "error";
    agentStatusMessage.value = created.error ?? "创建会话失败";
    return;
  }
  /** 重置会话页面状态 */
  resetConversationPageState(sessionStore.value, created.conversationId, created.title ?? "新会话");
  resetCloudMapAgentSession();
  /** 设置 Harness 会话 id */
  harnessConversationId.value = created.conversationId;
  /** 设置当前会话标题 */
  currentConversationTitle.value = created.title ?? "新会话";
  /** 清空自然语言输入 */
  naturalLanguageInput.value = "";
  /** 清空页面 Schema 状态 */
  clearPageSchemaState();
  /** 刷新会话列表 */
  await refreshConversationList();
  /** 设置生成状态为空闲 */
  generateStatus.value = "idle";
  /** 设置 Agent 状态消息 */
  agentStatusMessage.value = `已创建会话 ${created.conversationId}`;
}

/**
 * 加载会话详情：Harness messages + 本地 Schema 历史。
 *
 * @param conversationId - 目标 id
 */
async function loadConversationDetail(conversationId: string): Promise<HarnessConversationDetail | null> {
  /** 拉取会话详情 */
  const detail = await agentClient.getConversation(conversationId);
  /** 如果拉取失败，则设置 Agent 状态消息为错误信息 */
  if (!detail.success || !detail.conversation) {
    agentStatusMessage.value = detail.error ?? "无法加载会话详情";
    generateStatus.value = "error";
    return null;
  }
  /** 设置会话消息 */
  harnessMessages.value = detail.conversation.messages ?? [];
  currentConversationTitle.value = detail.conversation.title ?? currentConversationTitle.value;
  /** 确保会话状态 */
  ensureConversationState(
    sessionStore.value,
    conversationId,
    /** 设置当前会话标题 */
    detail.conversation.title ?? "新会话",
  );
  /** 返回会话详情 */
  return detail.conversation;
}

/**
 * 切换到历史 Harness 会话。
 *
 * @param conversationId - 目标 id
 */
async function onSelectConversation(conversationId: string): Promise<void> {
  /** 如果生成状态为加载中或会话忙碌，则返回 */
  if (generateStatus.value === "loading" || sessionBusy.value) {
    return;
  }
  /** 设置会话忙碌状态 */
  sessionBusy.value = true;
  agentStatusMessage.value = `正在从 Harness 拉取会话 ${conversationId}…`;
  /** 设置 Harness 会话 id */
  harnessConversationId.value = conversationId;
  setActiveConversation(sessionStore.value, conversationId);
  resetCloudMapAgentSession();
  /** 设置当前会话标题 */
  const summary = conversationList.value.find((item) => item.id === conversationId);
  currentConversationTitle.value = summary?.title ?? conversationId;
  /** 先从 Harness 拉 messages，再同步本地版本与问答记录 */
  const detail = await loadConversationDetail(conversationId);
  /** 设置会话忙碌状态为 false */
  sessionBusy.value = false;
  /** 如果会话详情为空，则返回 */
  if (!detail) {
    return;
  }
  /** 确保会话状态 */
  const bucket = ensureConversationState(sessionStore.value, conversationId, detail.title ?? "新会话");
  const detailTitle = detail.title ?? summary?.title ?? conversationId;
  if (conversationLooksLikeCloudMap(
    detail.messages ?? [],
    detailTitle,
    bucket.lastGenerationMode,
    bucket.schemaHistory.some((record) => record.generationMode === "cloudmap"),
  )) {
    generationMode.value = "cloudmap";
    const refreshedBucket = sessionStore.value.conversations[conversationId];
    const harnessMessages = detail.messages ?? [];
    const useLocalOnly = shouldUseLocalCloudMapTurns(refreshedBucket)
      && !shouldResyncCloudMapFromHarness(refreshedBucket, harnessMessages);
    if (useLocalOnly) {
      hydrateCloudMapTurnsFromStore(sessionStore.value, conversationId);
      refreshSchemaSidebarFromStore(conversationId);
      applyCloudMapUiState(refreshedBucket);
      const ui = refreshedBucket?.cloudMapUiState;
      if (ui?.selectedSchemaVersionId) {
        const record = schemaHistory.value.find((item) => item.versionId === ui.selectedSchemaVersionId);
        if (record) {
          onActivateSchemaVersion(record);
        }
      } else {
        const lastTurn = cloudMapTurns.value[cloudMapTurns.value.length - 1];
        if (lastTurn) {
          restoreCloudMapTurn(lastTurn.turnId);
        }
      }
      agentStatusMessage.value = "已恢复本地云图进度、步骤状态与选择";
    } else {
      const synced = syncCloudMapQaFromHarnessMessages(
        sessionStore.value,
        conversationId,
        detailTitle,
        harnessMessages,
      );
      refreshSchemaSidebarFromStore(conversationId);
      applyCloudMapUiState(sessionStore.value.conversations[conversationId]);
      if (synced > 0) {
        const lastCloudRecord = cloudMapSchemaHistory.value[cloudMapSchemaHistory.value.length - 1];
        if (lastCloudRecord) {
          onActivateSchemaVersion(lastCloudRecord);
        } else {
          const lastTurn = cloudMapTurns.value[cloudMapTurns.value.length - 1];
          if (lastTurn) {
            restoreCloudMapTurn(lastTurn.turnId);
          }
        }
        agentStatusMessage.value = `已从 Harness 同步 ${synced} 轮云图问答（Schema v1…v${synced}、问答记录）`;
      } else {
        hydrateCloudMapTurnsFromStore(sessionStore.value, conversationId);
        refreshSchemaSidebarFromStore(conversationId);
        const fallbackRecord = cloudMapSchemaHistory.value[cloudMapSchemaHistory.value.length - 1];
        if (fallbackRecord) {
          onActivateSchemaVersion(fallbackRecord);
          agentStatusMessage.value = "Harness 消息未识别为新问答，已恢复本地云图 v 版本";
        } else {
          agentStatusMessage.value =
            "已拉取 Harness 会话，但消息里还没有可识别的云图问答（需「用户问题：」、有哪些全部… 或六步默认问法，且助手正文或 trace 有内容）";
        }
      }
    }
    flushCloudMapUiState();
  } else {
    applyLocalConversationState(conversationId, detailTitle);
  }
  const restoredPrompt = resolveUserPromptForConversation({
    bucket,
    messages: detail.messages ?? [],
    conversationTitle: detail.title ?? summary?.title,
  });
  if (restoredPrompt) {
    naturalLanguageInput.value = restoredPrompt;
  }
  const restoredMode = resolveGenerationModeForConversation({
    bucket,
    messages: detail.messages ?? [],
    restoredPrompt,
  });
  if (restoredMode) {
    if (generationMode.value === "cloudmap" && restoredMode !== "cloudmap") {
      /* 云图会话里「轨迹」等词会误推断为态势大屏，保持 cloudmap */
    } else {
      generationMode.value = restoredMode;
    }
  }
  const cloudMapContentReady =
    generationMode.value === "cloudmap" && cloudMapSchemaHistory.value.length > 0;
  const schemaSnapshot = cloudMapContentReady
    ? null
    : resolveConversationSchemaPanel({
      bucket,
      messages: detail.messages ?? [],
    });
  if (schemaSnapshot) {
    applySchemaPanelSnapshot(schemaSnapshot, bucket);
    activeRightPanel.value = "schema";
    rightRailExpanded.value = true;
    if (renderArtifact.value === "business-report") {
      const reportResult = lastReportParseResult.value;
      agentStatusMessage.value = reportResult?.success
        ? `已恢复会话 ${conversationId} 的报告`
        : `已恢复报告 JSON，校验未通过：${reportResult && !reportResult.success ? reportResult.errors.join("；") : ""}`;
    } else if (schemaSnapshot.parseResult.success) {
      agentStatusMessage.value = bucket.currentSchemaText
        ? `已恢复会话 ${conversationId} 的 Schema`
        : "已从 Harness 历史消息恢复最近一份 Schema";
    } else {
      const reason =
        schemaSnapshot.persistedRenderErrors.join("；") ||
        schemaSnapshot.parseResult.errors.join("；");
      agentStatusMessage.value = `已恢复最近一份 Agent Schema（校验未通过）：${reason}`;
    }
  } else if (!cloudMapContentReady) {
    agentStatusMessage.value = "该会话暂无 Schema，且消息中未找到可识别的 UI Schema JSON";
    generateStatus.value = "idle";
  }
  if (restoredPrompt || restoredMode) {
    const parts: string[] = [];
    if (restoredPrompt) {
      parts.push("提问内容");
    }
    if (restoredMode) {
      parts.push(`生成模式「${generationModeLabel(restoredMode)}」`);
    }
    agentStatusMessage.value = `${agentStatusMessage.value}；已复原左侧${parts.join("与")}`;
  }
  if (renderArtifact.value === "business-report") {
    generateStatus.value = lastReportParseResult.value?.success ? "success" : "error";
  } else if (schemaSnapshot && !schemaSnapshot.parseResult.success) {
    generateStatus.value = "error";
  } else {
    generateStatus.value = activeSchema.value ? "success" : "idle";
  }
  if (bucket.lastAssistantMessageArtifact && renderArtifact.value !== "business-report") {
    assistantMessageArtifact.value = bucket.lastAssistantMessageArtifact;
    assistantArtifactFallback.value = bucket.lastAssistantArtifactFallback;
    assistantGenerationSucceeded.value = !bucket.lastAssistantArtifactFallback;
    renderArtifact.value = "assistant-message";
    const restoredFallback = bucket.lastAssistantArtifactFallback?.from === "business-report";
    agentStatusMessage.value = restoredFallback
      ? `已恢复会话 ${conversationId} 的报告回退回答。未生成有效 ReportDocument，当前展示 Agent 原始回答。`
      : `已恢复会话 ${conversationId} 的 Agent 原始回答`;
    generateStatus.value = bucket.lastAssistantArtifactFallback ? "error" : "success";
  }
}

/**
 * 恢复上一版本 Schema。
 */
function onRestorePreviousSchemaVersion(): void {
  if (!harnessConversationId.value) {
    return;
  }
  /** 确保会话状态 */
  const bucket = sessionStore.value.conversations[harnessConversationId.value];
  if (!bucket) {
    return;
  }
  /** 获取上一版本 Schema 文本 */
  const previous = bucket.schemaHistory[bucket.schemaHistory.length - 2];
  if (!previous) {
    agentStatusMessage.value = "没有可恢复的上一版本";
    generateStatus.value = "error";
    return;
  }
  onActivateSchemaVersion(previous);
  agentStatusMessage.value = "已恢复上一版本";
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
/**
 * 版本按钮上的摘要。报告和问答不显示组件 type 列表。
 *
 * @param record - 版本记录
 */
function versionSummary(record: SchemaVersionRecord): string {
  if (record.generationMode === "cloudmap") {
    return record.componentTypes[0] ?? cloudMapStepLabel(record.userMessage);
  }
  if (record.artifactKind === "business-report") {
    return "报告";
  }
  if (record.artifactKind === "assistant-message") {
    return "问答";
  }
  return record.componentTypes.join(", ") || "无组件";
}

/**
 * 把报告或普通回答写入与页面 Schema 相同的版本列表。
 *
 * @param conversationId - Harness 会话 id
 * @param userMessage - 本轮提问
 * @param artifactKind - 报告或问答
 * @param text - 报告 JSON 或回答正文
 * @param metadata - Harness 诊断
 */
function pushArtifactVersion(
  conversationId: string,
  userMessage: string,
  artifactKind: "business-report" | "assistant-message",
  text: string,
  metadata?: AgentTurnMetadata,
): void {
  const version = appendSchemaVersion(sessionStore.value, {
    conversationId,
    title: currentConversationTitle.value,
    userMessage,
    generationMode: generationMode.value,
    uiSchemaText: text,
    componentTypes: generationMode.value === "cloudmap" ? ["云图"] : artifactKind === "business-report" ? ["报告"] : ["问答"],
    artifactKind,
    metadata,
  });
  const bucket = sessionStore.value.conversations[conversationId];
  schemaHistory.value = [...(bucket?.schemaHistory ?? [])];
  selectedSchemaVersionId.value = version.versionId;
}

function onActivateSchemaVersion(record: SchemaVersionRecord): void {
  selectedSchemaVersionId.value = record.versionId;
  if (record.generationMode === "cloudmap") {
    flushCloudMapUiState({ selectedSchemaVersionId: record.versionId });
  }
  if (record.generationMode) {
    generationMode.value = record.generationMode;
  }
  if (record.generationMode === "cloudmap") {
    const matched = cloudMapTurns.value.find(
      (turn) => turn.turnId === record.metadata?.cloudMapTurnId
        || (turn.userMessage === record.userMessage
          && (turn.assistantMessage === record.uiSchemaText || turn.error === record.uiSchemaText)),
    );
    if (matched) {
      restoreCloudMapTurn(matched.turnId);
      return;
    }
    const turnId = record.metadata?.cloudMapTurnId ?? record.versionId;
    cloudMapTurns.value = [...cloudMapTurns.value, {
      turnId,
      userMessage: record.userMessage,
      selectedContext: record.metadata?.cloudMapSelectedContext
        ? { ...record.metadata.cloudMapSelectedContext }
        : null,
      assistantMessage: record.uiSchemaText,
      rawResponse: null,
      status: "success",
      error: null,
      createdAt: record.createdAt,
    }];
    restoreCloudMapTurn(turnId);
    return;
  }
  if (record.artifactKind === "business-report") {
    tryApplyReportDocumentText(record.uiSchemaText);
    return;
  }
  if (record.artifactKind === "assistant-message") {
    assistantMessageArtifact.value = {
      format: classifyAssistantMessageFormat(record.uiSchemaText),
      content: record.uiSchemaText,
    };
    assistantArtifactFallback.value = undefined;
    assistantGenerationSucceeded.value = record.generationMode === "assistant-chat";
    renderArtifact.value = "assistant-message";
    generateStatus.value = "success";
    return;
  }
  renderArtifact.value = "ui-schema";
  agentReportDocumentJson.value = null;
  /** 设置 Schema 文本 */
  schemaText.value = record.uiSchemaText;
  /** 设置高级编辑模式为 false */
  schemaAdvancedEdit.value = false;
  /** 设置最近一次好的 Schema 文本 */
  lastGoodSchemaText.value = record.uiSchemaText;
  /** 如果当前有 Harness 会话，则设置当前 Schema 文本 */
  if (harnessConversationId.value) {
    /** 确保会话状态 */
    const bucket = sessionStore.value.conversations[harnessConversationId.value];
    /** 如果会话状态存在，则设置当前 Schema 文本 */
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
/**
 * 把本轮提问和回答写入当前会话，并刷新右侧记录。
 *
 * @param conversationId - Harness 会话 id
 * @param question - 用户输入
 * @param answer - 本轮回答或失败说明
 */
function rememberAgentTurn(conversationId: string, question: string, answer: string): void {
  const trimmedAnswer = answer.trim();
  if (!question.trim() || !trimmedAnswer) {
    return;
  }
  appendAgentTurnLog(
    sessionStore.value,
    conversationId,
    question.trim(),
    trimmedAnswer,
    currentConversationTitle.value,
  );
  const bucket = sessionStore.value.conversations[conversationId];
  turnLog.value = [...(bucket?.turnLog ?? [])];
}

async function onGenerateFromNaturalLanguage(): Promise<void> {
  if (generationMode.value === "cloudmap") {
    agentStatusMessage.value = "云图分析使用中间工作区查询异常，不生成页面 Schema";
    generateStatus.value = "error";
    return;
  }
  // 获取自然语言输入
  const message = naturalLanguageInput.value.trim();
  if (!message) {
    agentStatusMessage.value = "请输入自然语言需求";
    generateStatus.value = "error";
    return;
  }
  /** 获取 Harness 会话 id */
  const harnessId = harnessConversationId.value.trim();
  /** 如果 Harness 会话 id 不合法，则设置 Agent 状态消息为错误信息 */
  if (!isHarnessConversationId(harnessId)) {
    agentStatusMessage.value = "请先新建或选择 Harness 会话";
    generateStatus.value = "error";
    return;
  }

  /** 设置生成状态为加载中 */
  generateStatus.value = "loading";
  agentStatusMessage.value = "正在通过本地代理请求 Harness…";
  rememberConversationGenerationMode(
    sessionStore.value,
    harnessId,
    generationMode.value,
    currentConversationTitle.value,
  );
  const baselineSchema = resolveBaselineSchema(lastGoodSchemaText.value, activeSchema.value);
  const useBaselineForCommit = shouldUseBaselineForAgentSchemaCommit(
    message,
    baselineSchema != null,
    generationMode.value,
  );
  const schemaForAgentGoal =
    generationMode.value === "assistant-chat"
      ? null
      : useBaselineForCommit
        ? baselineSchema
        : null;
  const result = await agentClient.generatePage({
    message,
    conversationId: harnessId,
    currentSchema: schemaForAgentGoal,
    generationMode: generationMode.value,
  });

  lastMetadata.value = result.metadata;

  if (result.artifactType === "assistant-message" && result.assistantMessageArtifact) {
    assistantMessageArtifact.value = result.assistantMessageArtifact;
    assistantArtifactFallback.value = result.fallback;
    assistantGenerationSucceeded.value = result.generationSucceeded === true;
    renderArtifact.value = "assistant-message";
    generateStatus.value = result.generationSucceeded ? "success" : "error";
    agentStatusMessage.value =
      result.fallback?.from === "business-report"
        ? "未生成有效 ReportDocument，当前展示 Agent 原始回答。"
        : result.message ??
        (result.fallback
          ? "结构化产物未生成，已展示 Agent 原始回答"
          : "对话完成");
    const chatBucket = sessionStore.value.conversations[harnessId];
    if (chatBucket) {
      chatBucket.lastAssistantMessageArtifact = result.assistantMessageArtifact;
      chatBucket.lastAssistantArtifactFallback = result.fallback;
      chatBucket.updatedAt = new Date().toISOString();
      saveSessionSchemaStore(sessionStore.value);
    }
    rememberAgentTurn(
      harnessId,
      message,
      result.assistantMessageArtifact.content,
    );
    pushArtifactVersion(
      harnessId,
      message,
      "assistant-message",
      result.assistantMessageArtifact.content,
      result.metadata,
    );
    return;
  }

  if (result.artifactType === "business-report") {
    /** 如果生成成功且有报告文档文本，则设置报告文档文本 */
    if (result.success && result.reportDocumentText) {
      agentReportDocumentJson.value = result.reportDocumentText;
      renderArtifact.value = "business-report";
      applyReportFromText();
      generateStatus.value = "success";
      agentStatusMessage.value =
        result.message ?? result.assistantMessage ?? "业务报告生成完成";
      const reportBucket = sessionStore.value.conversations[harnessId];
      if (reportBucket) {
        reportBucket.lastAssistantMessageArtifact = null;
        reportBucket.lastAssistantArtifactFallback = undefined;
        reportBucket.updatedAt = new Date().toISOString();
        saveSessionSchemaStore(sessionStore.value);
      }
      assistantMessageArtifact.value = null;
      assistantArtifactFallback.value = undefined;
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      pushArtifactVersion(
        harnessId,
        message,
        "business-report",
        result.reportDocumentText,
        result.metadata,
      );
      return;
    }
    /** 设置报告文档文本为空 */
    agentReportDocumentJson.value = null;
    renderArtifact.value = "ui-schema";
    lastReportParseResult.value = null;
    generateStatus.value = "error";
    agentStatusMessage.value =
      result.error ??
      result.message ??
      "业务报告生成失败：ReportDocument 未通过提取或校验";
  }
  /** 如果生成失败或没有 Schema 文本，则处理错误 */
  if (!result.success || !result.uiSchemaText) {
    if (result.artifactType === "business-report") {
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    if (generationMode.value === "assistant-chat") {
      generateStatus.value = "error";
      agentStatusMessage.value = result.error ?? "普通对话未返回有效正文";
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    if (generationMode.value === "report") {
      generateStatus.value = "error";
      agentStatusMessage.value =
        result.error ??
        result.message ??
        "业务报告生成失败：未提取到 ReportDocument，且无法展示 Agent 正文";
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    const extractError =
      result.error ??
      result.message ??
      result.assistantMessage ??
      `Agent 未返回有效 Schema（模式: ${result.adapterMode}）`;
    /** 如果基准 Schema 存在，则修复 */
    if (useBaselineForCommit && baselineSchema) {
      const fallback = repairFromBaselineIntentOnly(baselineSchema, message, {
        toolCalls: result.metadata?.toolCalls,
        currentSchemaEmbeddedInGoal: result.currentSchemaEmbeddedInGoal,
      });
      /** 如果修复成功且有 Schema，则设置 Schema 文本 */
      if (fallback.success && fallback.schema) {
        const committedSchemaText = JSON.stringify(fallback.schema, null, 2);
        schemaText.value = committedSchemaText;
        lastGoodSchemaText.value = committedSchemaText;
        commitSchema(fallback.schema);
        renderArtifact.value = "ui-schema";
        generateStatus.value = "success";
        agentStatusMessage.value = [extractError, ...fallback.warnings].join("；");
        rememberAgentTurn(harnessId, message, agentStatusMessage.value);
        return;
      }
      /** 如果修复失败，则设置拒绝的 Schema 文本为空 */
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
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    const assistantCandidate = tryExtractSchemaCandidateFromContent(
      result.assistantMessage ?? result.message ?? "",
    );
    if (assistantCandidate) {
      const errors = assistantCandidate.parseResult.success
        ? [extractError]
        : [...assistantCandidate.parseResult.errors, extractError];
      rememberConversationSchemaPanel(
        sessionStore.value,
        harnessId,
        assistantCandidate.schemaText,
        errors,
        currentConversationTitle.value,
      );
      applySchemaPanelSnapshot(
        candidateToSnapshot(assistantCandidate, errors),
        sessionStore.value.conversations[harnessId],
      );
      activeRightPanel.value = "schema";
      rightRailExpanded.value = true;
      rejectedAgentSchemaText.value = assistantCandidate.schemaText;
      generateStatus.value = "error";
      agentStatusMessage.value = extractError;
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    rejectedAgentSchemaText.value = "";
    generateStatus.value = "error";
    agentStatusMessage.value = extractError;
    rememberAgentTurn(harnessId, message, agentStatusMessage.value);
    return;
  }
  /** 提交 Agent Schema 增量 */
  const commitResult = commitAgentSchemaIncrementally(
    result.uiSchemaText,
    useBaselineForCommit ? baselineSchema : null,
    message,
    {
      toolCalls: result.metadata?.toolCalls,
      currentSchemaEmbeddedInGoal: result.currentSchemaEmbeddedInGoal,
    },
  );
  /** 设置 Agent 提交诊断 */
  lastAgentCommitDiagnostics.value = commitResult.diagnostics;
  /** 如果提交失败或没有数据，则处理错误 */
  if (!commitResult.ok || !commitResult.data) {
    /** 设置拒绝的 Schema 文本为结果 Schema 文本 */
    rejectedAgentSchemaText.value = result.uiSchemaText;
    /** 如果尝试渲染完整 Agent Schema 成功，则设置拒绝的 Schema 文本为空 */
    if (tryRenderFullAgentSchema(result.uiSchemaText, commitResult.errors)) {
      rejectedAgentSchemaText.value = "";
      rememberAgentTurn(harnessId, message, agentStatusMessage.value);
      return;
    }
    /** 获取诊断 */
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
    rememberConversationSchemaPanel(
      sessionStore.value,
      harnessId,
      result.uiSchemaText,
      detailParts,
      currentConversationTitle.value,
    );
    applySchemaPanelSnapshot(
      {
        schemaText: result.uiSchemaText,
        parseResult: parseUiSchema(result.uiSchemaText),
        persistedRenderErrors: detailParts,
      },
      sessionStore.value.conversations[harnessId],
    );
    activeRightPanel.value = "schema";
    rightRailExpanded.value = true;
    generateStatus.value = "error";
    agentStatusMessage.value = lastGoodSchemaText.value.trim()
      ? `Schema 校验未通过，Schema 面板已展示 Agent 原文；预览区仍显示上一版通过校验的页面：${detailParts.join("；")}`
      : `Schema 校验未通过：${detailParts.join("；")}`;
    rememberAgentTurn(harnessId, message, agentStatusMessage.value);
    return;
  }
  /** 设置拒绝的 Schema 文本为使用本地修复 */
  const usedLocalRepair = Boolean(commitResult.diagnostics.localSchemaRepairKind);
  rejectedAgentSchemaText.value = usedLocalRepair ? result.uiSchemaText : "";
  /** 设置提交的 Schema 文本 */
  const committedSchemaText = usedLocalRepair
    ? JSON.stringify(commitResult.data, null, 2)
    : result.uiSchemaText;
  /** 设置 Schema 文本 */
  schemaText.value = committedSchemaText;
  /** 设置高级编辑模式为 false */
  schemaAdvancedEdit.value = false;
  lastGoodSchemaText.value = committedSchemaText;
  /** 设置 Schema 遗留警告 */
  schemaLegacyWarnings.value = commitResult.diagnostics.preExistingErrors;
  commitSchema(commitResult.data);
  /** 设置解析结果 */
  lastParseResult.value = parseUiSchema(committedSchemaText);
  /** 总结 Schema */

  const summary = summarizeSchema(committedSchemaText);
  /** 添加 Schema 版本 */
  const version = appendSchemaVersion(sessionStore.value, {
    conversationId: harnessId,
    title: currentConversationTitle.value,
    userMessage: message,
    generationMode: generationMode.value,
    uiSchemaText: committedSchemaText,
    componentTypes: summary.types,
    metadata: result.metadata,
  });
  /** 设置 Schema 历史 */
  const schemaBucket = sessionStore.value.conversations[harnessId];
  if (schemaBucket) {
    schemaBucket.lastAssistantMessageArtifact = null;
    schemaBucket.lastAssistantArtifactFallback = undefined;
    saveSessionSchemaStore(sessionStore.value);
  }
  assistantMessageArtifact.value = null;
  assistantArtifactFallback.value = undefined;
  schemaHistory.value = [...sessionStore.value.conversations[harnessId].schemaHistory];
  selectedSchemaVersionId.value = version.versionId;
  activeRightPanel.value = "schema";
  rightRailExpanded.value = true;
  /** 拉取会话详情 */
  const detail = await loadConversationDetail(harnessId);
  /** 如果会话详情存在，则添加 Schema 版本 */
  if (detail) {
    void version;
  }

  /** 设置渲染产物为 UI Schema */
  renderArtifact.value = "ui-schema";
  /** 设置生成状态为成功 */
  generateStatus.value = "success";
  /** 获取状态行 */
  const statusLines = [result.message ?? result.assistantMessage ?? "页面生成完成"];
  /** 如果提交警告存在，则添加状态行 */
  if (commitResult.warnings.length > 0) {
    statusLines.push(commitResult.warnings[0]);
  }
  /** 如果工具调用警告存在，则添加状态行 */
  if (commitResult.diagnostics.toolCallWarning) {
    statusLines.push(commitResult.diagnostics.toolCallWarning);
  }
  /** 设置 Agent 状态消息 */
  agentStatusMessage.value = statusLines.join("；");
  rememberAgentTurn(harnessId, message, agentStatusMessage.value);
}

registerCloudMapTurnPersist((turns, conversationId) => {
  rebuildCloudMapSessionStoreFromTurns(
    sessionStore.value,
    conversationId,
    currentConversationTitle.value,
    [...turns],
  );
  refreshSchemaSidebarFromStore(conversationId);
  flushCloudMapUiState();
});

registerCloudMapUiPersistenceContext({
  conversationId: () => harnessConversationId.value || null,
  title: () => currentConversationTitle.value,
  store: () => sessionStore.value,
});
registerCloudMapSchemaVersionWriter((versionId) => {
  selectedSchemaVersionId.value = versionId;
});

let cloudMapUiFlushTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * 云图模式下防抖写入引用、草稿与选中轮次。
 */
function scheduleCloudMapUiFlush(): void {
  if (generationMode.value !== "cloudmap") {
    return;
  }
  if (cloudMapUiFlushTimer) {
    clearTimeout(cloudMapUiFlushTimer);
  }
  cloudMapUiFlushTimer = setTimeout(() => {
    flushCloudMapUiState();
  }, 280);
}

/**
 * 监听云图引用与输入草稿。
 * 回调不返回清理函数。
 * 作用：刷新页面后恢复用户选择与执行上下文。
 */
watch(
  [cloudMapCitation, cloudMapDraft, cloudMapActiveTurnId],
  () => scheduleCloudMapUiFlush(),
  { deep: true },
);

let workspaceInitialized = false;
const businessSession = ref<BusinessSessionView | null>(null);
const sessionError = ref("");
const sessionBusyOnLogin = ref(false);
const passwordSystemId = ref("");
const loginUsername = ref("");
const loginPassword = ref("");
const showLoginPassword = ref(false);
const handoffQuery = ref("");
const handoffPayload = ref<CloudMapHandoffPayload | null>(null);
const handoffError = ref("");
const handoffConfigError = ref(false);
const handoffLoading = ref(false);
const handoffStorageKey = "harness-cloudmap-handoff";
const handoffQueryStorageKey = "harness-cloudmap-handoff-query";

const demoWorkspace = computed(() => businessSession.value?.mode === "demo" || businessSession.value?.debug === true);
const cloudmapSystemId = computed(() => businessSession.value?.cloudmapSystemId ?? "");
const handoffActive = computed(() => isCloudMapHandoffQuery(handoffQuery.value) || handoffPayload.value !== null);
const wrongSystemForHandoff = computed(() => Boolean(
  businessSession.value?.system
  && handoffActive.value
  && cloudmapSystemId.value
  && businessSession.value.system.id !== cloudmapSystemId.value,
));
const loginSystems = computed(() => {
  const systems = businessSession.value?.systems ?? [];
  return handoffActive.value && cloudmapSystemId.value
    ? systems.filter(system => system.id === cloudmapSystemId.value)
    : systems;
});
const passwordSystem = computed(() => {
  const systems = loginSystems.value;
  return systems.find(system => system.loginType === "password"
    && (system.id === passwordSystemId.value || systems.length === 1));
});
const handoffAnomalyCount = computed(() => {
  const parsed = parseCloudMapHandoff(handoffQuery.value);
  return parsed.ok ? parsed.params.anomalyIds.length : 0;
});
const handoffLoginLabel = computed(() =>
  businessSession.value?.systems.find(system => system.id === cloudmapSystemId.value)?.label ?? "云图");

function clearStoredHandoffQuery() {
  try { sessionStorage.removeItem(handoffQueryStorageKey); } catch { /* 隐私模式忽略 */ }
}
function clearStoredHandoff() {
  try { sessionStorage.removeItem(handoffStorageKey); } catch { /* 隐私模式忽略 */ }
  clearStoredHandoffQuery();
}
function storeHandoffQuery(query: string) {
  try { sessionStorage.setItem(handoffQueryStorageKey, query); } catch { /* 隐私模式忽略 */ }
}
function storeHandoff(payload: CloudMapHandoffPayload) {
  try { sessionStorage.setItem(handoffStorageKey, JSON.stringify(payload)); } catch { /* 隐私模式忽略 */ }
}
function loadStoredHandoff() {
  try {
    const query = sessionStorage.getItem(handoffQueryStorageKey);
    if (query && !handoffQuery.value) handoffQuery.value = query;
    const raw = sessionStorage.getItem(handoffStorageKey);
    if (!raw) return;
    const payload = JSON.parse(raw) as CloudMapHandoffPayload;
    if (Array.isArray(payload?.anomalyIds) && Array.isArray(payload?.anomalies)) handoffPayload.value = payload;
  } catch { clearStoredHandoff(); }
}
function stripHandoffFromUrl() {
  const url = new URL(window.location.href);
  for (const key of CLOUDMAP_HANDOFF_KEYS) url.searchParams.delete(key);
  url.searchParams.delete("error");
  window.history.replaceState({}, "", url.pathname + url.search + url.hash);
}
function clearHandoffAndContinue() {
  handoffQuery.value = "";
  handoffPayload.value = null;
  handoffError.value = "";
  handoffConfigError.value = false;
  handoffLoading.value = false;
  clearStoredHandoff();
  stripHandoffFromUrl();
  void initializeStandardWorkspace();
}

async function resolveHandoff() {
  if (!handoffQuery.value || handoffLoading.value) return;
  handoffLoading.value = true;
  handoffError.value = "";
  handoffConfigError.value = false;
  try {
    const payload = await businessJson<CloudMapHandoffPayload>("/api/business/handoff", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new URLSearchParams(handoffQuery.value))),
    });
    handoffPayload.value = payload;
    storeHandoff(payload);
    handoffQuery.value = "";
    clearStoredHandoffQuery();
    stripHandoffFromUrl();
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "云图跳转参数校验失败";
    handoffError.value = message;
    handoffConfigError.value = /未配置云图|不是云图系统登录|请使用云图账号登录/.test(message);
  } finally {
    handoffLoading.value = false;
  }
}

async function submitBusinessPassword(username: string, password: string) {
  if (sessionBusyOnLogin.value || !passwordSystem.value) return;
  sessionBusyOnLogin.value = true;
  sessionError.value = "";
  try {
    const response = await fetch(`/api/auth/${encodeURIComponent(passwordSystem.value.id)}/password`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { error?: string } | null;
      sessionError.value = error?.error
        ?? (response.status === 403 ? "请求来源与业务入口不符，请通过本地联调地址重新打开页面。" : "登录失败，请重试。");
      return;
    }
    await loadBusinessSession();
  } catch {
    sessionError.value = "无法连接平台登录服务。";
  } finally {
    sessionBusyOnLogin.value = false;
  }
}

function loginBusinessPassword() {
  const username = loginUsername.value;
  const password = loginPassword.value;
  loginPassword.value = "";
  void submitBusinessPassword(username, password);
}

/** 系统最高权限账户直达调试开发界面（仅本地联调暴露入口） */
function loginRootDebug() {
  void submitBusinessPassword("root", "root");
}

async function loadBusinessSession(exchangeHandoff = false) {
  sessionError.value = "";
  try {
    businessSession.value = await businessJson<BusinessSessionView>("/api/session");
    if (exchangeHandoff && cloudmapSystemId.value && new URLSearchParams(handoffQuery.value).has("token")) {
      const response = await fetch("/api/auth/cloudmap-token", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new URLSearchParams(handoffQuery.value))),
      });
      if (response.ok) {
        businessSession.value = await businessJson<BusinessSessionView>("/api/session");
      } else if (![404, 503].includes(response.status) && !businessSession.value.system) {
        const error = await response.json().catch(() => null);
        sessionError.value = error?.error ?? "云图回跳登录失败，请使用云图账号登录";
      }
    }
    if (businessSession.value.debug) generationMode.value = "situation-dashboard";
    /** 最高权限账户直接进入调试开发界面，不受云图跳转参数门禁影响 */
    if (businessSession.value.root) {
      handoffQuery.value = "";
      handoffPayload.value = null;
      handoffError.value = "";
      handoffConfigError.value = false;
      handoffLoading.value = false;
      clearStoredHandoff();
      stripHandoffFromUrl();
    }
    if (new URLSearchParams(window.location.search).get("error") === "login") {
      sessionError.value = "业务系统登录未完成，请重新登录。";
    }
    if (!businessSession.value.system) {
      if (handoffActive.value && !businessSession.value.systems.length) {
        handoffError.value = "当前部署未配置云图业务系统，无法接收云图跳转异常信息；请在服务端配置 BUSINESS_SYSTEMS_JSON 并重启。";
        handoffConfigError.value = true;
      }
      return;
    }
    if (handoffActive.value) {
      if (cloudmapSystemId.value && businessSession.value.system.id !== cloudmapSystemId.value) return;
      if (handoffPayload.value) return;
      if (handoffQuery.value) {
        void resolveHandoff();
        return;
      }
    }
    if (demoWorkspace.value) void initializeStandardWorkspace();
  } catch {
    if (import.meta.env.DEV && !businessSession.value) {
      businessSession.value = { mode: "demo", system: null, permissions: [], systems: [] };
      if (!handoffActive.value) void initializeStandardWorkspace();
      return;
    }
    sessionError.value = "无法连接平台会话服务。";
  }
}

function onBusinessSessionExpired() {
  if (businessSession.value?.mode !== "business" || !businessSession.value.system) return;
  businessSession.value = { ...businessSession.value, system: null, permissions: [] };
  handoffPayload.value = null;
  clearStoredHandoff();
  if (handoffQuery.value) storeHandoffQuery(handoffQuery.value);
  sessionError.value = "会话已过期，请重新登录。";
}

async function logoutBusiness() {
  sessionBusyOnLogin.value = true;
  try {
    const result = await fetch("/api/auth/logout", { method: "POST" });
    if (!result.ok) throw new Error();
    clearStoredHandoff();
    // 退出后仍需保留云图跳转参数，重新登录云图账号后继续加载输入异常信息
    if (handoffQuery.value) storeHandoffQuery(handoffQuery.value);
    window.location.replace(handoffQuery.value ? `/?${handoffQuery.value}` : "/");
  } catch {
    sessionError.value = "退出失败，请重试。";
  } finally {
    sessionBusyOnLogin.value = false;
  }
}

async function initializeStandardWorkspace(): Promise<void> {
  if (!demoWorkspace.value || isCloudMapDemo.value || workspaceInitialized) return;
  workspaceInitialized = true;
  /** 刷新会话列表 */
  await refreshConversationList();
  /** 加载数据源状态 */
  await loadDataServiceStatus();
  /** 刷新业务数据 */
  void onRefreshBusinessData();
  /** 获取当前会话 id */
  const active = sessionStore.value.activeConversationId;
  /** 如果当前会话 id 存在且合法，则设置 Harness 会话 id */
  if (active && isHarnessConversationId(active)) {
    harnessConversationId.value = active;
    /** 获取会话摘要 */
    const summary = conversationList.value.find((item) => item.id === active);
    /** 设置当前会话标题 */
    currentConversationTitle.value = summary?.title ?? active;
    /** 应用本地会话状态 */
    await onSelectConversation(active);
  }
  // HMR 或会话状态不同步时：左侧有 JSON 但未写入 activeSchema
  if (schemaText.value.trim() && !activeSchema.value) {
    /** 应用 Schema */
    applySchemaFromText(true);
  }
}

onMounted(() => {
  const fromUrl = buildCloudMapHandoffSearch(window.location.search);
  if (fromUrl) {
    handoffQuery.value = fromUrl;
    storeHandoffQuery(fromUrl);
    clearStoredHandoff();
  } else {
    loadStoredHandoff();
  }
  window.addEventListener("business-session-expired", onBusinessSessionExpired);
  void loadBusinessSession(true);
});
onUnmounted(() => window.removeEventListener("business-session-expired", onBusinessSessionExpired));
watch(isCloudMapDemo, (demo) => {
  if (!demo) void initializeStandardWorkspace();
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

/** 如果 Schema 文本存在且合法，则处理 */
if (schemaText.value.trim()) {
  /** 如果 Schema 需要升级，则设置为默认 Schema */
  if (needsSchemaUpgrade(schemaText.value)) {
    schemaText.value = DEFAULT_UI_SCHEMA_JSON;
  }
  /** 应用 Schema */
  applySchemaFromText(true);
  lastGoodSchemaText.value = schemaText.value;
}

/** 验证摘要 */
const validationSummary = computed(() => {
  /** 获取解析结果 */
  const r = lastParseResult.value;
  if (!r) return { ok: false, message: "尚未校验" };
  /** 如果解析成功，则返回成功 */
  if (r.success) return { ok: true, message: "校验通过" };
  /** 如果解析失败，则返回错误信息 */
  return { ok: false, message: r.errors.join("；") };
});

/** 生成状态标签 */
const generateStatusLabel = computed(() => {
  /** 获取生成状态标签 */
  const map = {
    idle: "待命",
    loading: "生成中…",
    success: "成功",
    error: "失败",
  } as const;
  /** 返回生成状态标签 */
  return map[generateStatus.value];
});

/** 诊断信息的可读 JSON，trace 与 usage 原样展示 */
const metadataPreview = computed(() =>
  lastMetadata.value ? JSON.stringify(lastMetadata.value, null, 2) : "",
);

/** 组件计数 */
const componentCount = computed(() => activeSchema.value?.components.length ?? 0);

/** 已通过校验、用于 ReportRenderer 的文档 */
const activeReportDocument = computed(() =>
  lastReportParseResult.value?.success ? lastReportParseResult.value.data : null,
);

/** 报告验证摘要 */
const reportValidationSummary = computed(() => {
  /** 如果渲染产物不为业务报告，则返回成功 */
  if (renderArtifact.value !== "business-report") {
    return { ok: true, message: "—" };
  }
  /** 获取报告解析结果 */
  const r = lastReportParseResult.value;
  if (!r) return { ok: false, message: "尚未校验报告" };
  /** 如果报告解析成功，则返回成功 */
  if (r.success) return { ok: true, message: "报告校验通过" };
  /** 如果报告解析失败，则返回错误信息 */
  return { ok: false, message: r.errors.join("；") };
});

/**
 * 左侧 JSON 编辑器：按当前产物类型读写 Schema 或 Report。
 */
const artifactEditorText = computed({
  get() {
    if (renderArtifact.value === "assistant-message") {
      return assistantMessageArtifact.value?.content ?? "";
    }
    return renderArtifact.value === "business-report"
      ? agentReportDocumentJson.value ?? ""
      : schemaText.value;
  },
  set(value: string) {
    if (renderArtifact.value === "assistant-message") {
      return;
    }
    if (renderArtifact.value === "business-report") {
      agentReportDocumentJson.value = value;
    } else {
      schemaText.value = value;
    }
  },
});

/** 组件类型 */
const componentTypes = computed(() => {
  /** 如果 Schema 不存在，则返回空数组 */
  if (!activeSchema.value) return [];
  /** 获取组件类型 */
  const types = new Set(activeSchema.value.components.map((c) => c.type));
  /** 返回排序后的组件类型 */
  return [...types].sort();
});

</script>

<template>
  <div class="app">
    <header class="app__top">
      <div class="app__top-row">
        <h1 class="app__title">智能体UI平台</h1>
        <div class="app__top-tools">
          <span v-if="businessSession?.root" class="app__root-badge" title="系统最高权限 · 调试开发界面">调试开发 · 最高权限</span>
          <label v-if="demoWorkspace" class="app__mode-label" for="generation-mode">生成模式</label>
          <select v-if="demoWorkspace" id="generation-mode" v-model="generationMode" class="app__select">
            <option v-for="mode in GENERATION_MODES" :key="mode" :value="mode">
              {{ generationModeLabel(mode) }}
            </option>
          </select>
          <button v-if="demoWorkspace && generationMode === 'cloudmap'" type="button" class="app__btn"
            @click="showLegacyCloudMap = !showLegacyCloudMap">
            {{ showLegacyCloudMap ? "云图新版" : "云图旧版" }}
          </button>
          <ThemePreferenceControl />
          <button v-if="businessSession?.system" type="button" class="app__btn" :disabled="sessionBusyOnLogin"
            @click="logoutBusiness">退出登录</button>
        </div>
      </div>
    </header>

    <p v-if="sessionError" class="app__err app__err--auth" role="alert">{{ sessionError }}</p>
    <section v-if="!businessSession" class="app__login" aria-label="平台会话">
      <div class="login-card login-card--status">
        <span class="login-spinner" aria-hidden="true"></span>
        <p v-if="sessionError" role="status">连接业务系统失败</p>
        <p v-else role="status">正在检查登录状态…</p>
        <button v-if="sessionError" class="login-submit" type="button" @click="loadBusinessSession(true)">
          重新连接
        </button>
      </div>
    </section>
    <section v-else-if="wrongSystemForHandoff" class="app__login" aria-label="切换云图账号">
      <div class="login-card">
        <div class="login-card__brand">
          <div class="login-card__emblem" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2.5 20 6v6c0 5-3.4 8.4-8 9.5-4.6-1.1-8-4.5-8-9.5V6l8-3.5Z" />
              <path d="m9 12 2.2 2.2L15.5 10" />
            </svg>
          </div>
          <span class="login-card__eyebrow"><i class="login-card__dot"></i>账号校验</span>
          <h2 class="login-card__title">请使用{{ handoffLoginLabel }}账号登录</h2>
          <p class="login-card__subtitle">
            当前登录的是「{{ businessSession.system?.label }}」，云图跳转链接要求使用{{ handoffLoginLabel }}账号登录后才能加载输入异常信息。
          </p>
        </div>
        <p v-if="handoffAnomalyCount" class="login-handoff-notice" role="status">
          待加载 {{ handoffAnomalyCount }} 条云图异常信息
        </p>
        <button class="login-submit" type="button" :disabled="sessionBusyOnLogin" @click="logoutBusiness">
          <span>{{ sessionBusyOnLogin ? '退出中…' : '退出并使用云图账号登录' }}</span>
        </button>
        <div class="login-card__footer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
            <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
          </svg>
          <span>退出后跳转参数将保留，重新登录云图账号即可继续</span>
        </div>
      </div>
    </section>
    <section v-else-if="handoffLoading" class="app__login" aria-label="跳转参数校验">
      <div class="login-card login-card--status">
        <span class="login-spinner" aria-hidden="true"></span>
        <p role="status">正在校验云图跳转参数并加载输入异常信息…</p>
      </div>
    </section>
    <section v-else-if="handoffError && handoffActive" class="app__login" aria-label="跳转参数错误">
      <div class="login-card">
        <div class="login-card__brand">
          <span class="login-card__eyebrow"><i class="login-card__dot"></i>跳转参数校验</span>
          <h2 class="login-card__title">{{ handoffConfigError ? '云图登录尚未配置' : '云图跳转参数无效' }}</h2>
          <p class="login-card__subtitle">{{ handoffError }}</p>
        </div>
        <button class="login-submit" type="button" @click="clearHandoffAndContinue">清除跳转参数并进入平台</button>
        <button v-if="handoffQuery" class="login-system-item" type="button" @click="resolveHandoff">重试校验</button>
      </div>
    </section>
    <CloudMapWorkspace v-else-if="businessSession.system && !businessSession.debug" :key="businessSession.system.id"
      :system-label="businessSession.system.label" :permissions="businessSession.permissions"
      :handoff="handoffPayload" />
    <section v-else-if="!demoWorkspace" class="app__login" aria-label="业务系统登录">
      <div class="login-card">
        <div class="login-card__brand">
          <div class="login-card__emblem" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2.5 20 6v6c0 5-3.4 8.4-8 9.5-4.6-1.1-8-4.5-8-9.5V6l8-3.5Z" />
              <path d="m9 12 2.2 2.2L15.5 10" />
            </svg>
          </div>
          <span class="login-card__eyebrow"><i class="login-card__dot"></i>统一身份认证</span>
          <h2 class="login-card__title">{{ handoffActive ? `${handoffLoginLabel}账号登录` : '业务系统登录' }}</h2>
          <p class="login-card__subtitle">
            {{ handoffActive ? `此链接来自云图，请使用${handoffLoginLabel}账号登录后加载输入异常信息` : '登录后即可进入智能体 UI 平台，访问已授权的业务空间' }}
          </p>
        </div>

        <p v-if="handoffActive" class="login-handoff-notice" role="status">
          来自云图的跳转{{ handoffAnomalyCount ? ` · ${handoffAnomalyCount} 条异常待加载` : '' }}，请先使用{{ handoffLoginLabel }}账号登录
        </p>

        <form v-if="passwordSystem" class="app__login-form" @submit.prevent="loginBusinessPassword">
          <div class="login-divider"><h3>账号登录</h3></div>
          <label class="login-field">
            <span class="login-field__label">用户名</span>
            <span class="login-field__control">
              <svg class="login-field__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="8" r="3.6" />
                <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
              </svg>
              <input v-model="loginUsername" name="username" autocomplete="username" required
                maxlength="255" placeholder="请输入用户名" />
            </span>
          </label>
          <label class="login-field">
            <span class="login-field__label">密码</span>
            <span class="login-field__control">
              <svg class="login-field__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
                <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
              </svg>
              <input :type="showLoginPassword ? 'text' : 'password'" v-model="loginPassword" name="password"
                autocomplete="current-password" required maxlength="1024" placeholder="请输入密码" />
              <button class="login-field__toggle" type="button"
                :aria-label="showLoginPassword ? '隐藏密码' : '显示密码'"
                @click.prevent="showLoginPassword = !showLoginPassword">
                <svg v-if="showLoginPassword" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 3l18 18" />
                  <path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a15.5 15.5 0 0 1-3.1 3.7" />
                  <path d="M6.3 7.8A15.4 15.4 0 0 0 3 12s4 6 9 6a9 9 0 0 0 3.2-.6" />
                  <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                </svg>
                <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6Z" />
                  <circle cx="12" cy="12" r="2.8" />
                </svg>
              </button>
            </span>
          </label>
          <button class="login-submit" type="submit" :disabled="sessionBusyOnLogin">
            <span>{{ sessionBusyOnLogin ? '登录中…' : '登录' }}</span>
            <svg v-if="!sessionBusyOnLogin" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 12h14m-6-6 6 6-6 6" />
            </svg>
          </button>
        </form>

        <div v-if="businessSession?.rootHint && !handoffActive" class="login-root-entry">
          <div class="login-divider"><h3>系统最高权限</h3></div>
          <button class="login-system-item" type="button" :disabled="sessionBusyOnLogin"
            @click="loginRootDebug">
            <span>以 root 进入调试开发界面</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
              stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>

        <div v-if="loginSystems.length !== 1 || !passwordSystem" class="login-systems">
          <div v-if="passwordSystem" class="login-divider"><h3>其他登录方式</h3></div>
          <template v-for="system in loginSystems" :key="system.id">
            <button v-if="system.loginType === 'password'" class="login-system-item" type="button"
              :disabled="sessionBusyOnLogin"
              @click="passwordSystemId = system.id; loginPassword = ''; showLoginPassword = false">
              <span>登录{{ system.label }}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
            <a v-else class="login-system-item"
              :href="`/api/auth/${encodeURIComponent(system.id)}/start${handoffQuery ? '?' + handoffQuery : ''}`">
              <span>登录{{ system.label }}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </a>
          </template>
        </div>

        <p v-if="!loginSystems.length" class="login-empty">
          {{ handoffActive ? '当前部署尚未配置云图业务系统。' : '当前部署尚未配置业务系统。' }}
        </p>

        <div class="login-card__footer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
            <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
          </svg>
          <span>账号由业务系统统一管理 · 请确认授权范围后登录</span>
        </div>
      </div>
    </section>
    <CloudMapWorkspace v-else-if="isCloudMapDemo" />
    <div v-else class="app__workspace">
      <!-- 左侧工作区 -->
      <AppWorkspaceLeftRail v-model:expanded="leftRailExpanded" :expand-locked="railsExpandLocked">
        <div class="app__session-compact">
          <div class="app__session-head">
            <div class="app__actions">
              <button type="button" class="app__btn app__btn--primary"
                :disabled="generateStatus === 'loading' || sessionBusy" @click="onCreateHarnessConversation">
                新建会话
              </button>
              <button type="button" class="app__btn" :disabled="sessionBusy" @click="refreshConversationList">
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
        <label v-if="generationMode !== 'cloudmap'" class="app__nl-label" for="nl-input">自然语言需求</label>
        <textarea v-if="generationMode !== 'cloudmap'" id="nl-input" v-model="naturalLanguageInput"
          class="app__nl-textarea app__nl-textarea--tall" rows="8" placeholder="例如：在现有页面增加一张异常卫星指标卡…" />
        <div v-if="generationMode !== 'cloudmap'" class="app__actions app__actions--primary">
          <button type="button" class="app__btn app__btn--primary"
            :disabled="generateStatus === 'loading' || !harnessConversationId" @click="onGenerateFromNaturalLanguage">
            Agent 生成
          </button>
          <button type="button" class="app__btn" :disabled="!harnessConversationId"
            @click="onRestorePreviousSchemaVersion">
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
      <!-- 中间工作区 -->
      <section class="app__center app__panel app__panel--preview" aria-label="渲染预览">
        <div class="app__panel-head app__panel-head--preview">
          <h2>实时渲染</h2>
          <div ref="cloudMapGuideHintAnchorEl" v-show="generationMode === 'cloudmap'" class="app__cloudmap-guide-anchor"
            aria-live="polite" />
        </div>
        <!-- 预览内容区：Preview Shell 统一容器，内部分支仅切换渲染器 -->
        <div class="app__preview-body">
          <PreviewShell v-if="activeRightPanel === 'markdown'">
            <p v-if="!markdownDraft.trim()" class="app__empty">请在右侧粘贴 Markdown 文本。</p>
            <p v-else-if="markdownPreview.error" role="alert">Markdown 渲染失败：{{ markdownPreview.error }}</p>
            <CloudMapSdkMarkdown v-else :source="markdownDraft" />
          </PreviewShell>
          <CloudMapChatBoard v-else-if="generationMode === 'cloudmap'" />
          <template v-else>
            <!-- 预览内容区：Preview Shell 统一容器，内部分支仅切换渲染器 -->
            <PreviewShell>
              <!-- 如果渲染产物为业务报告且有报告文档，则渲染报告 -->
              <AssistantMessageRenderer v-if="renderArtifact === 'assistant-message' && assistantMessageArtifact"
                :message="assistantMessageArtifact" :fallback="assistantArtifactFallback"
                :generation-succeeded="assistantGenerationSucceeded" />
              <ReportRenderer v-else-if="renderArtifact === 'business-report' && activeReportDocument"
                :document="activeReportDocument" />
              <p v-else-if="renderArtifact === 'business-report'" class="app__empty app__err">
                {{ reportValidationSummary.message }}
              </p>
              <SchemaRenderer v-else-if="renderArtifact === 'ui-schema' && activeSchema" :schema="activeSchema" />
              <!-- 如果渲染产物为 UI Schema 且 Schema 不存在，则显示错误信息 -->
              <p v-else class="app__empty">请输入合法 Schema 后点击「重新校验并渲染」</p>
            </PreviewShell>
          </template>
        </div>
      </section>

      <!-- 右侧工作区 -->
      <AppWorkspaceRightRail v-model:expanded="rightRailExpanded" v-model:active-panel="activeRightPanel"
        :panels="RIGHT_WORKSPACE_PANELS" :expand-locked="railsExpandLocked">
        <template #markdown>
          <label for="markdown-debug">粘贴 Markdown</label>
          <textarea id="markdown-debug" v-model="markdownDraft" rows="20" style="width: 100%; box-sizing: border-box" />
          <p v-if="markdownPreview.error" role="alert">Markdown 渲染失败：{{ markdownPreview.error }}</p>
          <p v-else>预览随输入更新。原始 HTML 按文本显示。</p>
        </template>
        <!-- Schema 面板 -->
        <template #schema>
          <!-- 如果 Schema 历史存在，则显示 Schema 版本 -->
          <section v-if="generationMode === 'cloudmap' ? cloudMapSchemaHistory.length : schemaHistory.length"
            class="app__schema-versions" aria-label="本会话 Schema 版本">
            <p class="app__schema-versions-label">
              {{ generationMode === 'cloudmap' ? '云图问答版本（点击还原左侧与结果图）' : 'Agent 生成版本（点击切换编辑区与预览）' }}
            </p>
            <ul class="app__schema-versions-list">
              <!-- 遍历 Schema 历史 -->
              <li v-for="(round, index) in generationMode === 'cloudmap' ? cloudMapSchemaHistory : schemaHistory"
                :key="round.versionId">
                <button type="button" class="app__schema-version-btn"
                  :class="{ 'app__schema-version-btn--active': isSchemaVersionActive(round.versionId) }"
                  :aria-current="isSchemaVersionActive(round.versionId) ? 'true' : undefined"
                  @click="onActivateSchemaVersion(round)">
                  <span class="app__schema-version-btn__title">v{{ index + 1 }}</span>
                  <span class="app__schema-version-btn__meta">
                    {{ versionSummary(round) }}
                  </span>
                </button>
              </li>
            </ul>
          </section>
          <template v-if="generationMode !== 'cloudmap'">
            <p v-if="renderArtifact === 'ui-schema' && schemaText.trim() && !validationSummary.ok"
              class="app__schema-hint app__err" role="alert">
              渲染失败：{{ validationSummary.message }}
            </p>
            <div class="app__panel-head app__panel-head--in-rail">
              <!-- 如果渲染产物为 UI Schema，则显示高级编辑模式切换 -->
              <label v-if="renderArtifact === 'ui-schema'" class="app__switch">
                <input v-model="schemaAdvancedEdit" type="checkbox" />
                高级：手动编辑 JSON
              </label>
              <p v-else-if="renderArtifact === 'assistant-message'" class="app__schema-hint">
                普通对话正文在预览区展示；此处只读副本。
              </p>
              <label v-else class="app__switch">
                <input v-model="schemaAdvancedEdit" type="checkbox" />
                高级：手动编辑报告 JSON
              </label>
            </div>
            <textarea v-model="artifactEditorText" class="app__textarea app__textarea--rail" spellcheck="false"
              :readonly="renderArtifact === 'assistant-message' || !schemaAdvancedEdit" :aria-label="renderArtifact === 'assistant-message'
                ? '普通对话正文（只读）'
                : renderArtifact === 'business-report'
                  ? 'ReportDocument（Agent 输出）'
                  : 'UI Schema（Agent 输出）'
                " />
            <div class="app__actions">
              <button type="button" class="app__btn" @click="onRenderClick">重新校验并渲染</button>
            </div>
          </template>
          <p v-else class="app__schema-hint">云图模式不生成页面 Schema；点上方 v 标签，下方展示该轮问答并还原结果图。</p>
          <section class="app__turn-log" aria-label="本会话问答记录">
            <p class="app__schema-versions-label">
              {{ generationMode === 'cloudmap' ? '当前版本问答' : '问答记录' }}
            </p>
            <div class="app__turn-log__scroll">
              <template v-if="generationMode === 'cloudmap'">
                <p v-if="!activeCloudMapSchemaRecord" class="app__turn-log__empty">点选上方 v1、v2… 查看该轮问答</p>
                <article v-else class="app__turn-log__item">
                  <p class="app__turn-log__q">
                    v{{ activeCloudMapSchemaIndex }} · {{ versionSummary(activeCloudMapSchemaRecord) }} · 问：{{
                    activeCloudMapSchemaRecord.userMessage }}
                  </p>
                  <p class="app__turn-log__a">答：{{ activeCloudMapSchemaRecord.uiSchemaText }}</p>
                </article>
              </template>
              <template v-else>
                <p v-if="turnLog.length === 0" class="app__turn-log__empty">本会话还没有提问记录</p>
                <article v-for="(item, index) in turnLog" :key="item.turnId" class="app__turn-log__item">
                  <p class="app__turn-log__q">{{ index + 1 }}. 问：{{ item.question }}</p>
                  <p class="app__turn-log__a">答：{{ item.answer }}</p>
                </article>
              </template>
            </div>
          </section>
          <p v-if="generationMode !== 'cloudmap' && schemaText.trim() && componentCount === 0" class="app__schema-hint">
            Schema 未进入渲染区：点「重新校验并渲染」，或勾选「高级：手动编辑 JSON」。
          </p>
        </template>
        <!-- 会话面板 -->
        <template #session>
          <div class="app__session-rail">
            <div class="app__session-rail__top">
              <ul v-if="conversationList.length" class="app__conv-list">
                <li v-for="item in conversationList" :key="item.id">
                  <button type="button" class="app__conv-btn"
                    :class="{ 'app__conv-btn--active': item.id === harnessConversationId }"
                    :disabled="sessionBusy || generateStatus === 'loading'" @click="onSelectConversation(item.id)">
                    <span class="app__conv-title">{{ item.title || item.id }}</span>
                    <span class="app__conv-meta">{{ item.id }} · {{ item.message_count ?? 0 }} 条</span>
                  </button>
                </li>
              </ul>
              <p v-else class="app__patch-note">暂无历史会话，请在左侧对话栏点击「新建会话」。</p>
            </div>
            <details v-if="harnessMessages.length" class="app__meta app__meta--harness-msgs">
              <summary>Harness 历史消息（{{ harnessMessages.length }}）</summary>
              <div class="app__msg-list-scroll">
                <ul class="app__msg-list">
                  <li v-for="msg in harnessMessages" :key="msg.id ?? msg.created_at">
                    <strong>{{ msg.role }}</strong>：{{ (msg.content ?? "").slice(0, 200) }}
                  </li>
                </ul>
              </div>
            </details>
          </div>
        </template>
        <!-- 工具面板 -->
        <template #tools>
          <p class="app__patch-note">
            本地加载示例页面或业务报告，不经过 Agent。加载后右侧 Schema JSON 与中间预览会同步更新。
          </p>
          <div class="app__actions app__actions--wrap app__example-grid">
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('report-satellite-ops') }"
              @click="onLoadSatelliteOperationsReportSchema">
              业务报告（卫星运行情况）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('default') }" @click="onLoadDefaultSchema">
              本地默认页（不经 Agent）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('pie-test') }" @click="onLoadPieChartTestSchema">
              饼图测试 Schema
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('pie-donut') }" @click="onLoadPieDonutTestSchema">
              环形图测试 Schema
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('default-with-pie') }"
              @click="onLoadDefaultWithPieSchema">
              默认页 + 饼图
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('line-dual') }" @click="onLoadLineChartDualSchema">
              折线图（双系列）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('line-single') }" @click="onLoadLineChartSingleSchema">
              折线图（单系列）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-default') }" @click="onLoadMap2dDefaultSchema">
              地图（离线 XYZ）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-china') }" @click="onLoadMap2dChinaSchema">
              地图（中国视角）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-tms') }" @click="onLoadMap2dTmsSchema">
              地图（TMS 对比）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-world-full') }" @click="onLoadMapWorldFullSchema">
              国界场景A（全图层）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-world-boundary') }"
              @click="onLoadMapWorldBoundarySchema">
              国界场景B（仅线）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-world-raster') }"
              @click="onLoadMapWorldRasterOnlySchema">
              国界场景C（纯底图）
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-satellite') }" @click="onLoadMapSatelliteSchema">
              卫星态势地图
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('graph-view') }" @click="onLoadGraphViewSchema">
              通信关系图谱
            </button>
            <button type="button" class="app__btn app__btn--chip"
              :class="{ 'app__btn--active': isLocalExampleActive('map-linkage') }" @click="onLoadMapLinkageSchema">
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
        <!-- Mock 面板 -->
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

            <section v-if="hasSatelliteMapBinding || hasSatelliteTrackBinding || hasMap2dInActiveSchema"
              class="app__mock-section">
              <h4 class="app__mock-subtitle">地图（satelliteMapData / map-2d）</h4>
              <div v-if="hasSatelliteMapBinding" class="app__mock-grid">
                <label class="app__field">
                  <span>卫星 id（可输入或从列表选）</span>
                  <input v-model="mapGeoMockForm.featureId" type="text" list="map-geo-feature-ids"
                    placeholder="SAT-001 或留空自动分配" />
                  <datalist id="map-geo-feature-ids">
                    <option v-for="opt in mapGeoFeaturePickerOptions" :key="opt.id" :value="opt.id"
                      :label="opt.label" />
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
                  <input v-model="mapTrackMockForm.satelliteId" type="text" list="map-track-satellite-ids" />
                  <datalist id="map-track-satellite-ids">
                    <option v-for="f in satelliteMapData.trackCollection.features" :key="String(f.id)"
                      :value="String((f.properties as Record<string, unknown>)?.id ?? '')" />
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
              <button v-if="hasSatelliteMapBinding || hasMap2dInActiveSchema" type="button" class="app__btn"
                @click="onApplyMapMockBundle">
                应用地图 Mock
              </button>
              <button v-if="hasSatelliteMapBinding" type="button" class="app__btn" @click="onApplyMapGeoMockOnly">
                更新当前点位
              </button>
              <button v-if="hasSatelliteMapBinding" type="button" class="app__btn app__btn--primary"
                @click="onAddMockSatellite">
                新增卫星并显示
              </button>
              <button v-if="hasSatelliteMapBinding" type="button" class="app__btn" @click="onRemoveMockMapFeature">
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
            <p v-if="!runtimeProviderSwitchSupported" class="app__data-error app__provider-unsupported" role="alert">
              当前 <code>npm run server</code> 进程较旧，无法在页面切换 Mock/MCP。请停止终端中的 server
              后重新执行 <code>npm run server</code>，再打开本抽屉重试。
            </p>
            <div class="app__provider-switch" role="group" aria-label="切换服务端 Provider">
              <button type="button" class="app__btn app__btn--chip app__provider-option"
                :class="{ 'app__btn--active': isConfiguredProviderActive('mock') }"
                :disabled="providerSwitchBusy || dataRefreshBusy || !runtimeProviderSwitchSupported"
                @click="onSelectDataProvider('mock')">
                Mock 本地演示
              </button>
              <button type="button" class="app__btn app__btn--chip app__provider-option"
                :class="{ 'app__btn--active': isConfiguredProviderActive('mcp') }"
                :disabled="providerSwitchBusy || dataRefreshBusy || !runtimeProviderSwitchSupported"
                @click="onSelectDataProvider('mcp')">
                MCP 远程服务
              </button>
            </div>
            <p class="app__patch-note app__provider-meta">
              当前配置：<strong>{{ configuredDataProvider ?? "—" }}</strong>
              · 环境变量默认：<code>{{ dataServiceStatus?.envProvider ?? "—" }}</code>
              <template v-if="dataServiceStatus?.providerOverride">
                · <span class="app__provider-override">已临时覆盖环境变量</span>
                <button type="button" class="app__link-btn" :disabled="providerSwitchBusy || dataRefreshBusy"
                  @click="onResetDataProviderToEnv">
                  恢复环境默认
                </button>
              </template>
            </p>
            <div v-if="lastEffectiveDataProvider || businessDataEffectPreview.refreshedAt" class="app__provider-effect"
              aria-live="polite">
              <p class="app__provider-effect-title">切换 / 刷新后的数据效果</p>
              <div class="app__provider-badges">
                <span class="app__provider-badge"
                  :class="{ 'app__provider-badge--active': isEffectiveProviderActive('mock') }">
                  写入 Mock
                </span>
                <span class="app__provider-badge"
                  :class="{ 'app__provider-badge--active': isEffectiveProviderActive('mcp') }">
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
              <button type="button" class="app__btn" :disabled="dataRefreshBusy" @click="onRefreshBusinessData">
                {{ dataRefreshBusy ? "刷新中…" : "从数据源刷新业务数据" }}
              </button>
              <button v-if="configuredDataProvider === 'mcp'" type="button" class="app__btn" :disabled="mcpToolsBusy"
                @click="onListMcpTools">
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

        <!-- Debug 面板 -->
        <template #debug>
          <!-- 会话面板 -->
          <HarnessSessionsPanel flat :agent-client="agentClient" :conversation-id="harnessConversationId || undefined"
            :conversation-title="currentConversationTitle || undefined" />
        </template>
      </AppWorkspaceRightRail>
    </div>

    <!-- 状态栏 -->
    <footer v-if="demoWorkspace && !isCloudMapDemo" class="app__status" aria-live="polite">
      <div class="app__status-item">
        <!-- Agent 状态标签 -->
        <span class="app__status-label">Agent</span>
        <!-- Agent 状态值 -->
        <span>{{ generateStatusLabel }}</span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">{{
          renderArtifact === "business-report" ? "报告校验" : "Schema 校验"
        }}</span>
        <span :class="(renderArtifact === 'business-report' ? reportValidationSummary : validationSummary).ok
          ? 'app__ok'
          : 'app__err'
          ">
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
.app__err--auth {
  position: relative;
  z-index: 2;
  margin: 0;
  padding: 9px 14px;
  text-align: center;
  font-size: 13px;
  border: 1px solid color-mix(in srgb, var(--color-danger) 35%, transparent);
  border-radius: 8px;
  background: var(--color-danger-surface);
}

/* 登录舞台：柔和渐变 + 细网格背景，撑满顶栏以下区域 */
.app__login {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 20px;
  box-sizing: border-box;
  border-radius: var(--radius-xl);
  border: 1px solid var(--color-border-subtle);
  background:
    radial-gradient(ellipse 60% 45% at 50% 0%, color-mix(in srgb, var(--color-primary) 16%, transparent), transparent 72%),
    radial-gradient(ellipse 45% 40% at 85% 100%, color-mix(in srgb, var(--color-accent, var(--color-info)) 10%, transparent), transparent 75%),
    linear-gradient(160deg, var(--color-surface-muted), var(--color-page));
  overflow: hidden;
}

.app__login::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, color-mix(in srgb, var(--color-border) 45%, transparent) 1px, transparent 1px),
    linear-gradient(to bottom, color-mix(in srgb, var(--color-border) 45%, transparent) 1px, transparent 1px);
  background-size: 40px 40px;
  -webkit-mask-image: radial-gradient(ellipse 75% 65% at 50% 45%, #000 20%, transparent 100%);
  mask-image: radial-gradient(ellipse 75% 65% at 50% 45%, #000 20%, transparent 100%);
  pointer-events: none;
}

.login-card {
  position: relative;
  z-index: 1;
  width: min(100%, 420px);
  padding: 34px 34px 26px;
  box-sizing: border-box;
  border-radius: 16px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  box-shadow:
    var(--shadow-lg),
    0 0 0 1px color-mix(in srgb, var(--color-primary) 8%, transparent);
  text-align: center;
}

.login-card::before {
  content: "";
  position: absolute;
  top: 0;
  left: 24px;
  right: 24px;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: linear-gradient(90deg, transparent, var(--color-primary), var(--color-accent, var(--color-primary-hover)), transparent);
}

.login-card--status {
  display: grid;
  justify-items: center;
  gap: 14px;
  padding: 40px 28px;
  color: var(--color-text-secondary);
}

.login-card--status p {
  margin: 0;
  font-size: 14px;
}

.login-spinner {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2.5px solid var(--color-border);
  border-top-color: var(--color-primary);
  animation: login-spin 0.8s linear infinite;
}

@keyframes login-spin {
  to { transform: rotate(360deg); }
}

.login-card__brand {
  display: grid;
  justify-items: center;
}

.login-card__emblem {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 14px;
  color: var(--color-accent, var(--color-primary));
  background: color-mix(in srgb, var(--color-primary) 14%, var(--color-surface-muted));
  border: 1px solid color-mix(in srgb, var(--color-primary) 30%, transparent);
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-primary) 18%, transparent);
}

.login-card__emblem svg {
  width: 28px;
  height: 28px;
}

.login-card__eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 16px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--color-text-muted);
}

.login-card__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--color-success);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-success) 20%, transparent);
}

.login-card__title {
  margin: 8px 0 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: 0.01em;
  color: var(--color-text-title, var(--color-text-primary));
}

.login-card__subtitle {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--color-text-muted);
}

.login-divider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 24px 0 18px;
  color: var(--color-text-secondary);
}

.login-divider::before,
.login-divider::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--color-border);
}

.login-divider h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.app__login-form {
  display: grid;
  gap: 15px;
  text-align: left;
}

.login-field {
  display: grid;
  gap: 7px;
}

.login-field__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.login-field__control {
  position: relative;
  display: flex;
  align-items: center;
}

.login-field__icon {
  position: absolute;
  left: 12px;
  width: 17px;
  height: 17px;
  color: var(--color-text-muted);
  pointer-events: none;
}

.login-field__control input {
  width: 100%;
  height: 42px;
  padding: 0 12px 0 38px;
  box-sizing: border-box;
  font-size: 14px;
  color: var(--color-text-primary);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border-strong);
  border-radius: 9px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.login-field__control input[name="password"] {
  padding-right: 42px;
}

.login-field__control input::placeholder {
  color: var(--color-text-disabled);
}

.login-field__control input:hover {
  border-color: color-mix(in srgb, var(--color-border-focus) 60%, var(--color-border-strong));
}

.login-field__control input:focus {
  border-color: var(--color-border-focus);
  background: var(--color-surface);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 24%, transparent);
}

.login-field__toggle {
  position: absolute;
  right: 6px;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.login-field__toggle:hover {
  color: var(--color-text-primary);
  background: var(--color-surface-hover);
}

.login-field__toggle svg {
  width: 17px;
  height: 17px;
}

.login-submit {
  width: 100%;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 4px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: linear-gradient(135deg, var(--color-primary), var(--color-accent, var(--color-primary-hover)));
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.04em;
  box-shadow: 0 8px 20px color-mix(in srgb, var(--color-primary) 28%, transparent);
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
}

.login-submit svg {
  width: 18px;
  height: 18px;
}

.login-submit:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.06);
  box-shadow: 0 10px 24px color-mix(in srgb, var(--color-primary) 38%, transparent);
}

.login-submit:active:not(:disabled) {
  transform: translateY(0);
}

.login-submit:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.login-submit:focus-visible,
.login-field__toggle:focus-visible,
.login-system-item:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.login-systems {
  display: grid;
  gap: 10px;
  text-align: left;
}

.login-system-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 12px 14px;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 9px;
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}

.login-system-item svg {
  width: 16px;
  height: 16px;
  color: var(--color-text-muted);
}

.login-system-item:hover:not(:disabled) {
  border-color: var(--color-primary);
  background: var(--color-primary-subtle);
  transform: translateX(2px);
}

.login-system-item:hover:not(:disabled) svg {
  color: var(--color-primary);
}

.login-system-item:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.login-handoff-notice {
  margin: 0 0 18px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  border-radius: 8px;
  background: var(--color-primary-subtle);
  color: var(--color-text-primary);
  font-size: 12px;
  line-height: 1.5;
}

.login-empty {
  margin: 24px 0 0;
  padding: 14px;
  border-radius: 9px;
  background: var(--color-surface-muted);
  color: var(--color-text-muted);
  font-size: 13px;
}

.login-card__footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--color-border-subtle);
  color: var(--color-text-muted);
  font-size: 11px;
}

.login-card__footer svg {
  width: 13px;
  height: 13px;
  flex: none;
}

@media (max-width: 480px) {
  .login-card {
    padding: 28px 22px 22px;
  }

  .login-card__title {
    font-size: 21px;
  }
}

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

[data-theme="dark-navy"] .app__top {
  padding: 8px 12px 2px;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  color: var(--color-text-title);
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

.app__session-rail {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  height: 100%;
}

.app__session-rail__top {
  flex-shrink: 0;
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

.app__meta--harness-msgs {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin-top: 0;
}

.app__meta--harness-msgs>summary {
  flex-shrink: 0;
  cursor: pointer;
}

.app__meta--harness-msgs[open] {
  flex: 1;
  min-height: 0;
}

.app__msg-list-scroll {
  flex: 1;
  min-height: 0;
  max-height: min(48vh, 420px);
  margin-top: 8px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 4px;
}

.app__msg-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__schema-versions {
  flex-shrink: 0;
  margin-bottom: 12px;
}

.app__turn-log {
  flex-shrink: 0;
  margin-top: 12px;
}

.app__turn-log__scroll {
  height: 220px;
  overflow-y: auto;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.app__turn-log__empty {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.app__turn-log__item {
  margin: 0 0 12px;
}

.app__turn-log__item:last-child {
  margin-bottom: 0;
}

.app__turn-log__q,
.app__turn-log__a {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.app__turn-log__q {
  color: var(--color-text);
  font-weight: 600;
}

.app__turn-log__a {
  margin-top: 4px;
  color: var(--color-text-secondary);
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
  background: var(--color-primary-subtle, var(--color-surface-active));
  color: var(--color-text-primary);
  box-shadow: inset 0 0 0 2px var(--color-primary);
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

/** 云图步骤说明 Teleport 落点：与「实时渲染」标题同一行靠右 */
.app__panel-head--preview {
  align-items: flex-start;
  margin-bottom: 6px;
}

.app__cloudmap-guide-anchor {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  justify-content: flex-end;
  align-items: flex-start;
  margin-top: -2px;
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

.app__top-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

[data-theme="dark-navy"] .app__top-tools {
  flex-wrap: wrap;
  min-width: 0;
}

[data-theme="dark-navy"] .app__top-tools :is(.app__mode-label, .app__btn) {
  white-space: nowrap;
}

.app__mode-label {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
  font-weight: 600;
}

.app__root-badge {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

/* 顶栏按钮与下拉框统一高度、边框与字号 */
.app__top-tools :is(.app__btn, .app__select) {
  box-sizing: border-box;
  height: 32px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  cursor: pointer;
}

.app__top-tools :is(.app__btn, .app__select):hover {
  background: var(--color-surface-hover);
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
