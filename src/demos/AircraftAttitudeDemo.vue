<script setup lang="ts">
import { ElDialog } from "element-plus";
import "element-plus/es/components/dialog/style/css";
import AircraftAttitudeSimulator from "@/components/aircraft-attitude/AircraftAttitudeSimulator.vue";
import { makeLocalExternalFlight } from "@/components/aircraft-attitude/mockFlightData";

const emit = defineEmits<{ close: [] }>();
const externalExample = makeLocalExternalFlight();
</script>

<template>
  <ElDialog :model-value="true" title="飞机姿态演示" width="min(96vw, 1480px)" top="3vh" append-to-body
    @update:model-value="value => { if (!value) emit('close'); }">
    <AircraftAttitudeSimulator :dataset="externalExample" />
  </ElDialog>
</template>
