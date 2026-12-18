<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  addDemoTopic, anomalyQuestion, defaultFocusAreas, loadEpicRoarBattlefield,
  loadIronDomeBattlefield, splitDemoTags, topicTypes, validateDemoBattlefield, windowUnits, type DemoBattlefield,
} from "@/cloudmap/cloudMapDemoPreparation";

const props = defineProps<{ battlefield: DemoBattlefield; error: string }>();
const emit = defineEmits<{ query: [simulateFailure: boolean]; locate: [] }>();
const step = ref<"area" | "topic">("area");
const validation = ref("");
const additionalFocus = ref("");
const topicFocus = ref("");
const simulateFailure = ref(false);
const chosen = computed(() => props.battlefield.topics.find((item) => item.id === props.battlefield.selectedTopicId));
const focusOptions = computed(() => [...new Set([
  ...(props.battlefield.scenario === "flood" ? ["道路通行", "安置保障"] : defaultFocusAreas),
  ...props.battlefield.focusAreas, ...(chosen.value?.focusAreas ?? []),
])]);
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
watch(() => props.battlefield.id, () => {
  step.value = props.battlefield.locked ? "topic" : "area";
  validation.value = "";
  simulateFailure.value = false;
}, { immediate: true });

function goToTopics() {
  try {
    validateDemoBattlefield(props.battlefield);
    validation.value = "";
    step.value = "topic";
  } catch (error) {
    validation.value = (error as Error).message;
  }
}

function numericInput(event: Event) {
  const element = event.target as HTMLInputElement;
  return Number.isFinite(element.valueAsNumber) ? element.valueAsNumber : null;
}

function text(event: Event) {
  return (event.target as HTMLInputElement).value;
}

function addFocus(values: string[], value: string) {
  values.push(...splitDemoTags(value).filter((item) => !values.includes(item)));
}

function removeTopic() {
  if (props.battlefield.locked || !chosen.value) return;
  const area = props.battlefield;
  area.topics = area.topics.filter((item) => item.id !== area.selectedTopicId);
  area.selectedTopicId = area.topics[0]?.id ?? null;
}
</script>

<template>
  <section class="prep" aria-label="运行准备">
    <header class="prep-nav">
      <button type="button" :aria-pressed="step === 'area'" @click="step = 'area'">定义战场</button>
      <button type="button" :aria-pressed="step === 'topic'" @click="goToTopics">主题与异常查询</button>
    </header>
    <form v-if="step === 'area'" class="prep-form" @submit.prevent="goToTopics">
      <div class="prep-row">
        <h3>定义战场</h3>
        <button v-if="!battlefield.locked" type="button"
          @click="loadIronDomeBattlefield(battlefield); validation = ''; emit('locate')">铁穹-2026 IRON DOME</button>
        <button v-if="!battlefield.locked" type="button"
          @click="loadEpicRoarBattlefield(battlefield); validation = ''; emit('locate')">史诗怒吼 EPIC ROAR</button>
      </div>
      <fieldset :disabled="!!battlefield.locked">
        <label>战场名称<input v-model="battlefield.name" maxlength="100" required /></label>
        <div class="prep-grid">
          <label v-for="([key, name, limit]) in [['west', '西界经度', 180], ['east', '东界经度', 180], ['south', '南界纬度', 90], ['north', '北界纬度', 90]] as const" :key="key">
            {{ name }}<input :value="battlefield.bounds[key]" :min="-limit" :max="limit" type="number" step="any" required
              @input="battlefield.bounds[key] = numericInput($event)" />
          </label>
        </div>
        <label>时间范围<select v-model="battlefield.timeRange.mode"><option value="recent">最近一段时间</option><option value="absolute">开始－结束</option></select></label>
        <div v-if="battlefield.timeRange.mode === 'absolute'" class="prep-grid">
          <label>开始（{{ timeZone }}）<input v-model="battlefield.timeRange.start" type="datetime-local" required /></label>
          <label>结束（{{ timeZone }}）<input v-model="battlefield.timeRange.end" type="datetime-local" required /></label>
        </div>
        <div v-else class="prep-grid">
          <label>最近时长<input :value="battlefield.timeRange.recent.amount" type="number" min="1" max="999" required
            @input="battlefield.timeRange.recent.amount = numericInput($event)" /></label>
          <label>单位<select v-model="battlefield.timeRange.recent.unit"><option v-for="(label, unit) in windowUnits" :key="unit" :value="unit">{{ label }}</option></select></label>
        </div>
        <div class="prep-label">重点关注</div>
        <div class="prep-tags">
          <label v-for="tag in focusOptions" :key="tag"><input v-model="battlefield.focusAreas" :value="tag" type="checkbox" />{{ tag }}</label>
        </div>
        <div class="prep-row">
          <input v-model="additionalFocus" aria-label="新增战场重点关注" placeholder="新增重点关注，可用逗号分隔"
            @keydown.enter.prevent="addFocus(battlefield.focusAreas, additionalFocus); additionalFocus = ''" />
          <button type="button" @click="addFocus(battlefield.focusAreas, additionalFocus); additionalFocus = ''">添加</button>
        </div>
        <label>关键词<input :value="battlefield.keywords.join('，')" placeholder="用逗号分隔多个关键词"
          @change="battlefield.keywords = splitDemoTags(text($event))" /></label>
      </fieldset>
      <p v-if="battlefield.locked">已锁定 UTC 时段 {{ battlefield.locked.window.start }} 至 {{ battlefield.locked.window.end }}</p>
      <div class="prep-row">
        <button type="button" @click="emit('locate')">定位到战场</button>
        <button class="prep-primary" type="submit">下一步：选择主题</button>
      </div>
    </form>
    <form v-else class="prep-form" @submit.prevent="emit('query', simulateFailure)">
      <div class="prep-row">
        <h3>主题与异常查询</h3>
        <button v-if="!battlefield.locked" type="button" @click="addDemoTopic(battlefield)">新增主题</button>
      </div>
      <p v-if="!battlefield.topics.length">为这个战场添加一个主题，填写后即可查询。</p>
      <label v-else>本次查询主题
        <select v-model="battlefield.selectedTopicId">
          <option v-for="(item, index) in battlefield.topics" :key="item.id" :value="item.id">{{ item.name || '未命名主题 ' + (index + 1) }}</option>
        </select>
      </label>
      <fieldset v-if="chosen" :disabled="!!battlefield.locked" :key="chosen.id">
        <label>主题名称<input v-model="chosen.name" maxlength="100" required /></label>
        <label>关注目的<textarea v-model="chosen.purpose" rows="2" maxlength="600" required /></label>
        <div class="prep-grid">
          <label>主题类型<select v-model="chosen.type"><option v-for="type in topicTypes" :key="type">{{ type }}</option></select></label>
          <label>观察窗口<input :value="chosen.observationWindow.amount" type="number" min="1" max="999" required
            @input="chosen.observationWindow.amount = numericInput($event)" /></label>
          <label>窗口单位<select v-model="chosen.observationWindow.unit"><option v-for="(label, unit) in windowUnits" :key="unit" :value="unit">{{ label }}</option></select></label>
        </div>
        <div class="prep-label">重点关注</div>
        <div class="prep-tags"><label v-for="tag in focusOptions" :key="tag"><input v-model="chosen.focusAreas" :value="tag" type="checkbox" />{{ tag }}</label></div>
        <div class="prep-row">
          <input v-model="topicFocus" aria-label="新增主题重点关注" placeholder="新增重点关注，可用逗号分隔"
            @keydown.enter.prevent="addFocus(chosen.focusAreas, topicFocus); topicFocus = ''" />
          <button type="button" @click="addFocus(chosen.focusAreas, topicFocus); topicFocus = ''">添加</button>
        </div>
        <label>主题关键词<input :value="chosen.keywords.join('，')" @change="chosen.keywords = splitDemoTags(text($event))" /></label>
        <div v-if="battlefield.scenario !== 'flood'" class="prep-grid">
          <label>红方参与方<input :value="chosen.participants.red.join('，')" @change="chosen.participants.red = splitDemoTags(text($event))" /></label>
          <label>蓝方参与方<input :value="chosen.participants.blue.join('，')" @change="chosen.participants.blue = splitDemoTags(text($event))" /></label>
        </div>
        <button type="button" @click="removeTopic">移除此主题</button>
      </fieldset>
      <p v-if="chosen">{{ anomalyQuestion }}</p>
      <p v-if="chosen && !battlefield.locked">首次提交会锁定本战场和已保存的主题。之后仍可选择其他主题发起独立运行。</p>
      <div v-if="chosen" class="prep-row">
        <label class="prep-checkbox"><input v-model="simulateFailure" type="checkbox" />模拟本次查询失败</label>
        <button class="prep-primary" type="submit">{{ battlefield.locked ? "查询异常" : "查询异常并锁定" }}</button>
      </div>
    </form>
    <p v-if="validation || error" class="prep-error" role="alert">{{ validation || error }}</p>
  </section>
</template>

<style scoped>
.prep { min-height: 0; overflow: auto; padding: 12px; }
.prep-nav, .prep-row, .prep-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.prep-row { justify-content: space-between; }
.prep-form, fieldset { display: grid; gap: 12px; }
.prep-form { padding: 12px 0; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
.prep-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 8px; }
label { display: grid; gap: 4px; }
.prep-tags label, .prep-checkbox { display: flex; align-items: center; gap: 3px; }
input:not([type="checkbox"]), select, textarea { min-width: 0; font: inherit; padding: 6px; color: var(--color-text-primary); background: var(--color-surface-muted); border: 1px solid var(--color-border); border-radius: 4px; }
.prep-row > input { flex: 1; }
.prep button { font: inherit; color: var(--color-text-primary); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 5px; padding: 6px 9px; cursor: pointer; }
.prep button:not(:disabled):hover { border-color: var(--color-primary); }
.prep button:disabled { opacity: 0.55; cursor: default; }
.prep button[aria-pressed="true"] { color: var(--color-primary); border-color: var(--color-primary); }
.prep button.prep-primary { color: #fff; background: var(--color-primary); border-color: var(--color-primary); }
.prep-error { color: var(--color-danger); }

[data-theme="dark-navy"] .prep button.prep-primary { color: var(--color-text-inverse); }
[data-theme="dark-navy"] .prep button.prep-primary:hover:not(:disabled) { background: var(--color-primary-hover); }
</style>
