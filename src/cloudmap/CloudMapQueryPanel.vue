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
  <section class="query" aria-label="云图查询条件">
    <header class="query__head">
      <div class="query__title-row">
        <h2>异常查询</h2>
        <span v-if="props.scenario" class="query__badge" :data-mock="props.scenario.dataSource.mock">
          {{ props.scenario.dataSource.mock ? "模拟数据" : "场景数据" }}
        </span>
      </div>
      <p v-if="props.scenario" class="query__scene">
        {{ props.scenario.name }}
        <code>{{ props.scenario.scenarioId }}</code>
      </p>
      <p v-else-if="props.scenarioStatus === 'loading'" class="query__hint">正在读取场景</p>
      <p v-else-if="props.scenarioError" class="query__error">{{ props.scenarioError }}</p>
    </header>

    <div class="query__field">
      <div class="query__label-row">
        <span class="query__label">分析目标</span>
        <span class="query__hint">写入准备快照，不参与检索</span>
      </div>
      <textarea v-model="props.form.userQuery" rows="3" placeholder="描述要分析的事件、区域或时间" />
    </div>

    <div class="query__field">
      <div class="query__label-row">
        <span class="query__label">关键词</span>
        <span class="query__hint">整段子串，不是分词</span>
      </div>
      <input v-model="props.form.keyword" type="text" placeholder="标题、摘要、呼号、机型或地名" />
    </div>

    <div class="query__field">
      <span class="query__label">异常类型</span>
      <div class="query__types" role="group" aria-label="异常类型">
        <button
          type="button"
          class="query__type"
          data-kind="event"
          :aria-pressed="props.form.anomalyTypes.includes('EVENT')"
          @click="emit('toggle-type', 'EVENT')"
        >
          <i class="query__mark query__mark--event" aria-hidden="true" />
          <span>事件</span>
          <small>情报 · 黄色感叹号</small>
        </button>
        <button
          type="button"
          class="query__type"
          data-kind="track"
          :aria-pressed="props.form.anomalyTypes.includes('TRAJECTORY')"
          @click="emit('toggle-type', 'TRAJECTORY')"
        >
          <i class="query__mark query__mark--track" aria-hidden="true" />
          <span>轨迹</span>
          <small>飞机 · 按航向旋转</small>
        </button>
      </div>
    </div>

    <div class="query__field">
      <span class="query__label">时间范围</span>
      <div class="query__pair">
        <label>
          <span>开始</span>
          <input v-model="props.form.timeStart" type="text" spellcheck="false" />
        </label>
        <label>
          <span>结束</span>
          <input v-model="props.form.timeEnd" type="text" spellcheck="false" />
        </label>
      </div>
    </div>

    <div class="query__field">
      <label class="query__switch">
        <span class="query__switch-copy">
          <span class="query__label">矩形区域</span>
          <span class="query__hint">西、南、东、北。关闭后不按地图范围过滤。</span>
        </span>
        <input v-model="props.form.useBbox" type="checkbox" />
      </label>
      <div v-if="props.form.useBbox" class="query__bbox">
        <label>
          <span>西</span>
          <input v-model="props.form.west" type="text" inputmode="decimal" />
        </label>
        <label>
          <span>南</span>
          <input v-model="props.form.south" type="text" inputmode="decimal" />
        </label>
        <label>
          <span>东</span>
          <input v-model="props.form.east" type="text" inputmode="decimal" />
        </label>
        <label>
          <span>北</span>
          <input v-model="props.form.north" type="text" inputmode="decimal" />
        </label>
      </div>
    </div>

    <div class="query__field">
      <div class="query__label-row">
        <span class="query__label">机型</span>
        <span class="query__hint">填写后，没有机型的事件会被排除</span>
      </div>
      <input v-model="props.form.aircraftTypes" type="text" placeholder="多个机型用逗号分隔，例如 F-16" />
    </div>

    <div class="query__field">
      <span class="query__label">威胁分下限</span>
      <input v-model="props.form.minThreatScore" type="text" inputmode="decimal" placeholder="0–100，留空表示不限" />
    </div>

    <div class="query__actions">
      <button type="button" class="query__primary" :disabled="props.queryStatus === 'loading'" @click="emit('search')">
        {{ props.queryStatus === "loading" ? "查询中" : "查询异常" }}
      </button>
      <button type="button" class="query__ghost" :disabled="props.scenarioStatus === 'loading'" @click="emit('load-scenario')">
        读取场景
      </button>
    </div>
    <p v-if="props.queryError" class="query__error">{{ props.queryError }}</p>
  </section>
</template>

<style scoped>
.query {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  color: var(--color-text-primary);
}
.query__head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}
.query__title-row,
.query__label-row,
.query__switch,
.query__actions,
.query__scene {
  display: flex;
  align-items: center;
}
.query__title-row,
.query__label-row,
.query__actions {
  justify-content: space-between;
  gap: 8px;
}
.query h2 {
  margin: 0;
  font-size: 16px;
  line-height: 24px;
  font-weight: 650;
}
.query__badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--color-info-surface);
  color: var(--color-info);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
}
.query__badge[data-mock="true"] {
  background: var(--color-warning-surface);
  color: var(--color-warning);
}
.query__scene,
.query__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 12px;
  line-height: 18px;
}
.query__scene {
  gap: 8px;
}
.query__scene code {
  padding: 0 4px;
  border-radius: 4px;
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
  font-size: 12px;
}
.query__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.query__label {
  color: var(--color-text-secondary);
  font-size: 12px;
  line-height: 18px;
  font-weight: 650;
}
.query input,
.query textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 13px;
  line-height: 20px;
}
.query textarea {
  resize: vertical;
  min-height: 72px;
}
.query__types,
.query__pair,
.query__bbox {
  display: grid;
  gap: 8px;
}
.query__types,
.query__bbox {
  grid-template-columns: 1fr 1fr;
}
.query__pair {
  grid-template-columns: 1fr;
}
.query__type,
.query__pair label,
.query__bbox label {
  display: flex;
  min-width: 0;
}
.query__type {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  text-align: left;
  cursor: pointer;
}
.query__type span {
  font-size: 14px;
  line-height: 20px;
  font-weight: 650;
}
.query__type small,
.query__pair span,
.query__bbox span {
  color: var(--color-text-muted);
  font-size: 12px;
  line-height: 16px;
}
.query__type[aria-pressed="true"][data-kind="event"] {
  border-color: #ca8a04;
  background: var(--color-warning-surface);
  box-shadow: inset 3px 0 0 #facc15;
}
.query__type[aria-pressed="true"][data-kind="track"] {
  border-color: #b91c1c;
  background: var(--color-danger-surface);
  box-shadow: inset 3px 0 0 #b91c1c;
}
.query__mark {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  margin-bottom: 4px;
}
.query__mark--event {
  background: #facc15;
  box-shadow: inset 0 0 0 2px #713f12;
}
.query__mark--track {
  background: #b91c1c;
  box-shadow: inset 0 0 0 2px #fff;
}
.query__pair label,
.query__bbox label {
  flex-direction: column;
  gap: 4px;
}
.query__switch {
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-muted);
}
.query__switch-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.query__switch input {
  width: 16px;
  height: 16px;
  margin: 0;
  flex-shrink: 0;
  accent-color: var(--color-primary);
}
.query__actions {
  align-items: stretch;
  padding-top: 2px;
}
.query__primary,
.query__ghost {
  border-radius: 6px;
  padding: 8px 12px;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.query__primary {
  flex: 1;
  border: 0;
  background: var(--color-primary);
  color: var(--color-text-inverse);
  font-weight: 650;
}
.query__ghost {
  border: 1px solid var(--color-border-strong);
  background: transparent;
  color: var(--color-text-secondary);
}
.query__primary:disabled,
.query__ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.query__error {
  margin: 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--color-danger-surface);
  color: var(--color-danger);
  font-size: 12px;
  line-height: 18px;
}
</style>
