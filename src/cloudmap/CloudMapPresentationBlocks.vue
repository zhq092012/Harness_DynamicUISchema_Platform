<script setup lang="ts">
import { reactive } from "vue";
import BarChart from "@/components/BarChart.vue";
import DataTable from "@/components/DataTable.vue";
import GraphView from "@/components/GraphView.vue";
import LineChart from "@/components/LineChart.vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import type { CloudMapBlock, CloudMapPresentation } from "../../shared/cloudMapPresentation";

defineProps<{ presentation: CloudMapPresentation }>();
defineEmits<{ entity: [blockId: string, entityRef: string] }>();

const pageSize = 15;
const pages = reactive(new Map<string, number>());
const graphData = (data: Extract<CloudMapBlock, { type: "graph" }>["data"]) => ({
  nodes: data.nodes.map(node => ({ ...node, data: { entityRef: node.entityRef } })),
  edges: data.edges.map(edge => ({
    ...edge,
    label: edge.inferred ? `${edge.type}（推断）` : edge.type,
    data: { sourceRefs: edge.sourceRefs },
  })),
});
const lineRows = (data: Extract<CloudMapBlock, { type: "chart" }>["data"]) =>
  data.categories.map((category, index) => ({
    category,
    ...Object.fromEntries(data.series.map((series, seriesIndex) => [`value${seriesIndex}`, series.values[index]])),
  }));
</script>

<template>
  <div class="presentation">
    <section v-for="block in presentation.blocks" :key="block.id">
      <template v-if="block.type === 'markdown'">
        <h5 v-if="block.title">{{ block.title }}</h5>
        <CloudMapSdkMarkdown :source="block.data.text" />
      </template>
      <template v-else-if="block.type === 'table'">
        <DataTable :title="block.title ?? '数据表'"
          :columns="block.data.columns.map(column => ({ field: column.key, label: column.label }))"
          :data="block.data.rows.slice((pages.get(block.id) ?? 0) * pageSize, ((pages.get(block.id) ?? 0) + 1) * pageSize)" />
        <div v-if="block.data.rows.length > pageSize" class="presentation__pages">
          <button type="button" :disabled="!pages.get(block.id)"
            @click="pages.set(block.id, (pages.get(block.id) ?? 0) - 1)">上一页</button>
          <span>{{ (pages.get(block.id) ?? 0) + 1 }} / {{ Math.ceil(block.data.rows.length / pageSize) }}</span>
          <button type="button" :disabled="((pages.get(block.id) ?? 0) + 1) * pageSize >= block.data.rows.length"
            @click="pages.set(block.id, (pages.get(block.id) ?? 0) + 1)">下一页</button>
        </div>
      </template>
      <template v-else-if="block.type === 'chart'">
        <p v-if="!block.data.categories.length">{{ block.title ?? '图表' }}暂无数据。</p>
        <LineChart v-else-if="block.data.kind === 'line'" :title="block.title ?? '折线图'"
          :data="lineRows(block.data)" x-field="category" :height="270"
          :series="block.data.series.map((series, index) => ({ name: series.name, field: `value${index}` }))" />
        <template v-else>
          <BarChart v-for="(series, index) in block.data.series" :key="index"
            :title="block.title ? (block.data.series.length > 1 ? `${block.title} · ${series.name}` : block.title) : series.name"
            :data="block.data.categories.map((category, index) => ({ category, value: series.values[index] }))"
            category-field="category" value-field="value" />
        </template>
      </template>
      <GraphView v-else :title="block.title ?? '业务关系图谱'" :height="320" :data="graphData(block.data)"
        @node-click="event => {
          const entityRef = event.data.entityRef;
          if (typeof entityRef === 'string') $emit('entity', block.id, entityRef);
        }" />
    </section>
    <p v-if="presentation.rejected" role="status">{{ presentation.rejected }} 项结构化结果格式无效。</p>
  </div>
</template>

<style scoped>
.presentation { display: grid; gap: 8px; min-width: 0; }
.presentation section { min-width: 0; }
.presentation__pages { display: flex; justify-content: center; align-items: center; gap: 8px; }
</style>
