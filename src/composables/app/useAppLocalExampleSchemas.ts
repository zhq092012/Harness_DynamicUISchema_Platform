/**
 * 右侧「示例」面板：一键加载 Schema、示例/版本高亮、clearSatelliteSelection
 */
import { computed, type Ref } from "vue";
import { resolveAction } from "@/runtime/ActionRegistry";
import { refreshSimulationMapView } from "@/services/satelliteSimulationEngine";
import type { SchemaVersionRecord } from "@/agent/sessionSchemaStore";
import type { ParseUiSchemaResult } from "@/schema/uiSchema";
import {
  isLocalReportExamplePresetId,
  LOCAL_EXAMPLE_JSON_BY_ID,
  LOCAL_REPORT_EXAMPLE_PRESET_IDS,
  type LocalExamplePresetId,
} from "@/composables/app/localExamplePresets";
import { normalizeSchemaTextForCompare } from "@/composables/app/schemaTextCompare";

/** `useAppLocalExampleSchemas` 入参 */
export interface UseAppLocalExampleSchemasOptions {
  /** 左侧 Schema JSON */
  schemaText: Ref<string>;
  lastGoodSchemaText: Ref<string>;
  agentStatusMessage: Ref<string>;
  renderArtifact: Ref<"ui-schema" | "business-report" | "assistant-message">;
  /** 报告模式下的 JSON 编辑器内容 */
  agentReportDocumentJson: Ref<string | null>;
  schemaHistory: Ref<SchemaVersionRecord[]>;
  /** 显式选中的版本 id，优先于编辑区 JSON 比对 */
  selectedSchemaVersionId: Ref<string | null>;
  applySchemaFromText: (applyToView?: boolean) => ParseUiSchemaResult;
  /** 解析 agentReportDocumentJson 并刷新报告预览 */
  applyReportFromText: () => void;
  /** 加载地图类示例后同步 map-2d 视角表单 */
  syncMapFormFromSchema: () => void;
  /** 加载含 geojson 绑定的示例后同步业务点表单 */
  syncMapGeoFormFromMock: () => void;
  /** 加载其他示例时关闭静态 HTML 预览 */
  onExampleLoaded?: () => void;
}

/**
 * 右侧「示例」面板：本地内置 Schema 一键加载与高亮判定。
 * 不经过 Harness Agent，仅用于组件与绑定验收。
 */
export function useAppLocalExampleSchemas(options: UseAppLocalExampleSchemasOptions) {
  function loadExampleJson(json: string, statusMessage: string, afterLoad?: () => void): void {
    options.onExampleLoaded?.();
    options.renderArtifact.value = "ui-schema";
    options.agentReportDocumentJson.value = null;
    options.selectedSchemaVersionId.value = null;
    options.schemaText.value = json;
    options.lastGoodSchemaText.value = json;
    options.applySchemaFromText(true);
    afterLoad?.();
    options.agentStatusMessage.value = statusMessage;
  }

  /**
   * 加载本地 ReportDocument 示例并切换到业务报告渲染。
   *
   * @param json - ReportDocument JSON
   * @param statusMessage - 状态栏提示
   */
  function loadReportExampleJson(json: string, statusMessage: string): void {
    options.onExampleLoaded?.();
    options.renderArtifact.value = "business-report";
    options.agentReportDocumentJson.value = json;
    options.selectedSchemaVersionId.value = null;
    options.applyReportFromText();
    options.agentStatusMessage.value = statusMessage;
  }

  function onLoadDefaultSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID.default, "已加载本地默认 Schema（未调用 Agent）");
  }

  function onLoadPieChartTestSchema(): void {
    loadExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["pie-test"],
      "已加载饼图测试 Schema（satelliteTypeStats.rows）",
    );
  }

  function onLoadPieDonutTestSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["pie-donut"], "已加载环形图测试 Schema");
  }

  function onLoadDefaultWithPieSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["default-with-pie"], "已加载默认页 + PieChart");
  }

  function onLoadLineChartDualSchema(): void {
    loadExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["line-dual"],
      "已加载双系列折线图（satelliteTrend.rows）",
    );
  }

  function onLoadLineChartSingleSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["line-single"], "已加载单系列折线图");
  }

  function onLoadMap2dDefaultSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-default"], "已加载离线地图（scheme: xyz）", () =>
      options.syncMapFormFromSchema(),
    );
  }

  function onLoadMap2dChinaSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-china"], "已加载中国视角 zoom 7", () =>
      options.syncMapFormFromSchema(),
    );
  }

  function onLoadMap2dTmsSchema(): void {
    loadExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["map-tms"],
      "已加载 TMS scheme 对比（待人工确认方向）",
      () => options.syncMapFormFromSchema(),
    );
  }

  function onLoadMapWorldFullSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-world-full"], "场景A：底图+国界+填充", () =>
      options.syncMapFormFromSchema(),
    );
  }

  function onLoadMapWorldBoundarySchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-world-boundary"], "场景B：仅国界", () =>
      options.syncMapFormFromSchema(),
    );
  }

  function onLoadMapWorldRasterOnlySchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-world-raster"], "场景C：纯离线底图", () =>
      options.syncMapFormFromSchema(),
    );
  }

  function onLoadMapSatelliteSchema(): void {
    loadExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["map-satellite"],
      "已加载卫星态势地图（bindings.geojson）",
      () => {
        options.syncMapFormFromSchema();
        options.syncMapGeoFormFromMock();
      },
    );
  }

  function onLoadMapLinkageSchema(): void {
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-linkage"], "已加载地图与表格联动 Schema", () => {
      options.syncMapFormFromSchema();
      options.syncMapGeoFormFromMock();
    });
  }

  function onLoadMapSimulationSchema(): void {
    resolveAction("resetSimulation")?.execute({});
    refreshSimulationMapView();
    loadExampleJson(LOCAL_EXAMPLE_JSON_BY_ID["map-simulation"], "已加载地图与时间轴动态联动示例", () => {
      options.syncMapFormFromSchema();
    });
  }

  function onLoadGraphViewSchema(): void {
    loadExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["graph-view"],
      "已加载卫星通信关系图谱（graph-view）",
    );
  }

  /** 加载卫星运行情况业务报告（ReportDocument 模板 + Mock 绑定）。 */
  function onLoadSatelliteOperationsReportSchema(): void {
    loadReportExampleJson(
      LOCAL_EXAMPLE_JSON_BY_ID["report-satellite-ops"],
      "已加载示例业务报告「卫星运行情况报告」（business-report）",
    );
  }

  /** 通过已注册 Action 清除卫星选中（联调 uiState，不直接改 Store）。 */
  function onClearSatelliteSelection(): void {
    const action = resolveAction("clearSatelliteSelection");
    if (!action) {
      options.agentStatusMessage.value = "未注册 clearSatelliteSelection";
      return;
    }
    const parsed = action.schema.safeParse({});
    if (!parsed.success) {
      options.agentStatusMessage.value = "clearSatelliteSelection 参数无效";
      return;
    }
    action.execute(parsed.data);
    options.agentStatusMessage.value = "已清除卫星选中（uiState.selectedSatelliteId = null）";
  }

  /**
   * 计算当前编辑区 Schema 是否等于某内置本地示例。
   * 返回匹配的示例 id；非 UI 页面或内容不一致时为 null。
   */
  const activeLocalExampleId = computed((): LocalExamplePresetId | null => {
    if (options.renderArtifact.value === "business-report") {
      const current = normalizeSchemaTextForCompare(options.agentReportDocumentJson.value ?? "");
      if (!current) {
        return null;
      }
      for (const id of LOCAL_REPORT_EXAMPLE_PRESET_IDS) {
        if (normalizeSchemaTextForCompare(LOCAL_EXAMPLE_JSON_BY_ID[id]) === current) {
          return id;
        }
      }
      return null;
    }
    if (options.renderArtifact.value !== "ui-schema") {
      return null;
    }
    const current = normalizeSchemaTextForCompare(options.schemaText.value);
    if (!current) {
      return null;
    }
    for (const [id, json] of Object.entries(LOCAL_EXAMPLE_JSON_BY_ID) as Array<
      [LocalExamplePresetId, string]
    >) {
      if (isLocalReportExamplePresetId(id)) {
        continue;
      }
      if (normalizeSchemaTextForCompare(json) === current) {
        return id;
      }
    }
    return null;
  });

  /**
   * 计算当前 Schema 文本与会话历史中的哪一条版本记录一致。
   */
  const activeSchemaVersionId = computed((): string | null => {
    if (options.renderArtifact.value !== "ui-schema") {
      return null;
    }
    const current = normalizeSchemaTextForCompare(options.schemaText.value);
    if (!current) {
      return null;
    }
    for (const round of options.schemaHistory.value) {
      if (normalizeSchemaTextForCompare(round.uiSchemaText) === current) {
        return round.versionId;
      }
    }
    return null;
  });

  function isLocalExampleActive(id: LocalExamplePresetId): boolean {
    return activeLocalExampleId.value === id;
  }

  function isSchemaVersionActive(versionId: string): boolean {
    const selected = options.selectedSchemaVersionId.value;
    if (selected) {
      return selected === versionId;
    }
    return activeSchemaVersionId.value === versionId;
  }

  return {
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
    onLoadMapSimulationSchema,
    onLoadGraphViewSchema,
    onLoadSatelliteOperationsReportSchema,
    onClearSatelliteSelection,
    isLocalExampleActive,
    isSchemaVersionActive,
  };
}
