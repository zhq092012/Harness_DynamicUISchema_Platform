<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import CloudMapDemoMap from "@/cloudmap/CloudMapDemoMap.vue";
import ReportRenderer from "@/runtime/ReportRenderer.vue";
import type { ReportDocument } from "@/schema/reportSchema";
import {
  activeArtifacts, archiveDemoRun, demoAnomalies, demoEvidence, demoRootIds, demoStages, restoreDemoSession,
  runDemoStage, selectDemoArtifact, setDemoBatch, stageInputs, type DemoArtifact,
} from "@/cloudmap/cloudMapDemo";
import { buildDemoDocument } from "@/cloudmap/cloudMapDemoDocuments";

const storageKey = "harness-component-demo:cloudmap-demo-v1";
function readSavedSession() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}
const session = ref(restoreDemoSession(readSavedSession()));
const firstIncomplete = demoStages.findIndex((_, index) => !activeArtifacts(session.value, index).length);
const stage = ref(firstIncomplete < 0 ? 6 : firstIncomplete);
const pane = ref<"step" | "object" | "source">("step");
const basketTab = ref<"current" | "pending" | "history">("current");
const focused = ref("");
const selectedRegion = ref<string | null>(null);
const collapsed = ref(false);
const question = ref("");
const answer = ref("");
const storageError = ref(false);
const graphPanel = ref<HTMLElement | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
const reader = ref<HTMLElement | null>(null);
const report = ref<ReportDocument | null>(null);
const exporting = ref(false);
const exportError = ref("");

watch(session, (value) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify(value));
    storageError.value = false;
  } catch {
    storageError.value = true;
  }
}, { deep: true, flush: "sync" });

const byRef = computed(() => new Map(session.value.artifacts.map((artifact) => [artifact.ref, artifact])));
const object = computed(() => byRef.value.get(focused.value));
const anomaly = computed(() => demoAnomalies.find((item) => item.id === focused.value));
const evidence = computed(() => object.value ? demoEvidence(demoRootIds(object.value)) : anomaly.value ? [anomaly.value] : []);
const highlightedIds = computed(() => evidence.value.map((item) => item.id));
const active = computed(() => demoStages[stage.value]);
const inputs = computed(() => stageInputs(session.value, stage.value));
const outputs = computed(() => activeArtifacts(session.value, stage.value));
const canRun = computed(() => stage.value === 0 ? session.value.batch.length > 0 : inputs.value.length > 0);
const history = computed(() => session.value.artifacts.filter((item) => item.stale).slice().reverse());
const basketItems = computed(() => demoAnomalies.filter((item) => basketTab.value === "current"
  ? session.value.batch.includes(item.id) : !session.value.batch.includes(item.id)));
const stepSummary = (index: number) => {
  const count = activeArtifacts(session.value, index).length;
  if (count) return `${count} 项产物`;
  if (session.value.artifacts.some((item) => item.stage === index && item.stale)) return "需更新";
  return index === 0 || activeArtifacts(session.value, index - 1).length ? "待执行" : "待上游";
};

const cardWidth = 204;
const columnWidth = 244;
const rowHeight = 124;
const graph = computed(() => {
  const batches = [
    demoAnomalies.filter((item) => session.value.batch.includes(item.id)),
    ...demoStages.map((_, index) => activeArtifacts(session.value, index)),
  ];
  const nodes = batches.flatMap((items, column) => items.map((item, row) => ({
    id: "ref" in item ? item.ref : item.id,
    item, x: column * columnWidth + 16, y: row * rowHeight + 50, column,
  })));
  const positions = new Map(nodes.map((item) => [item.id, item]));
  const edges = nodes.flatMap((target) => {
    if (!("sourceRefs" in target.item)) return [];
    return target.item.sourceRefs.flatMap((sourceRef) => {
      const from = positions.get(sourceRef);
      if (!from) return [];
      const x = from.x + cardWidth;
      const y = from.y + 49;
      const endY = target.y + 49;
      const middle = (x + target.x) / 2;
      return [{ id: sourceRef + ">" + target.id, source: sourceRef, target: target.id,
        path: `M ${x} ${y} C ${middle} ${y}, ${middle} ${endY}, ${target.x} ${endY}` }];
    });
  });
  const visibleColumns = Math.max(stage.value + 2, ...nodes.map((item) => item.column + 1));
  return { nodes, edges, visibleColumns, width: visibleColumns * columnWidth,
    height: Math.max(1, ...batches.map((items) => items.length)) * rowHeight + 52 };
});
const graphLabels = ["异常输入", ...demoStages.map((item) => item.label)];
const graphRelated = computed(() => {
  const ids = new Set([focused.value]);
  function addSources(id: string) {
    for (const source of byRef.value.get(id)?.sourceRefs ?? []) {
      if (!ids.has(source)) {
        ids.add(source);
        addSources(source);
      }
    }
  }
  addSources(focused.value);
  return ids;
});

async function focus(id: string, scroll = true) {
  focused.value = id;
  selectedRegion.value = null;
  pane.value = "object";
  question.value = "";
  answer.value = "";
  if (!scroll) return;
  await nextTick();
  const panel = graphPanel.value;
  const entry = graph.value.nodes.find((item) => item.id === id);
  if (panel && entry && (entry.x < panel.scrollLeft || entry.x + cardWidth > panel.scrollLeft + panel.clientWidth)) {
    panel.scrollTo({ left: Math.max(0, entry.x - 16), behavior: "smooth" });
  }
}

function focusRegion(id: string) {
  const item = demoAnomalies.find((entry) => entry.regionId === id && session.value.batch.includes(entry.id));
  if (item) void focus(item.id);
  else { focused.value = ""; pane.value = "object"; }
  selectedRegion.value = id;
}

function changeStage(index: number) {
  stage.value = index;
  pane.value = "step";
  question.value = "";
  answer.value = "";
  void nextTick(() => graphPanel.value?.scrollTo({ left: Math.max(0, index * columnWidth - 12), behavior: "smooth" }));
}

function execute() {
  const result = runDemoStage(session.value, stage.value);
  if (result.length) void focus(result[0].ref);
}

function startRun() {
  archiveDemoRun(session.value);
  focused.value = "";
  selectedRegion.value = null;
  basketTab.value = "current";
  changeStage(0);
}

function toggleInput(id: string, event: Event) {
  const checked = (event.target as HTMLInputElement).checked;
  setDemoBatch(session.value, id, checked);
  if (checked) basketTab.value = "current";
  void focus(id);
}

function localQuestion() {
  question.value = active.value.question;
  const item = object.value;
  if (item) {
    answer.value = `${item.name}（${item.ref}）。${item.summary} 引用 ${item.sourceRefs.join("、")}。待确认：${item.gap}`;
  } else if (anomaly.value) {
    answer.value = `${anomaly.value.summary} 观测时段 ${anomaly.value.window}，来源为${anomaly.value.source}。`;
  } else {
    answer.value = canRun.value ? `当前可执行「${active.value.label}」。完成后可选择产物复核引用与缺项。`
      : "请先在上一步选择输入产物，再执行当前步骤。";
  }
}

function openDocument(item: DemoArtifact) {
  report.value = buildDemoDocument(item, session.value.artifacts);
  exportError.value = "";
  dialog.value?.showModal();
  void nextTick(() => { if (reader.value) reader.value.scrollTop = 0; });
}

function jumpToSection(id: string) {
  const target = document.getElementById(`section-${id}`);
  target?.scrollIntoView({ block: "start", behavior: "smooth" });
}

async function exportReport() {
  if (!report.value || exporting.value) return;
  exporting.value = true;
  exportError.value = "";
  try {
    const { downloadCloudMapDemoDocx } = await import("@/cloudmap/exportCloudMapDemoDocx");
    await downloadCloudMapDemoDocx(report.value);
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : "DOCX 导出失败";
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <main class="cloudmap-demo" aria-label="云图七步演示">
    <header class="demo-header">
      <div><h2>云图分析</h2><p>北大西洋观测复核 · 内置演示 · 运行 {{ session.run }}</p></div>
      <button type="button" @click="startRun">新建运行</button>
    </header>
    <nav class="demo-steps" aria-label="分析步骤">
      <button v-for="(item, index) in demoStages" :key="item.id" type="button"
        :class="{ active: stage === index }" :aria-current="stage === index ? 'step' : undefined" @click="changeStage(index)">
        <span>{{ index + 1 }}</span><strong>{{ item.label }}</strong><small>{{ stepSummary(index) }}</small>
      </button>
    </nav>

    <div class="demo-workbench" :class="{ 'map-collapsed': collapsed }">
      <aside class="demo-panel demo-basket" aria-label="分析篮">
        <h3>分析篮</h3>
        <div class="demo-tabs">
          <button v-for="[value, label, count] in [
            ['current', '本次', session.batch.length], ['pending', '待分析', demoAnomalies.length - session.batch.length],
            ['history', '历史', history.length],
          ] as const" :key="value" type="button" :aria-pressed="basketTab === value" @click="basketTab = value">{{ label }} {{ count }}</button>
        </div>
        <div v-if="basketTab === 'history'" class="demo-stack">
          <p v-if="!history.length" class="demo-muted">暂无历史版本</p>
          <button v-for="item in history" :key="item.ref" type="button" class="demo-basket-card"
            :class="{ active: focused === item.ref }" @click="focus(item.ref)">
            <strong>{{ item.name }}</strong><small>{{ item.ref }} · 历史</small>
          </button>
        </div>
        <div v-else class="demo-stack">
          <p v-if="!basketItems.length" class="demo-muted">暂无{{ basketTab === 'current' ? '本次' : '待分析' }}异常</p>
          <div v-for="item in basketItems" :key="item.id" class="demo-basket-card" :class="{ active: focused === item.id }">
            <button type="button" @click="focus(item.id)">
              <strong>{{ item.name }}</strong><small>{{ item.id }} · {{ item.type }}</small>
            </button>
            <label><input type="checkbox" :checked="session.batch.includes(item.id)" @change="toggleInput(item.id, $event)" />本次输入</label>
          </div>
        </div>
        <p v-if="storageError" class="demo-muted" role="status">浏览器无法保存当前运行。刷新前请完成所需导出。</p>
      </aside>

      <section class="demo-panel demo-graph" aria-label="分析关系图">
        <div class="demo-graph-head"><h3>分析关系图</h3><button type="button" @click="graphPanel?.scrollTo({ left: 0, top: 0, behavior: 'smooth' })">回到输入</button></div>
        <div ref="graphPanel" class="demo-graph-scroll" tabindex="0" aria-label="可滚动的分析图">
          <div class="demo-graph-canvas" :style="{ width: graph.width + 'px', height: graph.height + 'px' }">
            <strong v-for="(label, index) in graphLabels.slice(0, graph.visibleColumns)" :key="label"
              class="demo-column-label" :style="{ left: index * columnWidth + 16 + 'px' }">{{ label }}</strong>
            <svg class="demo-edges" :width="graph.width" :height="graph.height" aria-hidden="true">
              <path v-for="edge in graph.edges" :key="edge.id" :d="edge.path"
                :class="{ related: graphRelated.has(edge.source) && graphRelated.has(edge.target) }" />
            </svg>
            <button v-for="entry in graph.nodes" :key="entry.id" type="button" class="demo-graph-card"
              :class="{ active: focused === entry.id, related: graphRelated.has(entry.id) }"
              :style="{ left: entry.x + 'px', top: entry.y + 'px', width: cardWidth + 'px' }"
              :aria-pressed="focused === entry.id" @click="focus(entry.id, false)">
              <small>{{ 'level' in entry.item ? entry.item.level : entry.item.type }}</small>
              <strong>{{ entry.item.name }}</strong>
              <span>{{ entry.id }}</span>
            </button>
          </div>
        </div>
      </section>

      <aside class="demo-panel demo-inspector" aria-label="右侧检查器">
        <div class="demo-tabs">
          <button v-for="[value, label] in [['step', '步骤'], ['object', '对象'], ['source', '知识溯源']] as const"
            :key="value" type="button" :aria-pressed="pane === value" @click="pane = value">{{ label }}</button>
        </div>
        <section v-if="pane === 'step'" class="demo-stack">
          <h3>{{ active.label }}</h3>
          <p class="demo-muted">{{ stage === 0 ? '从分析篮选择至少一条异常。'
            : stage >= 4 ? '从上一步选择一项产物。' : '从上一步选择一项或多项产物。' }}</p>
          <p v-if="stage === 0">{{ session.batch.length }} 条异常已选</p>
          <ul v-else class="demo-ref-list">
            <li v-for="item in activeArtifacts(session, stage - 1)" :key="item.ref">
              <label><input :type="stage >= 4 ? 'radio' : 'checkbox'" name="stage-input"
                :checked="session.selected.includes(item.ref)"
                @change="selectDemoArtifact(session, item, ($event.target as HTMLInputElement).checked)" />{{ item.name }}</label>
            </li>
          </ul>
          <button class="demo-primary" type="button" :disabled="!canRun" @click="execute">{{ outputs.length ? '重新执行' : active.action }}</button>
          <button v-for="item in outputs" :key="item.ref" type="button" class="demo-text-btn" @click="focus(item.ref)">{{ item.name }} →</button>
        </section>
        <section v-else-if="pane === 'object'" class="demo-stack">
          <template v-if="object">
            <small class="demo-muted">{{ object.ref }} · {{ object.stale ? '历史版本' : object.status }}</small>
            <h3>{{ object.name }}</h3><p>{{ object.summary }}</p>
            <dl>
              <template v-for="[label, value] in object.fields" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
              <dt>来源异常</dt><dd>{{ object.anomaly.replaceAll(',', ' / ') }}</dd>
              <dt>待确认</dt><dd>{{ object.gap }}</dd>
            </dl>
            <button v-if="object.stage < 6 && !object.stale" type="button" class="demo-primary"
              @click="selectDemoArtifact(session, object, true); changeStage(object.stage + 1)">选为下一步输入</button>
            <button v-if="object.stage >= 4" type="button" class="demo-primary" @click="openDocument(object)">预览完整文书</button>
            <h4 v-if="object.children.length">组内产出</h4>
            <details v-for="item in object.children" :key="item.id">
              <summary>{{ item.section }} · {{ item.name }}</summary>
              <dl><template v-for="[label, value] in item.fields" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template></dl>
            </details>
          </template>
          <template v-else-if="anomaly">
            <small class="demo-muted">{{ anomaly.id }} · {{ anomaly.type }}</small>
            <h3>{{ anomaly.name }}</h3><p>{{ anomaly.summary }}</p>
            <dl><dt>区域</dt><dd>{{ anomaly.regionId }}</dd><dt>时段</dt><dd>{{ anomaly.window }}</dd>
              <dt>装备</dt><dd>{{ anomaly.equipment.join('、') }}</dd><dt>来源</dt><dd>{{ anomaly.source }}</dd></dl>
          </template>
          <template v-else-if="selectedRegion"><h3>{{ selectedRegion }} · 演示区域</h3><p>在当前分析篮中暂无对应观测。</p></template>
          <p v-else class="demo-muted">请选择一个异常或步骤产物</p>
        </section>
        <section v-else class="demo-stack">
          <h3>知识溯源</h3>
          <template v-if="object">
            <p>{{ object.source }}</p><h4>直接上游</h4>
            <button v-for="id in object.sourceRefs" :key="id" type="button" class="demo-text-btn" @click="focus(id)">
              {{ byRef.get(id)?.name ?? demoAnomalies.find((item) => item.id === id)?.name ?? id }} · {{ id }}
            </button>
          </template>
          <h4 v-if="evidence.length">观测证据</h4>
          <div v-for="item in evidence" :key="item.id" class="demo-source">
            <button type="button" class="demo-text-btn" @click="focus(item.id)">{{ item.id }} · {{ item.name }}</button>
            <small>{{ item.source }} · {{ item.window }}</small><p>{{ item.summary }}</p>
          </div>
          <p v-if="!evidence.length" class="demo-muted">请选择对象以查看它引用的观测</p>
        </section>
        <section class="demo-qa demo-stack">
          <h4>本地问答</h4>
          <button type="button" class="demo-text-btn" @click="localQuestion">{{ active.question }}</button>
          <p v-if="question" role="status">{{ answer }}</p>
        </section>
      </aside>

      <div class="demo-map">
        <CloudMapDemoMap v-model:collapsed="collapsed" :selected-ids="highlightedIds" :region-id="selectedRegion"
          @anomaly="focus($event)" @region="focusRegion" />
      </div>
    </div>

    <dialog ref="dialog" class="demo-dialog" aria-labelledby="demo-document-title" @close="report = null">
      <template v-if="report">
        <header>
          <div><h2 id="demo-document-title">{{ report.metadata.title }}</h2><small>{{ report.metadata.reportNo }}</small></div>
          <button type="button" class="demo-primary" :disabled="exporting" @click="exportReport">{{ exporting ? '导出中…' : '下载 DOCX' }}</button>
          <button type="button" @click="dialog?.close()">关闭</button>
        </header>
        <p v-if="exportError" class="demo-export-error" role="alert">{{ exportError }}</p>
        <div class="demo-reader">
          <nav aria-label="文书目录">
            <button v-for="section in report.sections" :key="section.id" type="button" @click="jumpToSection(section.id)">{{ section.title }}</button>
          </nav>
          <div ref="reader" class="demo-reader-body"><ReportRenderer :document="report" /></div>
        </div>
      </template>
    </dialog>
  </main>
</template>

<style scoped>
.cloudmap-demo { --demo-accent: var(--color-primary); min-height: 0; min-width: 0; flex: 1; display: flex; flex-direction: column; color: var(--color-text-primary); gap: 9px; overflow: hidden; font-size: 13px; }
.cloudmap-demo :is(h2,h3,h4,p,dl,ul) { margin: 0; }
.cloudmap-demo button { font: inherit; color: inherit; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 5px; padding: 6px 9px; cursor: pointer; }
.cloudmap-demo :deep(.report-renderer) { font-size: 14px; }
.cloudmap-demo button:hover:not(:disabled), .cloudmap-demo button.active { border-color: var(--demo-accent); }
.cloudmap-demo button:disabled { opacity: 0.5; cursor: default; }
.cloudmap-demo .demo-primary { color: #fff; background: var(--demo-accent); border-color: var(--demo-accent); font-weight: 650; }
.demo-header, .demo-graph-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.demo-header h2 { font-size: 17px; }
.demo-header p { color: var(--color-text-secondary); font-size: 12px; }
.demo-steps { display: grid; grid-template-columns: repeat(7, minmax(105px, 1fr)); gap: 5px; overflow-x: auto; }
.demo-steps button { display: grid; grid-template-columns: 22px 1fr; gap: 3px; text-align: left; align-items: center; }
.demo-steps button.active { background: color-mix(in srgb, var(--demo-accent) 12%, var(--color-surface)); }
.demo-steps button span { grid-row: span 2; align-self: start; width: 18px; height: 18px; border: 1px solid var(--color-border-strong); border-radius: 50%; text-align: center; font-size: 11px; line-height: 17px; }
.demo-steps button.active span { background: var(--demo-accent); border-color: var(--demo-accent); color: #fff; }
.demo-steps button small, .demo-muted, .demo-source small { color: var(--color-text-secondary); }
.demo-workbench { display: grid; grid-template-columns: minmax(152px, 0.58fr) minmax(235px, 2fr) minmax(205px, 0.85fr) minmax(264px, 1.35fr); gap: 6px; flex: 1; min-height: 0; }
.demo-workbench.map-collapsed { grid-template-columns: minmax(152px, 0.48fr) minmax(235px, 2fr) minmax(225px, 0.75fr) 43px; }
.demo-panel { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: 7px; min-width: 0; min-height: 0; overflow: auto; }
.demo-panel h3 { font-size: 14px; }
.demo-panel h4 { font-size: 12px; }
.demo-basket, .demo-inspector { display: flex; flex-direction: column; gap: 10px; padding: 10px; }
.demo-tabs { display: flex; flex-wrap: wrap; gap: 4px; flex: none; }
.demo-tabs button { font-size: 11px; padding: 4px 6px; }
.demo-tabs button[aria-pressed="true"] { border-color: var(--demo-accent); color: var(--demo-accent); }
.demo-stack { display: flex; flex-direction: column; flex: none; gap: 8px; overflow-wrap: anywhere; }
.demo-basket-card { border: 1px solid var(--color-border); border-left: 2px solid var(--color-warning, #bd7718); border-radius: 5px; background: var(--color-surface-muted); }
.demo-basket-card.active { border-color: var(--demo-accent); }
.demo-basket-card > button, button.demo-basket-card { text-align: left; width: 100%; }
.demo-basket-card > button { border: 0; background: transparent; }
.demo-basket-card strong, .demo-basket-card small { display: block; }
.demo-basket-card small { margin-top: 3px; color: var(--color-text-secondary); }
.demo-basket-card label { display: flex; align-items: center; gap: 4px; font-size: 11px; padding: 0 6px 5px; }
.demo-graph { display: flex; flex-direction: column; overflow: hidden; }
.demo-graph-head { padding: 7px 9px; border-bottom: 1px solid var(--color-border); }
.demo-graph-scroll { flex: 1; min-height: 0; overflow: auto; background-color: var(--color-surface-muted); background-image: radial-gradient(var(--color-border) 0.75px, transparent 0.75px); background-size: 15px 15px; }
.demo-graph-canvas { position: relative; }
.demo-column-label { position: absolute; top: 16px; color: var(--color-text-secondary); }
.demo-edges { position: absolute; inset: 0; pointer-events: none; }
.demo-edges path { fill: none; stroke: var(--color-border-strong); stroke-width: 2; }
.demo-edges path.related { stroke: var(--demo-accent); stroke-width: 3; }
.cloudmap-demo .demo-graph-card { height: 98px; position: absolute; display: grid; gap: 3px; align-content: center; text-align: left; border-inline-start: 3px solid var(--color-border-strong); overflow: hidden; }
.demo-graph-card small,.demo-graph-card span { color: var(--color-text-secondary); font-size: 11px; }
.cloudmap-demo .demo-graph-card.related { border-inline-start-color: var(--demo-accent); }
.demo-inspector dl { display: grid; grid-template-columns: minmax(72px, 1fr) 1.45fr; gap: 6px; padding: 8px 0; border-top: 1px solid var(--color-border); }
.demo-inspector dt { color: var(--color-text-secondary); }
.demo-inspector dd { margin: 0; }
.demo-inspector details { padding: 6px; border: 1px solid var(--color-border); border-radius: 4px; }
.demo-inspector summary { cursor: pointer; }
.demo-ref-list { list-style: none; padding: 0; display: grid; gap: 6px; }
.demo-ref-list label { display: flex; gap: 4px; align-items: flex-start; }
.cloudmap-demo .demo-text-btn { text-align: left; overflow-wrap: anywhere; }
.demo-qa, .demo-source { padding-top: 10px; border-top: 1px solid var(--color-border); }
.demo-source small { display: block; margin: 5px 0; }
.demo-map { min-width: 0; min-height: 0; overflow: hidden; }
.demo-dialog { position: fixed; inset: 0; width: min(1220px, 94vw); height: 88vh; padding: 0; border: 1px solid var(--color-border); border-radius: 8px; color: var(--color-text-primary); background: var(--color-surface); overflow: hidden; }
.demo-dialog[open] { display: flex; flex-direction: column; }
.demo-dialog::backdrop { background: #0b132785; }
.demo-dialog header { display: flex; align-items: center; gap: 8px; padding: 12px 18px; border-bottom: 1px solid var(--color-border); }
.demo-dialog header > div { flex: 1; }
.demo-dialog h2 { font-size: 17px; }
.demo-reader { display: grid; grid-template-columns: minmax(155px, 230px) minmax(0, 1fr); flex: 1; min-height: 0; }
.demo-reader nav, .demo-reader-body { overflow: auto; min-height: 0; padding: 12px; }
.demo-reader nav { border-right: 1px solid var(--color-border); display: flex; flex-direction: column; gap: 4px; }
.demo-reader nav button { text-align: left; flex-shrink: 0; }
.demo-export-error { color: var(--color-danger); padding: 8px 16px; }
@media (max-width: 1050px) {
  .demo-workbench, .demo-workbench.map-collapsed { grid-template-columns: 160px minmax(200px, 1fr) 220px; grid-template-rows: minmax(285px, 1fr) 380px; overflow: auto; }
  .demo-map { grid-column: 1 / -1; grid-row: 2; }
  .map-collapsed { grid-template-rows: minmax(285px, 1fr) 100px !important; }
  .map-collapsed .demo-map { width: 43px; justify-self: end; }
}
@media (max-width: 660px) {
  .demo-workbench, .demo-workbench.map-collapsed { grid-template-columns: 125px minmax(170px, 1fr); grid-template-rows: 275px 230px 380px; }
  .demo-inspector { grid-column: 1 / -1; }
  .demo-map { grid-row: 3; }
  .demo-workbench.map-collapsed { grid-template-rows: 275px 230px 100px !important; }
  .demo-reader { grid-template-columns: 105px minmax(0, 1fr); }
}
</style>
