<script setup lang="ts">
/**
 * 云图准备态工作区。
 * 进入云图模式后挂载，离开时如果父级用 v-show 则保留查询和选择。
 */
import { onMounted, ref } from "vue";
import CloudMapChatBoard from "@/cloudmap/CloudMapChatBoard.vue";
import CloudMapAnomalyList from "@/cloudmap/CloudMapAnomalyList.vue";
import CloudMapMapView from "@/cloudmap/CloudMapMapView.vue";
import CloudMapQueryPanel from "@/cloudmap/CloudMapQueryPanel.vue";
import CloudMapSelectedList from "@/cloudmap/CloudMapSelectedList.vue";
import CloudMapWorkflowPanel from "@/cloudmap/CloudMapWorkflowPanel.vue";
import { useCloudMapPreparation } from "@/cloudmap/useCloudMapPreparation";

/** 准备查询和分析工作台是两种页面，不把查询表单留在分析图上。 */
const analysis = ref(false);

const {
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
  confirmMessage,
  mapCollections,
  focusCenter,
  loadScenario,
  queryAnomalies,
  toggleAnomalyType,
  selectFromMap,
  selectFromList,
  startAnalysis,
  releaseConfirmation,
} = useCloudMapPreparation();

onMounted(() => {
  void loadScenario();
});
</script>

<template>
  <div class="cloudmap-workspace">
    <CloudMapChatBoard />
    <CloudMapSelectedList
      :selected-ids="selectedAnomalyIds"
      :anomalies="anomalies"
      :frozen="handoff !== null"
      @remove="selectFromList"
    />
    <div v-show="!analysis" class="cloudmap-workspace__main">
      <div class="cloudmap-workspace__side">
        <CloudMapQueryPanel
          :scenario="scenario"
          :scenario-status="scenarioStatus"
          :scenario-error="scenarioError"
          :form="queryForm"
          :query-status="queryStatus"
          :query-error="queryError"
          @load-scenario="loadScenario"
          @search="queryAnomalies"
          @toggle-type="toggleAnomalyType"
        />
        <CloudMapAnomalyList
          :items="anomalies"
          :status="queryStatus"
          :total="queryContext?.total ?? null"
          :selected-ids="selectedAnomalyIds"
          :focused-id="focusedAnomalyId"
          @toggle="selectFromList"
        />
      </div>
      <CloudMapMapView
        v-if="!analysis"
        class="cloudmap-workspace__map"
        :points="mapCollections.points"
        :tracks="mapCollections.tracks"
        :selected-ids="selectedAnomalyIds"
        :focus-center="focusCenter"
        :unmapped-count="mapCollections.unmappedIds.length"
        :anomalies="anomalies"
        :focused-id="focusedAnomalyId"
        @select-anomaly="selectFromMap"
      />
    </div>
    <CloudMapWorkflowPanel
      v-if="analysis"
      class="cloudmap-workspace__flow"
      :handoff="handoff"
      :focused-anomaly-id="focusedAnomalyId"
      :anomalies="anomalies"
      @back="analysis = false"
      @focus-anomaly="focusedAnomalyId = $event"
    >
      <template #map>
        <CloudMapMapView
          :points="mapCollections.points"
          :tracks="mapCollections.tracks"
          :selected-ids="selectedAnomalyIds"
          :focus-center="focusCenter"
          :unmapped-count="mapCollections.unmappedIds.length"
          :anomalies="anomalies"
          :focused-id="focusedAnomalyId"
          @select-anomaly="selectFromMap"
        />
      </template>
    </CloudMapWorkflowPanel>
    <footer v-show="!analysis" class="cloudmap-workspace__bar">
      <p>
        <template v-if="handoff">
          已确认 {{ handoff.selectedAnomalyIds.length }} 条，快照
          {{ handoff.querySnapshotId }}。下一阶段
          {{ handoff.nextTool }} 尚未执行。
        </template>
        <template v-else>选择异常后开始分析。未选择时不能进入下一阶段。</template>
      </p>
      <p v-if="confirmMessage">{{ confirmMessage }}</p>
      <div>
        <button
          type="button"
          class="cloudmap-workspace__start"
          :disabled="selectedAnomalyIds.length === 0 || handoff !== null"
          @click="startAnalysis"
        >
          开始分析
        </button>
        <button v-if="handoff" type="button" class="cloudmap-workspace__start" @click="analysis = true">
          进入分析
        </button>
        <button v-if="handoff" type="button" @click="releaseConfirmation">
          解除确认
        </button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.cloudmap-workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--color-page);
  color: var(--color-text-primary);
}
.cloudmap-workspace__main {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 8px;
  padding: 8px;
  overflow: hidden;
}
.cloudmap-workspace__side {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-x: hidden;
  overflow-y: auto;
}
.cloudmap-workspace__side > * {
  flex-shrink: 0;
}
.cloudmap-workspace__stage {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cloudmap-workspace__map {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
.cloudmap-workspace__flow {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.cloudmap-workspace__bar {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  background: var(--color-surface-raised);
  border-top: 1px solid var(--color-border);
}
.cloudmap-workspace__bar p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: 13px;
}
.cloudmap-workspace__bar button {
  border: 1px solid var(--color-border-strong);
  background: transparent;
  color: var(--color-text-primary);
  border-radius: 4px;
  padding: 8px 14px;
  cursor: pointer;
}
.cloudmap-workspace__start {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
}
.cloudmap-workspace__start:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
@media (max-width: 960px) {
  .cloudmap-workspace__main {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 1.2fr) minmax(220px, 0.8fr);
  }
}
</style>
