<script setup lang="ts">
/** 7310 蓝方方案定型与成文 / 红方方案分析 / 综合评估分析三列任务节点的业务卡片展示。 */
import type { StageTaskCard } from "@/cloudmap/stageTaskCards";

defineProps<{
  card: StageTaskCard;
  active?: boolean;
}>();
</script>

<template>
  <button type="button" class="stc" :class="[`stc--${card.tone}`, { active }]">
    <div class="stc__top">
      <span class="stc__tag">
        <i class="stc__ordinal" aria-hidden="true">{{ card.ordinal }}</i>
        <span class="stc__tag-label">{{ card.tag }}</span>
      </span>
      <span class="stc__status" :class="`stc__status--${card.statusTone}`">{{ card.status }}</span>
    </div>
    <strong class="stc__title">{{ card.title }}</strong>
    <p class="stc__subtitle">{{ card.subtitle }}</p>
    <div class="stc__metrics" :style="{ gridTemplateColumns: `repeat(${card.metrics.length}, minmax(0, 1fr))` }">
      <div v-for="metric in card.metrics" :key="metric.label" class="stc__metric">
        <small>{{ metric.label }}</small>
        <strong :class="{
          'is-danger': metric.tone === 'danger',
          'is-accent': metric.tone === 'accent',
          'is-warning': metric.tone === 'warning',
        }">{{ metric.value }}</strong>
      </div>
    </div>
    <div class="stc__rule" aria-hidden="true"></div>
    <dl class="stc__fields">
      <template v-for="field in card.fields" :key="field.label">
        <dt>{{ field.label }}</dt>
        <dd>{{ field.value }}</dd>
      </template>
    </dl>
    <div class="stc__sub">
      <div class="stc__sub-head">{{ card.subTitle }}</div>
      <ul class="stc__sub-list">
        <li v-for="(item, index) in card.subItems" :key="index" :class="{ 'is-done': item.done }">
          <span class="stc__mark">{{ item.done ? '✓' : '○' }}</span>{{ item.text }}
        </li>
      </ul>
    </div>
    <template v-if="card.actions?.length">
      <div class="stc__footer-rule" aria-hidden="true"></div>
      <div class="stc__actions">
        <span v-for="(action, index) in card.actions" :key="action"
          :class="index === 0 ? 'stc__action-primary' : 'stc__action-link'">{{ action }}</span>
      </div>
    </template>
  </button>
</template>

<style scoped>
.stc {
  --stc-border: #64748b;
  --stc-accent: #94a3b8;
  --stc-tag: #94a3b8;
  display: grid; gap: 5px; width: 100%; align-content: start; text-align: left; font: inherit;
  padding: 9px 12px; border-radius: 8px;
  color: #e6eefc; background: #101b30;
  border: 1px solid var(--stc-border);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
  cursor: pointer; box-sizing: border-box;
}
.stc--blue { --stc-border: #3b82f6; --stc-accent: #3b82f6; --stc-tag: #60a5fa; }
.stc--red { --stc-border: #ef4444; --stc-accent: #ef4444; --stc-tag: #f87171; }
.stc:hover { filter: brightness(1.08); }
.stc.active { box-shadow: 0 0 0 1px var(--stc-accent), 0 4px 14px rgba(0, 0, 0, 0.32); }
.stc__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.stc__tag { display: inline-flex; align-items: center; gap: 5px; }
.stc__ordinal {
  font-style: normal; font-size: 11px; line-height: 16px; width: 16px; height: 16px;
  text-align: center; border-radius: 50%; color: #7f93b3; border: 1px solid #40526c;
}
.stc__tag-label {
  font-size: 11px; font-weight: 600; color: var(--stc-tag);
  border: 1px solid var(--stc-tag); border-radius: 4px; padding: 2px 7px;
}
.stc__status {
  font-size: 11px; color: #8fa4c4; border: 1px solid #354763;
  border-radius: 4px; padding: 2px 8px;
}
.stc__status--accent { color: #22d3ee; border-color: #26748a; }
.stc__status--success { color: #34d399; border-color: #287a5d; }
.stc__status--warning { color: #f59e0b; border-color: #946118; }
.stc__title { font-size: 14px; line-height: 1.3; font-weight: 700; color: #f1f6ff; }
.stc__subtitle { margin: 0; font-size: 12px; font-weight: 600; color: #a9c0e0; }
.stc__metrics { display: grid; gap: 5px; margin-top: 2px; }
.stc__metric {
  display: grid; gap: 3px; min-width: 0; padding: 5px 8px;
  background: #080f1d; border: 1px solid #1e2c44; border-radius: 4px;
}
.stc__metric small { font-size: 11px; color: #7f93b3; }
.stc__metric strong { font-size: 15px; font-weight: 700; color: #e6eefc; overflow-wrap: anywhere; }
.stc__metric strong.is-danger { color: #ff5b63; }
.stc__metric strong.is-accent { color: #22d3ee; }
.stc__metric strong.is-warning { color: #f59e0b; }
.stc__rule { height: 1px; background: #24344e; }
.stc__fields { display: grid; grid-template-columns: 58px 1fr; gap: 4px 6px; margin: 0; font-size: 11px; }
.stc__fields dt { color: #7f93b3; }
.stc__fields dd { margin: 0; color: #b7cbe8; overflow-wrap: anywhere; }
.stc__sub {
  display: grid; gap: 3px; padding: 6px 9px;
  background: #0a1324; border-left: 2px solid var(--stc-accent); border-radius: 0 4px 4px 0;
}
.stc__sub-head { font-size: 12px; font-weight: 700; color: #dce8fb; padding-bottom: 4px; border-bottom: 1px solid #24344e; }
.stc__sub-list { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 2px; }
.stc__sub-list li { display: flex; gap: 5px; font-size: 11px; color: #7e93b3; line-height: 1.4; }
.stc__sub-list li.is-done { color: #cbd9ee; }
.stc__mark { flex: none; font-weight: 700; color: #8ea4c5; }
.stc__sub-list li.is-done .stc__mark { color: #6ee7b7; }
.stc__footer-rule { height: 1px; border-top: 1px dashed var(--stc-border); }
.stc__actions { display: flex; align-items: center; gap: 12px; }
.stc__action-primary {
  font-size: 11px; font-weight: 700; color: #fff; background: #3b82f6;
  border-radius: 4px; padding: 5px 10px;
}
.stc__action-link { font-size: 11px; font-weight: 600; color: #8fa4c4; }
</style>
