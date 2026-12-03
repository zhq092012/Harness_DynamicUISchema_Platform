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

const resolvedJson = computed(
  () => props.documentJson?.trim() || SATELLITE_OPERATIONS_REPORT_JSON,
);

/** 解析结果 */
const parseResult = computed(() => parseReportDocument(resolvedJson.value));

const loadError = computed(() =>
  parseResult.value.success ? "" : parseResult.value.errors.join("；"),
);

/** 已通过校验的报告文档 */
const reportDocument = computed(() =>
  parseResult.value.success ? parseResult.value.data : SATELLITE_OPERATIONS_REPORT,
);

const statusMessage = ref(
  props.fromAgent
    ? "Harness Agent 已生成业务报告（Report Schema v1.0）"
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

    <p v-if="loadError" class="report-demo__error" role="alert">{{ loadError }}</p>
    <p v-else class="report-demo__status" role="status">{{ statusMessage }}</p>

    <div class="report-demo__canvas">
      <ReportRenderer :document="reportDocument" />
    </div>
  </div>
</template>

<style scoped>
.report-demo {
  min-height: 100vh;
  background: #f5f5f5;
  box-sizing: border-box;
}

.report-demo__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  background: #fff;
  border-bottom: 1px solid #e8e8e8;
  position: sticky;
  top: 0;
  z-index: 10;
}

.report-demo__toolbar-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.report-demo__heading {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.report-demo__toolbar-right {
  display: flex;
  gap: 8px;
}

.report-demo__btn {
  font-size: 13px;
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid #d9d9d9;
  background: #fff;
  cursor: pointer;
}

.report-demo__btn:hover {
  border-color: #1677ff;
  color: #1677ff;
}

.report-demo__btn--primary {
  background: #1677ff;
  border-color: #1677ff;
  color: #fff;
}

.report-demo__btn--primary:hover {
  background: #4096ff;
  border-color: #4096ff;
  color: #fff;
}

.report-demo__status,
.report-demo__error {
  margin: 0;
  padding: 8px 20px;
  font-size: 13px;
}

.report-demo__error {
  color: #cf1322;
  background: #fff2f0;
}

.report-demo__status {
  color: rgba(0, 0, 0, 0.55);
  background: #fafafa;
}

.report-demo__canvas {
  padding: 16px 20px 40px;
}
</style>