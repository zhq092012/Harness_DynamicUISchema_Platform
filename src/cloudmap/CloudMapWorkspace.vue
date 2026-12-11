<script setup lang="ts">
/**
 * 云图主工作区：流程图 + 地图，数据仅来自 Harness Agent 问答（CloudMapChatBoard）。
 * 不挂载 MCP 异常查询与工作流；地图标点仅当回答里出现成对经纬度。
 */
import CloudMapChatBoard from "@/cloudmap/CloudMapChatBoard.vue";
</script>

<template>
  <div class="cloudmap-workspace">
    <CloudMapChatBoard class="cloudmap-workspace__board" />
  </div>
</template>

<style scoped>
.cloudmap-workspace {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--color-page);
  color: var(--color-text-primary);
}
.cloudmap-workspace__board {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>