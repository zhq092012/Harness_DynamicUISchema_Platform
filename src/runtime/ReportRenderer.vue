<script setup lang="ts">
/**
 * 报告渲染器。
 */
import { computed } from "vue";
import CloudMapSdkMarkdown from "@/cloudmap/CloudMapSdkMarkdown.vue";
import SchemaComponentInstance from "@/runtime/SchemaComponentInstance.vue";
import { LEGACY_DEFAULT_PAGE_COLUMNS } from "@/runtime/layoutEngine";
import type {
  ReportBlock,// 报告块
  ReportDocument,// 报告文档
  ReportMetricItem,// 报告指标项
} from "@/schema/reportSchema";

/** 报告渲染器属性类型 */
const props = defineProps<{
  /** 已通过 parseReportDocument 校验的报告 */
  document: ReportDocument;
}>();
/** 报告元数据 */
const metadata = computed(() => props.document.metadata);

/** 可选的元数据行 */
const optionalMetaRows = computed(() => {
  const rows: { label: string; value: string }[] = [];
  const meta = metadata.value;
  if (meta.reportNo) rows.push({ label: "报告编号", value: meta.reportNo });
  if (meta.reportDate) rows.push({ label: "报告日期", value: meta.reportDate });
  if (meta.author) rows.push({ label: "作者", value: meta.author });
  if (meta.organization) rows.push({ label: "单位", value: meta.organization });
  if (meta.subject) rows.push({ label: "主题", value: meta.subject });
  if (meta.tags?.length) rows.push({ label: "标签", value: meta.tags.join(" · ") });
  return rows;
});

/**
 * metric-group 单条展示值格式化。
 *
 * @param item - 指标项
 */
/** 报告内指标类栅格列数（与页面 Schema 默认一致，避免末行单卡拉满全宽） */
const reportMetricGridColumns = LEGACY_DEFAULT_PAGE_COLUMNS;

/**
 * 嵌入组件块容器 class：metric-card 等窄组件不占整行。
 *
 * @param block - 报告块
 */
function reportComponentBlockClass(block: ReportBlock): Record<string, boolean> {
  if (block.type !== "component") {
    return {};
  }
  return {
    "report-renderer__component--metric-slot": block.component.type === "metric-card",
  };
}

function formatMetricValue(item: ReportMetricItem): string {
  if (item.value === null) {
    return "数据缺失";
  }
  const base = String(item.value);
  return item.unit ? `${base} ${item.unit}` : base;
}

/**
 * callout tone → CSS 修饰类。
 *
 * @param block - callout 块
 */
function calloutClass(block: Extract<ReportBlock, { type: "callout" }>): string {
  return `report-renderer__callout--${block.tone}`;
}

/**
 * metric status → CSS 修饰类。
 *
 * @param status - 状态枚举
 */
function metricStatusClass(status?: string): string {
  if (!status) return "";
  return `report-renderer__metric--${status}`;
}
</script>

<template>
  <article class="report-renderer" :aria-labelledby="`report-title-${metadata.id}`">
    <header class="report-renderer__header">
      <p v-if="metadata.reportNo" class="report-renderer__report-no">{{ metadata.reportNo }}</p>
      <h1 :id="`report-title-${metadata.id}`" class="report-renderer__title">
        {{ metadata.title }}
      </h1>
      <p v-if="metadata.subtitle" class="report-renderer__subtitle">{{ metadata.subtitle }}</p>
      <dl v-if="optionalMetaRows.length" class="report-renderer__meta-grid">
        <template v-for="row in optionalMetaRows" :key="row.label">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </template>
      </dl>
    </header>

    <section v-if="document.summary" class="report-renderer__summary" aria-labelledby="report-summary-heading">
      <h2 id="report-summary-heading" class="report-renderer__summary-title">
        {{ document.summary.title || "执行摘要" }}
      </h2>
      <p v-if="document.summary.content" class="report-renderer__paragraph">
        {{ document.summary.content }}
      </p>
      <div v-if="document.summary.keyFindings?.length" class="report-renderer__findings">
        <h3 class="report-renderer__findings-title">关键发现</h3>
        <ul class="report-renderer__list">
          <li v-for="(item, index) in document.summary.keyFindings" :key="index">
            {{ item }}
          </li>
        </ul>
      </div>
      <p v-if="document.summary.conclusion" class="report-renderer__conclusion">
        <strong>结论：</strong>{{ document.summary.conclusion }}
      </p>
    </section>

    <section v-for="section in document.sections" :key="section.id" class="report-renderer__section"
      :aria-labelledby="`section-${section.id}`">
      <h2 :id="`section-${section.id}`" class="report-renderer__section-title">
        {{ section.title }}
      </h2>
      <p v-if="section.description" class="report-renderer__section-desc">
        {{ section.description }}
      </p>

      <div class="report-renderer__blocks">
        <template v-for="block in section.blocks" :key="block.id">
          <CloudMapSdkMarkdown v-if="block.type === 'paragraph' && /-sdk-[a-z-]+$/i.test(block.id)"
            :source="block.content" />
          <p v-else-if="block.type === 'paragraph'" class="report-renderer__paragraph">
            {{ block.content }}
          </p>

          <component :is="block.ordered ? 'ol' : 'ul'" v-else-if="block.type === 'list'" class="report-renderer__list">
            <li v-for="(item, index) in block.items" :key="`${block.id}-${index}`">
              {{ item }}
            </li>
          </component>

          <div v-else-if="block.type === 'table'" class="report-renderer__table-wrap">
            <table class="report-renderer__table">
              <caption>{{ block.caption }}</caption>
              <thead><tr><th v-for="(header, i) in block.headers" :key="i" scope="col">{{ header }}</th></tr></thead>
              <tbody>
                <tr v-for="(row, i) in block.rows" :key="i">
                  <td v-for="(cell, column) in row" :key="column">{{ cell }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <aside v-else-if="block.type === 'callout'" class="report-renderer__callout" :class="calloutClass(block)"
            role="note">
            <h3 v-if="block.title" class="report-renderer__callout-title">
              {{ block.title }}
            </h3>
            <p class="report-renderer__callout-body">{{ block.content }}</p>
          </aside>

          <div v-else-if="block.type === 'metric-group'" class="report-renderer__metric-group">
            <h3 v-if="block.title" class="report-renderer__metric-group-title">
              {{ block.title }}
            </h3>
            <dl class="report-renderer__metric-grid">
              <div v-for="(item, index) in block.items" :key="`${block.id}-metric-${index}`"
                class="report-renderer__metric" :class="metricStatusClass(item.status)">
                <dt class="report-renderer__metric-label">{{ item.label }}</dt>
                <dd class="report-renderer__metric-value">{{ formatMetricValue(item) }}</dd>
                <p v-if="item.description" class="report-renderer__metric-desc">
                  {{ item.description }}
                </p>
              </div>
            </dl>
          </div>

          <div
            v-else-if="block.type === 'component'"
            class="report-renderer__component"
            :class="reportComponentBlockClass(block)"
          >
            <!-- 渲染 Schema 组件 -->
            <SchemaComponentInstance :instance="block.component" />
          </div>

          <hr v-else-if="block.type === 'divider'" class="report-renderer__divider" />
        </template>
      </div>
    </section>

    <footer class="report-renderer__footer">
      <span>报告协议 v{{ document.version }}</span>
      <span>类型：{{ document.type }}</span>
      <span v-if="metadata.id">ID：{{ metadata.id }}</span>
    </footer>
  </article>
</template>

<style scoped>
.report-renderer__table-wrap { overflow-x: auto; }
.report-renderer__table { width: 100%; border-collapse: collapse; font-size: 0.92em; }
.report-renderer__table caption { text-align: left; font-weight: 650; padding: 0.5rem 0; }
.report-renderer__table :is(th, td) {
  border: 1px solid var(--color-border);
  padding: 0.45rem 0.6rem;
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}
.report-renderer__table th { background: var(--color-surface-muted); }
.report-renderer {
  max-width: 1080px;
  margin: 0 auto;
  padding: var(--space-6) 28px var(--space-8);
  background: var(--color-surface);
  color: var(--color-text-primary);
  font-size: 14px;
  line-height: 1.65;
  box-sizing: border-box;
}

.report-renderer__header {
  margin-bottom: 28px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--color-border);
}

.report-renderer__report-no {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--color-text-muted);
  letter-spacing: 0.02em;
}

.report-renderer__title {
  margin: 0 0 8px;
  font-size: 28px;
  font-weight: 600;
  line-height: 1.35;
}

.report-renderer__subtitle {
  margin: 0 0 16px;
  font-size: 16px;
  color: var(--color-text-secondary);
}

.report-renderer__meta-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 16px;
  margin: 0;
  font-size: 13px;
}

.report-renderer__meta-grid dt {
  margin: 0;
  color: var(--color-text-muted);
}

.report-renderer__meta-grid dd {
  margin: 0;
}

.report-renderer__summary {
  margin-bottom: 32px;
  padding: 20px 22px;
  border-radius: var(--radius-lg);
  background: var(--color-surface-muted);
  border: 1px solid var(--color-border);
}

.report-renderer__summary-title {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}

.report-renderer__findings-title {
  margin: 16px 0 8px;
  font-size: 15px;
  font-weight: 600;
}

.report-renderer__conclusion {
  margin: 16px 0 0;
}

.report-renderer__section {
  margin-bottom: 36px;
}

.report-renderer__section-title {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}

.report-renderer__section-desc {
  margin: 0 0 16px;
  color: var(--color-text-secondary);
  font-size: 13px;
}

.report-renderer__blocks {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.report-renderer__paragraph {
  margin: 0;
  text-align: justify;
}

.report-renderer__list {
  margin: 0;
  padding-left: 22px;
}

.report-renderer__list li+li {
  margin-top: 4px;
}

.report-renderer__callout {
  margin: 0;
  padding: 12px 14px 12px 16px;
  border-radius: var(--radius-md);
  border-left: 4px solid var(--color-info);
  background: var(--color-info-surface);
  color: var(--color-text-primary);
}

.report-renderer__callout--success {
  border-left-color: var(--color-success);
  background: var(--color-success-surface);
}

.report-renderer__callout--warning {
  border-left-color: var(--color-warning);
  background: var(--color-warning-surface);
}

.report-renderer__callout--danger {
  border-left-color: var(--color-danger);
  background: var(--color-danger-surface);
}

.report-renderer__callout--info {
  border-left-color: var(--color-info);
  background: var(--color-info-surface);
}

.report-renderer__callout-title {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
}

.report-renderer__callout-body {
  margin: 0;
}

.report-renderer__metric-group-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}

.report-renderer__metric-grid {
  display: grid;
  grid-template-columns: repeat(v-bind(reportMetricGridColumns), minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}

.report-renderer__metric {
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
}

.report-renderer__metric--success {
  border-color: var(--color-success);
  background: var(--color-success-surface);
}

.report-renderer__metric--warning {
  border-color: var(--color-warning);
  background: var(--color-warning-surface);
}

.report-renderer__metric--danger {
  border-color: var(--color-danger);
  background: var(--color-danger-surface);
}

.report-renderer__metric-label {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-muted);
}

.report-renderer__metric-value {
  margin: 4px 0 0;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.2;
}

.report-renderer__metric-desc {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.report-renderer__component {
  width: 100%;
  min-width: 0;
}

.report-renderer__component--metric-slot {
  display: grid;
  grid-template-columns: repeat(v-bind(reportMetricGridColumns), minmax(0, 1fr));
  gap: 12px;
}

.report-renderer__component--metric-slot > .schema-component-instance {
  grid-column: span 1;
  min-width: 0;
}

.report-renderer__divider {
  margin: 4px 0;
  border: none;
  border-top: 1px solid var(--color-border);
}

.report-renderer__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid var(--color-border);
  font-size: 12px;
  color: var(--color-text-muted);
}
</style>
