<script setup lang="ts">
/** 7310 蓝方行动计划分析阶段子任务节点的业务卡片展示（仅该阶段使用）。 */
import type { BlueActionCard } from "@/cloudmap/blueActionCards";

defineProps<{
  card: BlueActionCard;
  active?: boolean;
}>();
</script>

<template>
  <button type="button" class="bac" :class="{ active }">
    <div class="bac__top">
      <span class="bac__tag">
        <i class="bac__ordinal" aria-hidden="true">{{ card.ordinal }}</i>
        <span class="bac__tag-label">{{ card.tag }}</span>
      </span>
      <span class="bac__status" :class="`bac__status--${card.statusTone}`">{{ card.status }}</span>
    </div>
    <strong class="bac__title">{{ card.title }}</strong>
    <p class="bac__subtitle">{{ card.subtitle }}</p>
    <div class="bac__metrics" :style="{ gridTemplateColumns: `repeat(${card.metrics.length}, minmax(0, 1fr))` }">
      <div v-for="metric in card.metrics" :key="metric.label" class="bac__metric">
        <small>{{ metric.label }}</small>
        <strong :class="{ 'is-danger': metric.tone === 'danger', 'is-accent': metric.tone === 'accent' }">{{ metric.value }}</strong>
      </div>
    </div>
    <div class="bac__rule" aria-hidden="true"></div>
    <div class="bac__gap"><span>缺口与阻断</span><strong>{{ card.gap }}</strong></div>
    <div class="bac__sub">
      <div class="bac__sub-head">{{ card.subTitle }}</div>
      <ul class="bac__sub-list">
        <li v-for="(item, index) in card.subItems" :key="index" :class="{ 'is-done': item.done }">
          <span class="bac__mark">{{ item.done ? '✓' : '○' }}</span>{{ item.text }}
        </li>
      </ul>
      <p v-if="card.subFoot" class="bac__sub-foot">{{ card.subFoot }}</p>
    </div>
  </button>
</template>

<style scoped>
.bac {
  --bac-accent: #22d3ee;
  display: grid; gap: 7px; width: 100%; align-content: start; text-align: left; font: inherit;
  padding: 11px 12px; border-radius: 8px;
  color: #e6eefc; background: #101b30;
  border: 1px solid var(--bac-accent);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
  cursor: pointer; box-sizing: border-box;
}
.bac:hover { filter: brightness(1.08); }
.bac.active { box-shadow: 0 0 0 1px var(--bac-accent), 0 4px 14px rgba(0, 0, 0, 0.32); }
.bac__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.bac__tag { display: inline-flex; align-items: center; gap: 5px; }
.bac__ordinal {
  font-style: normal; font-size: 11px; line-height: 16px; width: 16px; height: 16px;
  text-align: center; border-radius: 50%; color: #6f8ba8; border: 1px solid #334a66;
}
.bac__tag-label {
  font-size: 11px; font-weight: 600; color: #22d3ee;
  border: 1px solid #22d3ee; border-radius: 4px; padding: 2px 7px;
}
.bac__status {
  font-size: 11px; color: #8fa4c4; border: 1px solid #354763;
  border-radius: 4px; padding: 2px 8px;
}
.bac__status--accent { color: #22d3ee; border-color: #26748a; }
.bac__status--success { color: #34d399; border-color: #287a5d; }
.bac__title { font-size: 15px; line-height: 1.3; font-weight: 700; color: #f1f6ff; }
.bac__subtitle { margin: 0; font-size: 12px; font-weight: 600; color: #a9c0e0; }
.bac__metrics { display: grid; gap: 6px; margin-top: 3px; }
.bac__metric {
  display: grid; gap: 3px; min-width: 0; padding: 6px 8px;
  background: #080f1d; border: 1px solid #1e2c44; border-radius: 4px;
}
.bac__metric small { font-size: 11px; color: #7f93b3; }
.bac__metric strong { font-size: 15px; font-weight: 700; color: #e6eefc; overflow-wrap: anywhere; }
.bac__metric strong.is-danger { color: #ff5b63; }
.bac__metric strong.is-accent { color: #22d3ee; }
.bac__rule { height: 1px; background: #24344e; }
.bac__gap { display: flex; align-items: baseline; gap: 8px; font-size: 11px; }
.bac__gap span { color: #7f93b3; }
.bac__gap strong { color: #b7cbe8; font-weight: 700; }
.bac__sub {
  display: grid; gap: 4px; padding: 8px 10px;
  background: #0a1324; border-left: 2px solid var(--bac-accent); border-radius: 0 4px 4px 0;
}
.bac__sub-head { font-size: 12px; font-weight: 700; color: #dce8fb; padding-bottom: 5px; border-bottom: 1px solid #24344e; }
.bac__sub-list { list-style: none; margin: 2px 0 0; padding: 0; display: grid; gap: 3px; }
.bac__sub-list li { display: flex; gap: 5px; font-size: 11px; color: #7e93b3; line-height: 1.4; }
.bac__sub-list li.is-done { color: #cbd9ee; }
.bac__mark { flex: none; font-weight: 700; color: #8ea4c5; }
.bac__sub-list li.is-done .bac__mark { color: #6ee7b7; }
.bac__sub-foot { margin: 2px 0 0; font-size: 11px; color: #7488a6; }
</style>
