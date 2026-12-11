/**
 * 云图准备态状态。
 * 场景、查询、选择和确认都留在这里，不写入 UI Schema。
 */
import { computed, reactive, ref } from "vue";
import {
  anomaliesToMapCollections,
  buildCloudMapAnomalyQuery,
  canSubmitCloudMapQuery,
  CLOUDMAP_TOOLS,
  confirmCloudMapAnalysis,
  firstRenderableCoordinate,
  parseCloudMapQueryResult,
  parseCloudMapScenario,
  syncSelectionFromList,
  syncSelectionFromMapClick,
} from "@/cloudmap/cloudMapAdapter";
import type {
  CloudMapAnalysisHandoff,
  CloudMapAnomalyType,
  CloudMapAnomalyView,
  CloudMapQueryContext,
  CloudMapQueryForm,
  CloudMapQueryStatus,
  CloudMapScenario,
} from "@/cloudmap/cloudMapTypes";

/**
 * 创建一份独立的云图准备态。
 * 切换离开云图模式时由调用方决定是否保留这个实例。
 */
export function useCloudMapPreparation() {
  /** 当前场景固定为云图，不和态势大屏共用页面 Schema。 */
  const scene = "cloudmap" as const;
  /** 场景工具结果。加载完成前为 null。 */
  const scenario = ref<CloudMapScenario | null>(null);
  /** 场景加载状态。 */
  const scenarioStatus = ref<CloudMapQueryStatus>("idle");
  /** 场景错误。 */
  const scenarioError = ref<string | null>(null);
  /** 用户正在编辑的查询条件。 */
  const queryForm = reactive<CloudMapQueryForm>({
    userQuery: "",
    anomalyTypes: ["EVENT", "TRAJECTORY"],
    timeStart: "",
    timeEnd: "",
    keyword: "",
    useBbox: false,
    west: "",
    south: "",
    east: "",
    north: "",
    aircraftTypes: "",
    minThreatScore: "",
  });
  /** 最近一次查询状态。 */
  const queryStatus = ref<CloudMapQueryStatus>("idle");
  /** 最近一次查询错误。 */
  const queryError = ref<string | null>(null);
  /** 当前页异常。 */
  const anomalies = ref<CloudMapAnomalyView[]>([]);
  /** 当前勾选。确认后仍可改，但不会改已冻结的 handoff。 */
  const selectedAnomalyIds = ref<string[]>([]);
  /** 地图对准的异常。 */
  const focusedAnomalyId = ref<string | null>(null);
  /** 列表点击要飞到的异常。地图点击不改它。 */
  const cameraAnomalyId = ref<string | null>(null);
  /** 最近一次成功或空查询的上下文。 */
  const queryContext = ref<CloudMapQueryContext | null>(null);
  /** 已冻结的开始分析快照。 */
  const handoff = ref<CloudMapAnalysisHandoff | null>(null);
  /** 确认按钮防重复。 */
  const confirmPending = ref(false);
  /** 确认被拒绝时的说明。 */
  const confirmMessage = ref<string | null>(null);

  /**
   * 计算地图点和轨迹。
   * 返回 FeatureCollection。没有坐标的异常不进入地图。
   * 作用：Map2D 只接收可画的 GeoJSON。
   */
  const mapCollections = computed(() => anomaliesToMapCollections(anomalies.value));

  /**
   * 计算列表定位或第一条可画异常的相机中心。
   * 返回 [经度, 纬度]；都没有坐标时返回 null。
   * 作用：地图上的点击只改选择，不改这个中心，因此不会把缩放恢复成初始级别。
   */
  const focusCenter = computed((): [number, number] | null => {
    if (cameraAnomalyId.value) {
      const target = anomalies.value.find((item) => item.anomalyId === cameraAnomalyId.value);
      if (target) {
        const coordinate = firstRenderableCoordinate(target);
        if (coordinate) {
          return coordinate;
        }
      }
    }
    for (const item of anomalies.value) {
      const coordinate = firstRenderableCoordinate(item);
      if (coordinate) {
        return coordinate;
      }
    }
    return null;
  });

  /**
   * 加载场景默认时间窗。失败时保留错误，不填入本地假场景。
   */
  async function loadScenario(): Promise<void> {
    scenarioStatus.value = "loading";
    scenarioError.value = null;
    try {
      const payload = await postCloudMap("/api/cloudmap/scenario", {});
      const next = parseCloudMapScenario(payload);
      scenario.value = next;
      if (!queryForm.timeStart && !queryForm.timeEnd) {
        queryForm.timeStart = next.defaultTimeRange.start;
        queryForm.timeEnd = next.defaultTimeRange.end;
      }
      scenarioStatus.value = "success";
    } catch (error) {
      scenario.value = null;
      scenarioStatus.value = "error";
      scenarioError.value = error instanceof Error ? error.message : "场景加载失败";
    }
  }

  /**
   * 按当前表单查询异常。进行中时直接返回，避免并发覆盖。
   */
  async function queryAnomalies(): Promise<void> {
    if (!canSubmitCloudMapQuery(queryStatus.value)) {
      return;
    }
    const built = buildCloudMapAnomalyQuery(queryForm);
    if (!built.ok) {
      queryStatus.value = "error";
      queryError.value = built.errors.join("；");
      return;
    }
    queryStatus.value = "loading";
    queryError.value = null;
    try {
      const payload = await postCloudMap("/api/cloudmap/anomalies", built.query);
      const parsed = parseCloudMapQueryResult(payload, built.query);
      if (parsed.status === "error") {
        anomalies.value = [];
        queryContext.value = null;
        selectedAnomalyIds.value = [];
        queryStatus.value = "error";
        queryError.value = parsed.code ? `${parsed.code}: ${parsed.message}` : parsed.message;
        return;
      }
      anomalies.value = parsed.items;
      queryContext.value = parsed.context;
      selectedAnomalyIds.value = [];
      focusedAnomalyId.value = null;
      queryStatus.value = parsed.status;
      queryError.value = null;
    } catch (error) {
      anomalies.value = [];
      queryContext.value = null;
      selectedAnomalyIds.value = [];
      queryStatus.value = "error";
      queryError.value = error instanceof Error ? error.message : "异常查询失败";
    }
  }

  /**
   * 切换一类异常是否进入下一次查询。
   *
   * @param type - EVENT 或 TRAJECTORY
   */
  function toggleAnomalyType(type: CloudMapAnomalyType): void {
    if (queryForm.anomalyTypes.includes(type)) {
      queryForm.anomalyTypes = queryForm.anomalyTypes.filter((item) => item !== type);
      return;
    }
    queryForm.anomalyTypes = [...queryForm.anomalyTypes, type];
  }

  /**
   * 地图要素点击。只切换选择，不移动相机。
   *
   * @param anomalyId - 地图要素 id
   */
  function selectFromMap(anomalyId: string): void {
    const next = syncSelectionFromMapClick(
      { selectedAnomalyIds: selectedAnomalyIds.value, focusedAnomalyId: focusedAnomalyId.value },
      anomalyId,
    );
    selectedAnomalyIds.value = next.selectedAnomalyIds;
    focusedAnomalyId.value = next.focusedAnomalyId;
  }

  /**
   * 列表行点击，与地图共用选择规则。
   *
   * @param anomalyId - 列表行 anomalyId
   */
  function selectFromList(anomalyId: string): void {
    const next = syncSelectionFromList(
      { selectedAnomalyIds: selectedAnomalyIds.value, focusedAnomalyId: focusedAnomalyId.value },
      anomalyId,
    );
    selectedAnomalyIds.value = next.selectedAnomalyIds;
    focusedAnomalyId.value = next.focusedAnomalyId;
    if (next.selectedAnomalyIds.includes(anomalyId)) {
      cameraAnomalyId.value = anomalyId;
    }
  }

  /**
   * 冻结当前选择。已有 handoff 或正在确认时不会再创建一份。
   */
  function startAnalysis(): void {
    if (confirmPending.value) {
      confirmMessage.value = "分析确认正在提交";
      return;
    }
    confirmPending.value = true;
    const result = confirmCloudMapAnalysis({
      scenarioId: scenario.value?.scenarioId ?? null,
      userQuery: queryForm.userQuery,
      queryStatus: queryStatus.value,
      context: queryContext.value,
      anomalies: anomalies.value,
      selectedAnomalyIds: selectedAnomalyIds.value,
      existingHandoff: handoff.value,
      pending: false,
      now: new Date().toISOString(),
      preparationId: createCloudMapId("prep"),
      selectionId: createCloudMapId("sel"),
    });
    confirmPending.value = false;
    if (!result.ok) {
      confirmMessage.value = result.message;
      return;
    }
    handoff.value = result.handoff;
    confirmMessage.value = `已冻结 ${result.handoff.selectedAnomalyIds.length} 条异常，等待意图分析`;
  }

  /**
   * 解除冻结后才允许下一次开始分析。不自动用新选择替换旧快照。
   */
  function releaseConfirmation(): void {
    handoff.value = null;
    confirmMessage.value = null;
  }

  return {
    scene,
    scenario,
    scenarioStatus,
    scenarioError,
    queryForm,
    queryStatus,
    queryError,
    anomalies,
    selectedAnomalyIds,
    focusedAnomalyId,
    queryContext,
    handoff,
    confirmPending,
    confirmMessage,
    mapCollections,
    focusCenter,
    tools: CLOUDMAP_TOOLS,
    loadScenario,
    queryAnomalies,
    toggleAnomalyType,
    selectFromMap,
    selectFromList,
    startAnalysis,
    releaseConfirmation,
  };
}

/**
 * 浏览器只访问本地代理。MCP token 留在服务端。
 *
 * @param path - /api/cloudmap 下的路径
 * @param body - JSON 请求体
 */
async function postCloudMap(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as { error?: unknown };
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : `云图请求失败: HTTP ${response.status}`;
    throw new Error(message);
  }
  return payload;
}

/**
 * @param prefix - prep 或 sel
 */
function createCloudMapId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`;
  return `${prefix}_${random}`;
}
