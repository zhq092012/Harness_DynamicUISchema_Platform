<script setup lang="ts">
import { ElButton, ElTable, ElTableColumn, type TableInstance } from "element-plus";
import "element-plus/es/components/button/style/css";
import "element-plus/es/components/empty/style/css";
import "element-plus/es/components/table/style/css";
import "element-plus/es/components/table-column/style/css";
import { computed, nextTick, ref, watch } from "vue";

/**
 * 表格列定义。
 */
export interface DataTableColumn {
  /** 行对象中的字段名 */
  field: string;
  /** 列头展示文案 */
  label: string;
}

/**
 * 表格行数据。
 */
export type DataTableRow = Record<string, unknown>;

/**
 * DataTable 组件 Props。
 */
export interface DataTableProps {
  /** 表格标题 */
  title: string;
  /** 表格数据（仅 Props，不访问全局 DataSource） */
  data: DataTableRow[];
  /** 列配置 */
  columns: DataTableColumn[];
  /** 当前选中行的 rowKey 值，用于高亮 */
  selectedRowId?: string;
  /** 行唯一键字段名，默认 id */
  rowKey?: string;
  /** 从内嵌行数据读取的筛选字段 */
  filterField?: string;
  /** 空值表示显示全部行 */
  filterValue?: string | null;
}

const props = withDefaults(defineProps<DataTableProps>(), {
  rowKey: "id",
});

const emit = defineEmits<{
  /** 用户点击某一行时触发，载荷为完整行数据 */
  "row-click": [row: DataTableRow];
  /** 用户点击「清除筛选」时触发，无载荷 */
  "clear-filter": [];
}>();

/** 解析后的 rowKey 字段 */
const resolvedRowKey = computed(() => props.rowKey ?? "id");

/** 表格重绘 key：DataSource 就地更新时强制 el-table 刷新 */
const tableRenderKey = ref(0);

/** Element Plus 表格实例，用于同步 current-row */
const tableRef = ref<TableInstance | null>(null);

/**
 * 派生表格数据，读取每行字段以建立对 Mock 就地更新的响应。
 */
const tableData = computed(() =>
  props.data.filter((row) => {
    const { filterField, filterValue } = props;
    return !filterField || filterValue == null || filterValue === "" ||
      (Object.hasOwn(row, filterField) && String(row[filterField]) === filterValue);
  }).map((row) => ({ ...row })),
);

watch(
  () => props.data,
  () => {
    tableRenderKey.value += 1;
  },
  { deep: true },
);

/**
 * 为 el-table 提供行 class，高亮 selectedRowId 对应行。
 *
 * @param param - Element Plus 行参数
 */
function rowClassName({ row }: { row: DataTableRow }): string {
  const id = row[resolvedRowKey.value];
  if (props.selectedRowId === undefined || props.selectedRowId === "") {
    return "";
  }
  return String(id) === String(props.selectedRowId) ? "data-table__row--selected" : "";
}

/**
 * 行点击：仅向父组件 emit，不修改外部状态。
 *
 * @param row - 被点击的行
 */
function onRowClick(row: DataTableRow): void {
  emit("row-click", row);
}

/**
 * 把 selectedRowId 同步到 el-table 的 current-row。
 * highlight-current-row 不会随 Prop 变空自动消失。
 */
async function syncTableCurrentRow(): Promise<void> {
  await nextTick();
  const table = tableRef.value;
  if (!table) return;
  const selectedId = props.selectedRowId;
  if (selectedId === undefined || selectedId === null || selectedId === "") {
    table.setCurrentRow(undefined);
    return;
  }
  const row = tableData.value.find(
    (item) => String(item[resolvedRowKey.value]) === String(selectedId),
  );
  table.setCurrentRow(row);
}

watch(() => [props.selectedRowId, props.filterField, props.filterValue], () => {
  void syncTableCurrentRow();
});

watch(tableRenderKey, () => {
  void syncTableCurrentRow();
});

/** 清除筛选按钮：仅 emit */
function onClearFilterClick(): void {
  emit("clear-filter");
}
</script>

<template>
  <section class="data-table">
    <header class="data-table__header">
      <h3 class="data-table__title">{{ title }}</h3>
      <ElButton size="small" text type="primary" @click="onClearFilterClick">
        清除筛选
      </ElButton>
    </header>

    <ElTable
      ref="tableRef"
      :key="tableRenderKey"
      :data="tableData"
      :row-key="resolvedRowKey"
      :row-class-name="rowClassName"
      empty-text="暂无数据"
      highlight-current-row
      class="data-table__el"
      @row-click="onRowClick"
    >
      <ElTableColumn
        v-for="column in columns"
        :key="column.field"
        :prop="column.field"
        :label="column.label"
        min-width="120"
        show-overflow-tooltip
      />
    </ElTable>
  </section>
</template>

<style scoped>
.data-table {
  width: 100%;
  min-width: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
}

.data-table__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.data-table__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.data-table__el :deep(.data-table__row--selected > td),
.data-table__el :deep(.el-table__body tr.current-row > td.el-table__cell) {
  background-color: var(--color-primary-subtle) !important;
  color: var(--color-text-primary);
}

.data-table__el :deep(.el-table__row) {
  cursor: pointer;
}
</style>
