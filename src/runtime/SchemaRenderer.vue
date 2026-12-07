<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from "vue";
import { dataSourceBindRevision } from "@/data/dataSources";
import { traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { buildSchemaEventListeners } from "@/runtime/EventEngine";
import { mergeBoundProps } from "@/runtime/BindingEngine";
import { resolveSchemaLayout } from "@/runtime/layoutEngine";
import { resolveComponent } from "@/registry";
import type { UISchema } from "@/schema/uiSchema";

/**
 * SchemaRenderer：ComponentRegistry 动态挂载 + Layout Resolver + BindingEngine + EventEngine。
 */

const props = defineProps<{
  /** 已通过 Zod 校验的 UI Schema */
  schema: UISchema;
}>();

/** 预览区栅格容器，用于 ResizeObserver 读取宽度（不依赖 window） */
const gridRef = ref<HTMLElement | null>(null);
/** 容器内容宽度（px）；0 表示尚未测量 */
const containerWidthPx = shallowRef(0);
let resizeObserver: ResizeObserver | undefined;

onMounted(() => {
  const el = gridRef.value;
  if (!el || typeof ResizeObserver === "undefined") {
    containerWidthPx.value = el?.clientWidth ?? 0;
    return;
  }
  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const nextWidth = Math.round(entry.contentRect.width);
    if (nextWidth !== containerWidthPx.value) {
      containerWidthPx.value = nextWidth;
    }
  });
  resizeObserver.observe(el);
  containerWidthPx.value = Math.round(el.clientWidth);
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = undefined;
});

/**
 * 计算当前 Schema 的布局模型与组件绑定列表。
 * 监听 dataSourceBindRevision 以保持 Mock 数据源变更后 BindingEngine 重算。
 */
const renderBundle = computed(() => {
  const revision = dataSourceBindRevision.value;
  void revision;
  const width =
    containerWidthPx.value > 0 ? containerWidthPx.value : undefined;
  const resolvedLayout = resolveSchemaLayout(props.schema, width);

  const items = props.schema.components.map((instance) => {
    const registration = resolveComponent(instance.type);
    const bound = mergeBoundProps(
      instance.type,
      instance.props,
      instance.bindings,
    );
    if (instance.type === "map-2d" && revision > 0) {
      traceMapMockPipeline(3, "SchemaRenderer renderedList 重算", {
        revision,
        componentId: instance.id,
        bindingErrors: bound.errors.length,
        hasGeojson: "geojson" in bound.props,
      });
    }
    const boundProps = { ...bound.props };
    if (
      boundProps.selectedCategory === null ||
      boundProps.selectedCategory === ""
    ) {
      delete boundProps.selectedCategory;
    }
    if (
      boundProps.selectedRowId === null ||
      boundProps.selectedRowId === ""
    ) {
      delete boundProps.selectedRowId;
    }

    const layoutItem = resolvedLayout.itemsById[instance.id];

    return {
      instance,
      registration,
      boundProps,
      bindingErrors: bound.errors,
      eventListeners: buildSchemaEventListeners(props.schema, instance.id),
      layoutStyle: layoutItem?.style ?? {},
      layoutErrors: layoutItem?.layoutErrors ?? [],
      layoutWarnings: layoutItem?.layoutWarnings ?? [],
    };
  });

  return {
    pageStyle: {
      display: "grid",
      gridTemplateColumns: resolvedLayout.page.gridTemplateColumns,
      gap: resolvedLayout.page.gapCss,
    },
    pageErrors: resolvedLayout.pageErrors,
    items,
  };
});
</script>

<template>
  <div class="schema-renderer">
    <h2 class="schema-renderer__title">{{ schema.title }}</h2>
    <p class="schema-renderer__meta">Schema v{{ schema.version }}</p>

  <!-- 页面级布局配置错误：展示横幅，仍渲染各组件 -->
    <div
      v-if="renderBundle.pageErrors.length > 0"
      class="schema-renderer__error schema-renderer__error--page"
      role="alert"
    >
      <strong>页面布局配置错误</strong>
      <ul class="schema-renderer__error-list">
        <li v-for="(msg, idx) in renderBundle.pageErrors" :key="`page-${idx}`">{{ msg }}</li>
      </ul>
    </div>

  <!-- 组件栅格：宽度由父级预览区决定，供 Layout Resolver 断点计算 -->
    <div
      ref="gridRef"
      class="schema-renderer__grid"
      role="list"
      :style="renderBundle.pageStyle"
    >
      <template
        v-for="{
          instance,
          registration,
          boundProps,
          bindingErrors,
          eventListeners,
          layoutStyle,
          layoutErrors,
          layoutWarnings,
        } in renderBundle.items"
        :key="instance.id"
      >
        <div
          class="schema-renderer__item"
          role="listitem"
          :style="layoutStyle"
        >
          <div
            v-if="layoutErrors.length > 0 || layoutWarnings.length > 0"
            class="schema-renderer__layout-hint"
            :class="{ 'schema-renderer__layout-hint--error': layoutErrors.length > 0 }"
            role="status"
          >
            <template v-if="layoutErrors.length > 0">
              <strong>布局错误</strong>
              <ul class="schema-renderer__error-list">
                <li v-for="(msg, idx) in layoutErrors" :key="`le-${idx}`">{{ msg }}</li>
              </ul>
            </template>
            <ul
              v-if="layoutWarnings.length > 0"
              class="schema-renderer__warn-list"
            >
              <li v-for="(msg, idx) in layoutWarnings" :key="`lw-${idx}`">{{ msg }}</li>
            </ul>
          </div>
          <component
            v-if="registration && bindingErrors.length === 0"
            :is="registration.component"
            v-bind="boundProps"
            v-on="eventListeners"
          />
          <div v-else-if="!registration" class="schema-renderer__error" role="alert">
            <strong>未注册组件</strong>
            <p>
              类型 <code>{{ instance.type }}</code>（id: {{ instance.id }}）不在 ComponentRegistry
              中，已跳过渲染。
            </p>
          </div>
          <div v-else class="schema-renderer__error" role="alert">
            <strong>数据绑定错误</strong>
            <ul class="schema-renderer__error-list">
              <li v-for="(msg, idx) in bindingErrors" :key="idx">{{ msg }}</li>
            </ul>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.schema-renderer__title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.schema-renderer__meta {
  margin: 0 0 16px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.schema-renderer__grid {
  min-width: 0;
}

.schema-renderer__item {
  min-width: 0;
}

.schema-renderer__error--page {
  margin-bottom: 12px;
}

.schema-renderer__layout-hint {
  margin-bottom: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-md);
  font-size: 12px;
  background: var(--color-warning-surface);
  border: 1px solid var(--color-warning);
  color: var(--color-warning);
}

.schema-renderer__layout-hint--error {
  background: var(--color-danger-surface);
  border-color: var(--color-danger);
  color: var(--color-danger);
}

.schema-renderer__warn-list {
  margin: 6px 0 0;
  padding-left: 18px;
  line-height: 1.45;
}

.schema-renderer__error {
  padding: 14px 16px;
  border-radius: var(--radius-lg);
  background: var(--color-danger-surface);
  border: 1px solid var(--color-danger);
  color: var(--color-danger);
  font-size: 13px;
}

.schema-renderer__error p {
  margin: 8px 0 0;
  line-height: 1.5;
}

.schema-renderer__error-list {
  margin: 8px 0 0;
  padding-left: 18px;
  line-height: 1.5;
}

.schema-renderer__error code {
  font-size: 12px;
  background: var(--color-danger-surface);
  padding: 1px 4px;
  border-radius: var(--radius-sm);
}
</style>