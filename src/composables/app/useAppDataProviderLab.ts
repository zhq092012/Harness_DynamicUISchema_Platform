/**
 * 数据源提供者实验室：Mock/MCP 切换、Registry 刷新、MCP tools/list、catalog
 */
import { computed, ref } from "vue";
import {
  satelliteInventory,
  satelliteOverview,
} from "@/data/mockData";
import {
  fetchDataServiceStatus,
  fetchDataSourceCatalog,
  fetchMcpToolNames,
  mergeDataServiceStatus,
  refreshBusinessDataFromServer,
  setDataProviderSelection,
  type DataRegistryResponse,
  type DataServiceStatus,
} from "@/data/dataServiceClient";

/** `useAppDataProviderLab` 入参 */
export interface UseAppDataProviderLabOptions {
  /**
   * Registry 刷新成功后，将 Mock 面板表单与 DataSource Store 对齐。
   */
  syncMockFormFromDataSources: () => void;
}

/**
 * Mock/MCP 数据源联调：Provider 切换、Registry 刷新、MCP tools/list 与 catalog 探测。
 * 供 App 右侧 Mock 面板与启动时数据预热使用。
 */
export function useAppDataProviderLab(options: UseAppDataProviderLabOptions) {
  const dataServiceStatus = ref<DataServiceStatus | null>(null);
  const dataRefreshBusy = ref(false);
  const dataRefreshError = ref("");
  const lastDataRefreshMeta = ref<DataRegistryResponse["meta"] | null>(null);
  const providerSwitchBusy = ref(false);
  const providerSwitchMessage = ref("");
  const runtimeProviderSwitchSupported = ref(false);
  const mcpToolNames = ref<string[]>([]);
  const mcpToolsBusy = ref(false);
  const mcpToolsError = ref("");
  const catalogOrigin = ref("");
  const catalogBusy = ref(false);
  const catalogError = ref("");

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
   * 将 Provider 切换 API 的响应写入状态，使 Mock/MCP 按钮立即高亮。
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
   * 计算切换 Provider 后用于验收的业务指标快照。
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

  function isConfiguredProviderActive(kind: "mock" | "mcp"): boolean {
    return configuredDataProvider.value === kind;
  }

  function isEffectiveProviderActive(kind: "mock" | "mcp"): boolean {
    return lastEffectiveDataProvider.value === kind;
  }

  /**
   * 在 Mock 面板中切换业务 Provider，并自动刷新 Registry。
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

  /** 清除进程内 Provider 覆盖，恢复仅跟随环境变量 DATA_PROVIDER。 */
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

  /** 拉取 MCP tools/list（仅 DATA_PROVIDER=mcp 时有效）。 */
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

  /** 拉取 DataSource 契约（MCP 或 demo 静态回退）。 */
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

  /** 从服务端 Provider 刷新业务 DataSource（不触发 Agent / 不改变 Schema）。 */
  async function onRefreshBusinessData(): Promise<void> {
    dataRefreshBusy.value = true;
    dataRefreshError.value = "";
    try {
      const result = await refreshBusinessDataFromServer();
      lastDataRefreshMeta.value = result.meta;
      if (result.meta.degraded) {
        dataRefreshError.value = result.meta.message ?? "MCP 已显式降级为 Mock";
      }
      options.syncMockFormFromDataSources();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      dataRefreshError.value = message;
    } finally {
      dataRefreshBusy.value = false;
      await loadDataServiceStatus();
    }
  }

  return {
    dataServiceStatus,
    dataRefreshBusy,
    dataRefreshError,
    lastDataRefreshMeta,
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
  };
}

export type AppDataProviderLab = ReturnType<typeof useAppDataProviderLab>;