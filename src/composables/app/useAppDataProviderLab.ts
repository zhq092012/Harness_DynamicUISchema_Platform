import { computed, ref } from "vue";
import { satelliteInventory, satelliteOverview } from "@/data/mockData";
import {
  fetchDataServiceStatus,
  fetchDataSourceCatalog,
  refreshBusinessDataFromServer,
  type DataServiceStatus,
} from "@/data/dataServiceClient";

export function useAppDataProviderLab(options: { syncMockFormFromDataSources: () => void }) {
  const dataServiceStatus = ref<DataServiceStatus | null>(null);
  const dataRefreshBusy = ref(false);
  const dataRefreshError = ref("");
  const refreshedAt = ref<string | null>(null);
  const catalogOrigin = ref("");
  const catalogBusy = ref(false);
  const catalogError = ref("");

  const businessDataEffectPreview = computed(() => ({
    total: satelliteOverview.total,
    normal: satelliteOverview.normal,
    abnormal: satelliteOverview.abnormal,
    coverage: satelliteOverview.coverage,
    inventoryRows: satelliteInventory.rows.length,
    refreshedAt: refreshedAt.value ?? dataServiceStatus.value?.lastRefreshAt ?? null,
  }));

  async function loadDataServiceStatus(): Promise<void> {
    try {
      dataServiceStatus.value = await fetchDataServiceStatus();
    } catch (error) {
      dataRefreshError.value = error instanceof Error ? error.message : String(error);
    }
  }

  async function onRefreshBusinessData(): Promise<void> {
    if (dataRefreshBusy.value) return;
    dataRefreshBusy.value = true;
    dataRefreshError.value = "";
    try {
      const result = await refreshBusinessDataFromServer();
      refreshedAt.value = result.meta.refreshedAt;
      options.syncMockFormFromDataSources();
    } catch (error) {
      dataRefreshError.value = error instanceof Error ? error.message : String(error);
    } finally {
      dataRefreshBusy.value = false;
    }
  }

  async function onFetchDataCatalog(): Promise<void> {
    catalogBusy.value = true;
    catalogError.value = "";
    try {
      const result = await fetchDataSourceCatalog();
      catalogOrigin.value = result.catalogOrigin ?? "demo-static";
    } catch (error) {
      catalogOrigin.value = "";
      catalogError.value = error instanceof Error ? error.message : String(error);
    } finally {
      catalogBusy.value = false;
    }
  }

  return {
    dataServiceStatus, dataRefreshBusy, dataRefreshError,
    catalogOrigin, catalogBusy, catalogError, businessDataEffectPreview,
    loadDataServiceStatus, onFetchDataCatalog, onRefreshBusinessData,
  };
}
