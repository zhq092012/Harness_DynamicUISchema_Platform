<script setup lang="ts">
/** 7310 意图分析阶段五个子任务块的业务卡片展示（仅该阶段使用，数据来自 /api/local-flow/flow）。 */
import type { IntentTaskCard } from "@/cloudmap/intentTaskCards";

defineProps<{
  card: IntentTaskCard;
  active?: boolean;
}>();
</script>

<template>
  <button type="button" class="itc" :class="[`itc--${card.tone}`, { active }]">
    <div class="itc__top">
      <span class="itc__tag">
        <i v-if="card.ordinal" class="itc__ordinal" aria-hidden="true">{{ card.ordinal }}</i>
        <span class="itc__tag-label">{{ card.tag }}</span>
      </span>
      <span class="itc__status" :class="`itc__status--${card.statusTone}`">{{ card.status }}</span>
    </div>
    <strong class="itc__title">{{ card.title }}</strong>
    <p class="itc__subtitle">{{ card.subtitle }}</p>
    <div class="itc__metrics" :style="{ gridTemplateColumns: `repeat(${card.metrics.length}, minmax(0, 1fr))` }">
      <div v-for="metric in card.metrics" :key="metric.label" class="itc__metric">
        <small>{{ metric.label }}</small>
        <strong :class="{ 'is-danger': metric.tone === 'danger', 'is-accent': metric.tone === 'accent' }">{{ metric.value }}</strong>
      </div>
    </div>
    <div class="itc__rule" aria-hidden="true"></div>
    <dl class="itc__fields">
      <template v-for="field in card.fields" :key="field.label">
        <dt>{{ field.label }}</dt>
        <dd>{{ field.value }}</dd>
      </template>
    </dl>
    <div class="itc__sub">
      <div class="itc__sub-head">{{ card.subTitle }}</div>
      <ul class="itc__sub-list">
        <li v-for="(item, index) in card.subItems" :key="index" :class="{ 'is-done': item.done }">
          <span class="itc__mark">{{ item.done ? '✓' : '○' }}</span>{{ item.text }}
        </li>
      </ul>
      <p v-if="card.subFoot" class="itc__sub-foot">{{ card.subFoot }}</p>
    </div>
    <div v-if="card.footer" class="itc__footer">{{ card.footer }}</div>
  </button>
</template>

<style scoped>
.itc {
  --itc-border: #465a75;
  --itc-accent: #9db3cf;
  --itc-tag: #9bb6d8;
  display: grid; gap: 7px; width: 100%; align-content: start; text-align: left; font: inherit;
  padding: 11px 12px; border-radius: 8px;
  color: #e6eefc; background: #101b30;
  border: 1px solid var(--itc-border);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
  cursor: pointer; box-sizing: border-box;
}
.itc--orange-dashed, .itc--orange {
  --itc-border: #f59e0b;
  --itc-accent: #e58e17;
  --itc-tag: #f59e0b;
}
.itc--purple {
  --itc-border: #8b5cf6;
  --itc-accent: #8b5cf6;
  --itc-tag: #a78bfa;
}
.itc--orange-dashed { position: relative; }
.itc--orange-dashed::after {
  content: ""; position: absolute; inset: 4px; pointer-events: none;
  border: 1px dashed var(--itc-border); border-radius: 5px;
}
.itc:hover { filter: brightness(1.08); }
.itc.active { box-shadow: 0 0 0 1px var(--itc-accent), 0 4px 14px rgba(0, 0, 0, 0.32); }
.itc__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.itc__tag { display: inline-flex; align-items: center; gap: 5px; }
.itc__ordinal {
  font-style: normal; font-size: 11px; line-height: 16px; width: 16px; height: 16px;
  text-align: center; border-radius: 50%; color: #7f93b3; border: 1px solid #40526c;
}
.itc__tag-label {
  font-size: 11px; font-weight: 600; color: var(--itc-tag);
  border: 1px solid var(--itc-tag); border-radius: 4px; padding: 2px 7px;
}
.itc__status {
  font-size: 11px; color: #8fa4c4; border: 1px solid #354763;
  border-radius: 4px; padding: 2px 8px;
}
.itc__status--accent { color: #22d3ee; border-color: #26748a; }
.itc__status--success { color: #34d399; border-color: #287a5d; }
.itc__status--warning { color: #f59e0b; border-color: #946118; }
.itc__title { font-size: 15px; line-height: 1.3; font-weight: 700; color: #f1f6ff; }
.itc__subtitle { margin: 0; font-size: 12px; font-weight: 600; color: #a9c0e0; }
.itc__metrics { display: grid; gap: 6px; margin-top: 3px; }
.itc__metric {
  display: grid; gap: 3px; min-width: 0; padding: 6px 8px;
  background: #080f1d; border: 1px solid #1e2c44; border-radius: 4px;
}
.itc__metric small { font-size: 11px; color: #7f93b3; }
.itc__metric strong { font-size: 15px; font-weight: 700; color: #e6eefc; overflow-wrap: anywhere; }
.itc__metric strong.is-danger { color: #ff5b63; }
.itc__metric strong.is-accent { color: #22d3ee; }
.itc__rule { height: 1px; background: #24344e; }
.itc__fields { display: grid; grid-template-columns: 58px 1fr; gap: 4px 6px; margin: 0; font-size: 11px; }
.itc__fields dt { color: #7f93b3; }
.itc__fields dd { margin: 0; color: #b7cbe8; overflow-wrap: anywhere; }
.itc__sub {
  display: grid; gap: 4px; padding: 8px 10px;
  background: #0a1324; border-left: 2px solid var(--itc-accent); border-radius: 0 4px 4px 0;
}
.itc__sub-head { font-size: 12px; font-weight: 700; color: #dce8fb; padding-bottom: 5px; border-bottom: 1px solid #24344e; }
.itc__sub-list { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 3px; }
.itc__sub-list li { display: flex; gap: 5px; font-size: 11px; color: #7e93b3; line-height: 1.4; }
.itc__sub-list li.is-done { color: #cbd9ee; }
.itc__mark { flex: none; font-weight: 700; color: #8ea4c5; }
.itc__sub-list li.is-done .itc__mark { color: #6ee7b7; }
.itc__sub-foot { margin: 2px 0 0; font-size: 11px; color: #7488a6; }
.itc__footer {
  font-size: 11px; font-weight: 600; color: #f59e0b; text-align: center;
  border: 1px dashed #f59e0b; border-radius: 4px; padding: 5px 8px;
}
</style>
