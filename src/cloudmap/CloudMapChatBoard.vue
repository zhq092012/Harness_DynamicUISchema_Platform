<script setup lang="ts">
/**
 * 云图问答的流程图和地图。
 * 节点来自已发生的轮次。只有回答里的坐标才上图。
 */
import { computed, ref, watch } from "vue";
import CloudMapMapView from "@/cloudmap/CloudMapMapView.vue";
import { buildCloudMapChatGraph } from "@/cloudmap/cloudMapChatGraph";
import { readCoordinatePairs } from "@/cloudmap/cloudMapTurnAdapter";
import { cloudMapActiveTurnId, cloudMapTurns } from "@/cloudmap/cloudMapAgentSession";
import type { FeatureCollection } from "geojson";

const activeId = ref<string>("events");

/**
 * 计算问答节点。
 * 返回六个固定步骤及其状态。
 * 作用：复用现有阶段配色，不读取 MCP Workflow。
 */
const nodes = computed(() => buildCloudMapChatGraph(cloudMapTurns.value.map((turn) => ({
  turnId: turn.turnId,
  userMessage: turn.userMessage,
  assistantMessage: turn.assistantMessage,
  status: turn.status,
}))));

/**
 * 监听被还原的轮次。
 * 回调不返回清理函数。
 * 作用：点左侧记录后，流程图切到这一轮对应的步骤。
 */
watch(cloudMapActiveTurnId, (turnId) => {
  const node = nodes.value.find((item) => item.turnId === turnId);
  if (node) {
    activeId.value = node.id;
  }
});

/**
 * 计算回答中的坐标点。
 * 返回 GeoJSON。没有成对经纬度时为空。
 * 作用：地图不使用地名，也不混入夹具轨迹。
 */
const points = computed((): FeatureCollection => {
  const features = cloudMapTurns.value.flatMap((turn) => readCoordinatePairs(turn.assistantMessage).map((pair, index) => ({
    type: "Feature" as const,
    properties: { id: `${turn.turnId}_${index + 1}`, name: turn.userMessage, kind: "anomaly", marker: "event" },
    geometry: { type: "Point" as const, coordinates: [pair.longitude, pair.latitude] },
  })));
  return { type: "FeatureCollection", features };
});

const emptyTracks: FeatureCollection = { type: "FeatureCollection", features: [] };

</script>

<template>
  <section class="cm-board" aria-label="云图问答流程">
    <div class="cm-board__graph">
      <article
        v-for="node in nodes"
        :key="node.id"
        class="bench__node"
        :data-stage="node.paintStage"
        :data-status="node.status"
        :class="{ 'is-on': activeId === node.id }"
        @click="activeId = node.id"
      >
        <span><b class="bench__node-status" :data-status="node.status">{{ node.status }}</b></span>
        <strong>{{ node.label }}</strong>
      </article>
    </div>
    <CloudMapMapView
      v-if="points.features.length > 0"
      :points="points"
      :tracks="emptyTracks"
      :selected-ids="[]"
      :focus-center="null"
      :unmapped-count="0"
      :anomalies="[]"
      :focused-id="null"
    />
  </section>
</template>

<style scoped>
.cm-board {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  padding: 12px;
}
.cm-board__graph {
  display: flex;
  gap: 12px;
  overflow: hidden;
}
.bench__node {
  width: 140px;
  padding: 8px;
  border: 2px solid #cbd5e1;
  border-radius: 8px;
  cursor: pointer;
}
.bench__node[data-stage="SNAPSHOT"],
.bench__node[data-stage="INTENT_ANALYSIS"] {
  background: #ecfeff;
  border-color: #22d3ee;
}
.bench__node[data-stage="BLUE_PLAN"] {
  background: #eff6ff;
  border-color: #60a5fa;
}
.bench__node[data-stage="RED_PLAN"] {
  background: #fef2f2;
  border-color: #f87171;
}
.bench__node[data-stage="RISK_ASSESSMENT"] {
  background: #fefce8;
  border-color: #facc15;
}
.bench__node-status[data-status="SUCCEEDED"] { color: #16a34a; }
.bench__node-status[data-status="PENDING"] { color: #64748b; }
.bench__node-status[data-status="RUNNING"] { color: #ca8a04; }
.bench__node-status[data-status="FAILED"] { color: #dc2626; }
</style>
