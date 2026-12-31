<script setup lang="ts">
import { ElButton, ElInputNumber, ElSlider } from "element-plus";
import { parameterLimits, type FlightParameter } from "./flightDataSource";
import type { AircraftFlightSample } from "./types";

const props = defineProps<{ sample: AircraftFlightSample; enabled: boolean; count: number }>();
const emit = defineEmits<{
  update: [name: FlightParameter, value: number]; restore: []; clear: []; mock: [];
}>();
const fields = [
  { name: "pitch", title: "俯仰 Pitch", unit: "°", step: 0.1, precision: 1 },
  { name: "roll", title: "滚转 Roll", unit: "°", step: 0.1, precision: 1 },
  { name: "heading", title: "航向 Heading", unit: "°", step: 0.1, precision: 1 },
  { name: "longitude", title: "经度", unit: "°", step: 0.0001, precision: 4 },
  { name: "latitude", title: "纬度", unit: "°", step: 0.0001, precision: 4 },
  { name: "altitude", title: "高度", unit: "m", step: 1, precision: 0 },
  { name: "speed", title: "速度", unit: "m/s", step: 0.1, precision: 1 },
] as const;
function value(name: FlightParameter) {
  if (name === "speed") return props.sample.speed;
  if (name === "heading" || name === "pitch" || name === "roll") return props.sample.attitude[name];
  return props.sample.position[name];
}
</script>

<template>
  <section aria-label="姿态参数编辑">
    <div class="parameter-heading">
      <h3>飞行参数</h3>
      <span v-if="enabled">{{ count }} 条手动记录</span>
      <span v-else>切换到手动模式以编辑参数</span>
    </div>
    <div class="parameters">
      <div v-for="field in fields" :key="field.name" class="parameter">
        <label :for="`aircraft-${field.name}-${$attrs.id ?? ''}`">{{ field.title }} · {{ field.unit }}</label>
        <div class="parameter-inputs">
          <el-slider :model-value="value(field.name)" :min="parameterLimits[field.name][0]" :max="parameterLimits[field.name][1]"
            :step="field.step" :disabled="!enabled" :aria-label="field.title + '滑块'"
            @input="emit('update', field.name, Number($event))" />
          <el-input-number :id="`aircraft-${field.name}-${$attrs.id ?? ''}`" :model-value="value(field.name)"
            :min="parameterLimits[field.name][0]" :max="parameterLimits[field.name][1]" :step="field.step" :disabled="!enabled"
            :precision="field.precision" :controls="false" @change="incoming => incoming !== undefined && emit('update', field.name, incoming)" />
        </div>
      </div>
    </div>
    <div v-if="enabled" class="parameter-actions">
      <el-button @click="emit('restore')">恢复默认参数</el-button>
      <el-button @click="emit('clear')">清空手动记录</el-button>
      <el-button @click="emit('mock')">恢复 Mock 播放</el-button>
    </div>
  </section>
</template>

<style scoped>
.parameter-heading { display: flex; align-items: center; gap: 12px; margin-block-end: 10px; }
.parameter-heading h3 { font-size: 15px; margin: 0; }
.parameter-heading span { color: var(--color-text-muted); }
.parameters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px 20px; }
.parameter { min-width: 0; }
.parameter-inputs { display: flex; align-items: center; gap: 13px; margin-block-start: 4px; }
.parameter-inputs :deep(.el-input-number) { width: 88px; flex: none; }
.parameter-actions { margin-block-start: 14px; display: flex; flex-wrap: wrap; gap: 8px; }
.parameter-actions :deep(.el-button + .el-button) { margin-left: 0; }
</style>
