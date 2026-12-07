<script setup lang="ts">
import { computed } from "vue";
import { dataSourceBindRevision } from "@/data/dataSources";
import { mergeBoundProps } from "@/runtime/BindingEngine";
import { buildComponentInstanceEventListeners } from "@/runtime/EventEngine";
import { fullWidthComponentTypes, resolveComponent } from "@/registry";
import type { UISchemaComponent } from "@/schema/uiSchema";

/**
 * 单个 UISchemaComponent 宿主：复用 BindingEngine + EventEngine，不依赖整页 UISchema。
 */
const props = defineProps<{
  /** 已通过校验的组件实例 */
  instance: UISchemaComponent;
}>();

/**
 * 归一化可绑定的空选值，避免子组件 prop 类型告警。
 *
 * @param boundProps - BindingEngine 合并结果
 */
function normalizeOptionalProps(
  boundProps: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...boundProps };
  if (next.selectedCategory === null || next.selectedCategory === "") {
    delete next.selectedCategory;
  }
  if (next.selectedRowId === null || next.selectedRowId === "") {
    delete next.selectedRowId;
  }
  if (next.selectedNodeId === null || next.selectedNodeId === "") {
    delete next.selectedNodeId;
  }
  return next;
}

const renderState = computed(() => {
  void dataSourceBindRevision.value;
  const registration = resolveComponent(props.instance.type);
  const bound = mergeBoundProps(
    props.instance.type,
    props.instance.props,
    props.instance.bindings,
  );
  return {
    registration,
    boundProps: normalizeOptionalProps(bound.props),
    bindingErrors: bound.errors,
    eventListeners: buildComponentInstanceEventListeners(props.instance),
    fullWidth: fullWidthComponentTypes.has(props.instance.type),
  };
});
</script>

<template>
  <div
    class="schema-component-instance"
    :class="{ 'schema-component-instance--full': renderState.fullWidth }"
  >
    <component
      v-if="renderState.registration && renderState.bindingErrors.length === 0"
      :is="renderState.registration.component"
      v-bind="renderState.boundProps"
      v-on="renderState.eventListeners"
    />
    <div v-else-if="!renderState.registration" class="schema-component-instance__error" role="alert">
      <strong>未注册组件</strong>
      <p>
        类型 <code>{{ instance.type }}</code>（id: {{ instance.id }}）不在 ComponentRegistry。
      </p>
    </div>
    <div v-else class="schema-component-instance__error" role="alert">
      <strong>数据绑定错误</strong>
      <ul>
        <li v-for="(msg, idx) in renderState.bindingErrors" :key="idx">{{ msg }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.schema-component-instance {
  min-width: 0;
}

.schema-component-instance--full {
  width: 100%;
}

.schema-component-instance__error {
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: var(--color-danger-surface);
  border: 1px solid var(--color-danger);
  color: var(--color-danger);
  font-size: 13px;
}

.schema-component-instance__error p {
  margin: 6px 0 0;
}

.schema-component-instance__error ul {
  margin: 6px 0 0;
  padding-left: 18px;
}

.schema-component-instance__error code {
  background: var(--color-danger-surface);
  padding: 1px 4px;
  border-radius: var(--radius-sm);
}
</style>