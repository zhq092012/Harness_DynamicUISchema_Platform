<script setup lang="ts">
/**
 * 云图查询条件。
 * 字段对应 query_cloudmap_anomalies：类别、时间、关键词、bbox、机型、威胁分。
 * userQuery 只保存在准备态，不发给 MCP。
 */
import type { CloudMapQueryForm, CloudMapQueryStatus, CloudMapScenario } from "@/cloudmap/cloudMapTypes";

const props = defineProps<{
  /** 场景工具结果。未加载时为 null。 */
  scenario: CloudMapScenario | null;
  /** 场景加载状态。 */
  scenarioStatus: CloudMapQueryStatus;
  /** 场景错误。 */
  scenarioError: string | null;
  /** 正在编辑的条件。 */
  form: CloudMapQueryForm;
  /** 查询状态。 */
  queryStatus: CloudMapQueryStatus;
  /** 查询错误。 */
  queryError: string | null;
}>();

const emit = defineEmits<{
  /** 重新读取场景默认时间窗。 */
  "load-scenario": [];
  /** 按当前表单查询。 */
  search: [];
  /** 切换 EVENT 或 TRAJECTORY。 */
  "toggle-type": [type: "EVENT" | "TRAJECTORY"];
}>();
</script>

<template>
  <section class="cloudmap-query" aria-label="云图查询条件">
    <header class="cloudmap-query__head">
      <p class="cloudmap-query__kicker">准备态</p>
      <h2>异常查询</h2>
      <p v-if="props.scenario" class="cloudmap-query__scene">
        {{ props.scenario.name }}
        <code>{{ props.scenario.scenarioId }}</code>
        <span v-if="props.scenario.dataSource.mock">模拟数据</span>
      </p>
      <p v-else-if="props.scenarioStatus === 'loading'">正在读取场景…</p>
      <p v-else-if="props.scenarioError" class="cloudmap-query__error">{{ props.scenarioError }}</p>
    </header>
    <label>
      分析目标
      <textarea v-model="props.form.userQuery" rows="2" placeholder="保留原文，确认分析时写入准备快照" />
    </label>
    <label>
      关键词
      <input v-model="props.form.keyword" type="text" placeholder="标题、摘要或实体名" />
    </label>
    <div class="cloudmap-query__types">
      <span>异常类型</span>
      <button type="button" :class="{ 'is-on': props.form.anomalyTypes.includes('EVENT') }" @click="emit('toggle-type', 'EVENT')">
        事件
      </button>
      <button type="button" :class="{ 'is-on': props.form.anomalyTypes.includes('TRAJECTORY') }" @click="emit('toggle-type', 'TRAJECTORY')">
        轨迹
      </button>
    </div>
    <div class="cloudmap-query__time">
      <label>
        开始
        <input v-model="props.form.timeStart" type="text" spellcheck="false" />
      </label>
      <label>
        结束
        <input v-model="props.form.timeEnd" type="text" spellcheck="false" />
      </label>
    </div>
    <label class="cloudmap-query__check">
      <input v-model="props.form.useBbox" type="checkbox" />
      使用矩形区域（西、南、东、北）
    </label>
    <div v-if="props.form.useBbox" class="cloudmap-query__bbox">
      <input v-model="props.form.west" type="text" placeholder="西" />
      <input v-model="props.form.south" type="text" placeholder="南" />
      <input v-model="props.form.east" type="text" placeholder="东" />
      <input v-model="props.form.north" type="text" placeholder="北" />
    </div>
    <label>
      机型
      <input v-model="props.form.aircraftTypes" type="text" placeholder="多个机型用逗号分隔" />
    </label>
    <label>
      威胁分下限
      <input v-model="props.form.minThreatScore" type="text" placeholder="0–100，可空" />
    </label>
    <div class="cloudmap-query__actions">
      <button type="button" class="cloudmap-query__primary" :disabled="props.queryStatus === 'loading'" @click="emit('search')">
        {{ props.queryStatus === "loading" ? "查询中…" : "查询异常" }}
      </button>
      <button type="button" :disabled="props.scenarioStatus === 'loading'" @click="emit('load-scenario')">
        读取场景
      </button>
    </div>
    <p v-if="props.queryError" class="cloudmap-query__error">{{ props.queryError }}</p>
  </section>
</template>

<style scoped>
.cloudmap-query {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: var(--color-surface-raised);
  color: var(--color-text-primary);
}
.cloudmap-query__kicker {
  margin: 0;
  color: var(--color-primary);
  font-size: 12px;
  letter-spacing: 0.08em;
}
.cloudmap-query h2 {
  margin: 0;
  font-size: 16px;
}
.cloudmap-query__scene,
.cloudmap-query label,
.cloudmap-query__types {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-text-secondary);
  font-size: 12px;
}
.cloudmap-query input,
.cloudmap-query textarea {
  border: 1px solid var(--color-border);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  border-radius: 4px;
  padding: 6px 8px;
}
.cloudmap-query__types,
.cloudmap-query__time,
.cloudmap-query__bbox,
.cloudmap-query__actions {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.cloudmap-query__time label,
.cloudmap-query__bbox input {
  flex: 1;
}
.cloudmap-query button {
  border: 1px solid var(--color-border-strong);
  background: transparent;
  color: var(--color-text-primary);
  border-radius: 4px;
  padding: 6px 10px;
  cursor: pointer;
}
.cloudmap-query button.is-on,
.cloudmap-query__primary {
  background: var(--color-primary);
  color: var(--color-text-inverse);
  border-color: transparent;
}
.cloudmap-query__error {
  margin: 0;
  color: var(--color-danger);
  font-size: 12px;
}
</style>
