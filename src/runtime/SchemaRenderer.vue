<script setup lang="ts">
import { computed } from "vue";
import { dataSourceBindRevision } from "@/data/dataSources";
import { traceMapMockPipeline } from "@/dev/mapMockDataTrace";
import { buildSchemaEventListeners } from "@/runtime/EventEngine";
import { mergeBoundProps } from "@/runtime/BindingEngine";
import { fullWidthComponentTypes, resolveComponent } from "@/registry";
import type { UISchema } from "@/schema/uiSchema";

/**
 * SchemaRenderer：ComponentRegistry 动态挂载 + BindingEngine + EventEngine。
 */

const props = defineProps<{
  /** 已通过 Zod 校验的 UI Schema */
  schema: UISchema;
}>();

const renderedList = computed(() => {
  const revision = dataSourceBindRevision.value;
  void revision;
  return props.schema.components.map((instance) => {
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

    return {
      instance,
      registration,
      boundProps,
      bindingErrors: bound.errors,
      eventListeners: buildSchemaEventListeners(props.schema, instance.id),
    };
  });
});
</script>

<template>
  <div class="schema-renderer">
    <h2 class="schema-renderer__title">{{ schema.title }}</h2>
    <p class="schema-renderer__meta">Schema v{{ schema.version }}</p>

    <div class="schema-renderer__grid" role="list">
      <template
        v-for="{ instance, registration, boundProps, bindingErrors, eventListeners } in renderedList"
        :key="instance.id"
      >
        <div
          class="schema-renderer__item"
          :class="{ 'schema-renderer__item--full': fullWidthComponentTypes.has(instance.type) }"
          role="listitem"
        >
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
}

.schema-renderer__meta {
  margin: 0 0 16px;
  font-size: 12px;
  color: #64748b;
}

.schema-renderer__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 14px;
}

.schema-renderer__item--full {
  grid-column: 1 / -1;
}

.schema-renderer__error {
  padding: 14px 16px;
  border-radius: 8px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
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
  background: #fee2e2;
  padding: 1px 4px;
  border-radius: 3px;
}
</style>