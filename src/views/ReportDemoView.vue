<script setup lang="ts">
import { computed, ref } from "vue";
import { notifyDataSourcesChanged } from "@/data/dataSources";
import { satelliteOverview } from "@/data/mockData";
import {
  SATELLITE_OPERATIONS_REPORT,
  SATELLITE_OPERATIONS_REPORT_JSON,
} from "@/examples/reports/satelliteOperationsReport";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import { parseReportDocument } from "@/schema/reportValidator";

const props = withDefaults(
  defineProps<{
    /** Agent 或外部传入的报告 JSON；缺省使用内置示例 */
    documentJson?: string | null;
    /** 是否来自 Agent 生成（影响工具栏文案） */
    fromAgent?: boolean;
  }>(),
  {
    documentJson: null,
    fromAgent: false,
  },
);

const emit = defineEmits<{
  /** 返回 Harness 建站主界面 */
  back: [];
}>();

const resolvedJson = computed(() => {
  if (props.fromAgent) {
    return props.documentJson?.trim() ?? "";
  }
  return props.documentJson?.trim() || SATELLITE_OPERATIONS_REPORT_JSON;
});

/** 解析结果 */
const parseResult = computed(() => {
  if (props.fromAgent && !resolvedJson.value) {
    return { success: false as const, errors: ["Agent 未返回 ReportDocument"] };
  }
  return parseReportDocument(resolvedJson.value);
});

const loadError = computed(() =>
  parseResult.value.success ? "" : parseResult.value.errors.join("；"),
);

/** 已通过校验的报告文档 */
const reportDocument = computed(() => {
  if (parseResult.value.success) {
    return parseResult.value.data;
  }
  if (props.fromAgent) {
    return null;
  }
  return SATELLITE_OPERATIONS_REPORT;
});

const statusMessage = ref(
  props.fromAgent
    ? parseResult.value.success
      ? "Harness Agent 已生成业务报告（Report Schema v1.0）"
      : `Agent 报告校验失败：${loadError.value}`
    : parseResult.value.success
      ? "已加载《卫星运行情况报告》示例（Report Schema v1.0）"
      : "示例报告校验失败，已回退到内存对象",
);

/**
 * 轻量刷新绑定：修改概览指标后通知 BindingEngine。
 */
function onRefreshMockOverview(): void {
  satelliteOverview.total = satelliteOverview.total;
  notifyDataSourcesChanged();
  statusMessage.value = `Mock 已刷新 · 卫星总数 ${satelliteOverview.total}`;
}
</script>

<template>
  <div class="report-demo">
    <header class="report-demo__toolbar">
      <div class="report-demo__toolbar-left">
        <button type="button" class="report-demo__btn" @click="emit('back')">
          ← 返回 Harness 建站
        </button>
        <h1 class="report-demo__heading">
          {{ props.fromAgent ? "业务报告 · Agent 生成" : "业务报告 · 演示" }}
        </h1>
      </div>
      <div class="report-demo__toolbar-right">
        <button type="button" class="report-demo__btn report-demo__btn--primary" @click="onRefreshMockOverview">
          刷新 Mock 绑定
        </button>
      </div>
    </header>

    <p class="report-demo__status">{{ statusMessage }}</p>
    <p v-if="loadError && (fromAgent || !parseResult.success)" class="report-demo__err">{{ loadError }}</p>

    <ReportRenderer v-if="reportDocument" :document="reportDocument" />
  </div>
</template>

<style scoped>
.report-demo {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  background: #f5f6f8;
}
.report-demo__toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  padding: 0.75rem 1rem;
  background: #fff;
  border-bottom: 1px solid #e0e0e0;
}
.report-demo__toolbar-left {
  display: flex;
  align-items: center;
  gap: 1rem;
}
.report-demo__heading {
  margin: 0;
  font-size: 1.1rem;
}
.report-demo__btn {
  cursor: pointer;
  padding: 0.35rem 0.75rem;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #f8f8f8;
}
.report-demo__btn--primary {
  background: #e8f0fe;
  border-color: #6b8fc7;
}
.report-demo__status {
  margin: 0.75rem 1rem 0;
  color: #444;
}
.report-demo__err {
  margin: 0.5rem 1rem;
  color: #b00020;
}
</style>