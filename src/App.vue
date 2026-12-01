<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { createAgentClient, describeAgentClientMode } from "@/agent/createAgentClient";
import {
  satelliteInventory,
  satelliteOverview,
  satelliteTypeStats,
} from "@/data/mockData";
import SchemaRenderer from "@/runtime/SchemaRenderer.vue";
import {
  DEFAULT_UI_SCHEMA_JSON,
  parseUiSchema,
  type ParseUiSchemaResult,
  type UISchema,
} from "@/schema/uiSchema";

/** 是否需要升级到含图表/表格/事件联动的默认 Schema */
function needsSchemaUpgrade(raw: string): boolean {
  if (
    !raw.includes('"bar-chart"') &&
    !raw.includes('"data-table"') &&
    raw.includes('"metric-card"')
  ) {
    return true;
  }
  if (raw.includes('"bar-chart"') && !raw.includes('"events"')) {
    return true;
  }
  if (
    raw.includes("satelliteInventory") &&
    raw.includes('"path": "rows"') &&
    raw.includes('"data-table"')
  ) {
    return true;
  }
  if (raw.includes("satelliteTypeDistribution") || raw.includes("satelliteList")) {
    return true;
  }
  if (raw.includes("selectedRow") && !raw.includes("selectedRowId")) {
    return true;
  }
  return false;
}

/** Harness Agent 客户端（Mock 或 HTTP） */
const agentClient = createAgentClient();
const agentClientMode = describeAgentClientMode();

/** 用户自然语言需求 */
const naturalLanguageInput = ref(
  "生成卫星态势页面：展示总数、正常数、异常数三个指标；用柱状图按类型筛选卫星；下方表格列出卫星并支持点击高亮与清除筛选。",
);

/** 多轮会话 ID */
const conversationId = ref(
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `conv-${Date.now()}`,
);

/** Agent 生成状态 */
const generateStatus = ref<"idle" | "loading" | "success" | "error">("idle");
const agentStatusMessage = ref("");

/** Agent 返回的 UI Schema 展示（主路径只读；高级模式可编辑） */
const schemaText = ref(DEFAULT_UI_SCHEMA_JSON);
const schemaAdvancedEdit = ref(false);

/** 当前用于渲染的 Schema（结构变更才替换；不含业务数据） */
const activeSchema = ref<UISchema | null>(null);

/** 最近一次校验结果（底部状态栏） */
const lastParseResult = ref<ParseUiSchemaResult | null>(null);

/** 防抖定时器 id */
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * 当 id/type/bindings 结构一致时合并 Schema 元数据，避免 remount。
 *
 * @param next - 新解析的 Schema
 */
function commitSchema(next: UISchema): void {
  const current = activeSchema.value;
  const sameStructure =
    current &&
    current.version === next.version &&
    current.components.length === next.components.length &&
    current.components.every(
      (c, i) =>
        c.id === next.components[i]?.id &&
        c.type === next.components[i]?.type,
    );

  if (sameStructure && current) {
    current.title = next.title;
    for (let i = 0; i < next.components.length; i++) {
      const targetProps = current.components[i].props as Record<string, unknown>;
      const sourceProps = next.components[i].props;
      Object.keys(targetProps).forEach((k) => {
        if (!(k in sourceProps)) delete targetProps[k];
      });
      Object.assign(targetProps, sourceProps);

      const nextBindings = next.components[i].bindings;
      if (nextBindings) {
        current.components[i].bindings = JSON.parse(JSON.stringify(nextBindings));
      } else {
        delete current.components[i].bindings;
      }

      const nextEvents = next.components[i].events;
      if (nextEvents) {
        current.components[i].events = JSON.parse(JSON.stringify(nextEvents));
      } else {
        delete current.components[i].events;
      }
    }
    return;
  }

  activeSchema.value = JSON.parse(JSON.stringify(next)) as UISchema;
}

/**
 * 将编辑器内容解析并应用到渲染区。
 *
 * @param applyToView - 是否写入 activeSchema
 */
function applySchemaFromText(applyToView = true): void {
  const result = parseUiSchema(schemaText.value);
  lastParseResult.value = result;

  if (result.success && applyToView) {
    commitSchema(result.data);
  }
}

/** 用户点击「渲染」 */
function onRenderClick(): void {
  applySchemaFromText(true);
}

/** 加载含 BarChart / DataTable 的默认 Schema（本地演示，不经 Agent） */
function onLoadDefaultSchema(): void {
  schemaText.value = DEFAULT_UI_SCHEMA_JSON;
  applySchemaFromText(true);
  agentStatusMessage.value = "已加载本地默认 Schema（未调用 Agent）";
}

/**
 * 调用 Harness Qwen3 Agent 生成/更新整页 UI Schema（多轮携带 currentSchema）。
 */
async function onGenerateFromNaturalLanguage(): Promise<void> {
  const message = naturalLanguageInput.value.trim();
  if (!message) {
    agentStatusMessage.value = "请输入自然语言需求";
    generateStatus.value = "error";
    return;
  }

  generateStatus.value = "loading";
  agentStatusMessage.value = "正在请求 Harness Agent…";

  const result = await agentClient.generatePage({
    message,
    conversationId: conversationId.value,
    currentSchema: schemaText.value.trim() ? schemaText.value : null,
  });

  if (result.conversationId) {
    conversationId.value = result.conversationId;
  }

  if (!result.success || !result.uiSchemaText) {
    generateStatus.value = "error";
    agentStatusMessage.value =
      result.error ??
      result.assistantMessage ??
      `Agent 未返回有效 Schema（模式: ${result.adapterMode}）`;
    return;
  }

  schemaText.value = result.uiSchemaText;
  schemaAdvancedEdit.value = false;
  applySchemaFromText(true);

  const parseOk = lastParseResult.value?.success ?? false;
  generateStatus.value = parseOk ? "success" : "error";
  agentStatusMessage.value = parseOk
    ? result.assistantMessage ?? "Agent 已返回 UI Schema，校验通过并完成渲染"
  : `Agent 已返回 Schema，但校验失败：${lastParseResult.value && !lastParseResult.value.success ? lastParseResult.value.errors.join("；") : "未知"}`;
}

/** 开始新会话 */
function onNewConversation(): void {
  conversationId.value =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `conv-${Date.now()}`;
  agentStatusMessage.value = `新会话：${conversationId.value}`;
  generateStatus.value = "idle";
}

/**
 * Schema 文本变更后自动刷新（防抖）；合法 JSON 则更新渲染区。
 */
watch(schemaText, () => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const result = parseUiSchema(schemaText.value);
    lastParseResult.value = result;
    if (result.success) {
      commitSchema(result.data);
    }
  }, 400);
});

/** 初始加载：若为旧版缓存 Schema 则自动升级到最新默认 */
if (needsSchemaUpgrade(schemaText.value)) {
  schemaText.value = DEFAULT_UI_SCHEMA_JSON;
}
applySchemaFromText(true);

const validationSummary = computed(() => {
  const r = lastParseResult.value;
  if (!r) return { ok: false, message: "尚未校验" };
  if (r.success) return { ok: true, message: "校验通过" };
  return { ok: false, message: r.errors.join("；") };
});

const generateStatusLabel = computed(() => {
  const map = {
    idle: "待命",
    loading: "生成中…",
    success: "成功",
    error: "失败",
  } as const;
  return map[generateStatus.value];
});

const componentCount = computed(() => activeSchema.value?.components.length ?? 0);

const componentTypes = computed(() => {
  if (!activeSchema.value) return [];
  const types = new Set(activeSchema.value.components.map((c) => c.type));
  return [...types].sort();
});

function getCommStatRow(): Record<string, unknown> | undefined {
  return satelliteTypeStats.rows.find((row) => row.category === "通信");
}

function getSat001Row(): Record<string, unknown> | undefined {
  return satelliteInventory.rows.find((row) => row.id === "SAT-001");
}

/** Mock 表单：覆盖 MetricCard / BarChart / DataTable 绑定的 DataSource */
const mockForm = ref({
  total: satelliteOverview.total,
  normal: satelliteOverview.normal,
  abnormal: satelliteOverview.abnormal,
  coverage: satelliteOverview.coverage,
  commCount: Number(getCommStatRow()?.count ?? 42),
  sat001Status: String(getSat001Row()?.status ?? "正常"),
});

/**
 * 将表单值写入 Mock DataSource（不修改 Schema JSON）。
 */
function applyMockDataFromForm(): void {
  satelliteOverview.total = Number(mockForm.value.total);
  satelliteOverview.normal = Number(mockForm.value.normal);
  satelliteOverview.abnormal = Number(mockForm.value.abnormal);
  satelliteOverview.coverage = Number(mockForm.value.coverage);

  const commRow = getCommStatRow();
  if (commRow) {
    commRow.count = Number(mockForm.value.commCount);
  }

  const sat001 = getSat001Row();
  if (sat001) {
    sat001.status = String(mockForm.value.sat001Status);
  }
}

/**
 * 一键验收：仅改 DataSource（如 total → 150），Schema 保持绑定 path 不变。
 */
function onPresetMockUpdate(): void {
  mockForm.value = {
    total: 150,
    normal: 115,
    abnormal: 8,
    coverage: 97.2,
    commCount: 55,
    sat001Status: "维护中",
  };
  applyMockDataFromForm();
}
</script>

<template>
  <div class="app">
    <header class="app__top">
      <h1 class="app__title">Harness UI 自然语言建站</h1>
      <p class="app__hint">
        用自然语言描述页面即可；Qwen3 Harness Agent 负责选择组件、绑定 DataSource、配置 Action。
        前端仅转发 <code>message / conversationId / currentSchema</code>，不拼接 Prompt 或生成事件逻辑。
        当前 Agent：<code>{{ agentClientMode }}</code>
      </p>
    </header>

    <section class="app__nl" aria-label="自然语言需求">
      <label class="app__nl-label" for="nl-input">自然语言需求</label>
      <textarea
        id="nl-input"
        v-model="naturalLanguageInput"
        class="app__nl-textarea"
        rows="3"
        placeholder="例如：在现有页面增加一张异常卫星指标卡…"
      />
      <div class="app__actions">
        <button
          type="button"
          class="app__btn app__btn--primary"
          :disabled="generateStatus === 'loading'"
          @click="onGenerateFromNaturalLanguage"
        >
          生成页面
        </button>
        <button type="button" class="app__btn" :disabled="generateStatus === 'loading'" @click="onNewConversation">
          新会话
        </button>
        <button type="button" class="app__btn" @click="onLoadDefaultSchema">本地默认页（不经 Agent）</button>
      </div>
      <p class="app__agent-status" :class="generateStatus === 'error' ? 'app__err' : ''">
        状态：{{ generateStatusLabel }} · 会话 {{ conversationId.slice(0, 8) }}…
        <span v-if="agentStatusMessage"> — {{ agentStatusMessage }}</span>
      </p>
    </section>

    <div class="app__main">
      <aside class="app__panel app__panel--editor" aria-label="Agent Schema 与 Mock 数据">
        <div class="app__panel-head">
          <h2>Agent 返回的 UI Schema</h2>
          <label class="app__switch">
            <input v-model="schemaAdvancedEdit" type="checkbox" />
            高级：手动编辑 JSON
          </label>
        </div>
        <textarea
          v-model="schemaText"
          class="app__textarea"
          spellcheck="false"
          :readonly="!schemaAdvancedEdit"
          aria-label="UI Schema（Agent 输出）"
        />
        <div class="app__actions">
          <button type="button" class="app__btn" @click="onRenderClick">重新校验并渲染</button>
        </div>

        <div class="app__mock" aria-label="Mock DataSource 编辑">
          <h3 class="app__mock-title">Mock DataSource（Metric / Chart / Table）</h3>
          <div class="app__mock-grid">
            <label class="app__field">
              <span>卫星总数 total · 卡片</span>
              <input v-model.number="mockForm.total" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>正常数量 normal · 卡片</span>
              <input v-model.number="mockForm.normal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>异常数量 abnormal · 卡片</span>
              <input v-model.number="mockForm.abnormal" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>覆盖率 coverage · 卡片</span>
              <input v-model.number="mockForm.coverage" type="number" step="0.1" min="0" max="100" />
            </label>
            <label class="app__field">
              <span>通信数量 commCount · 柱状图</span>
              <input v-model.number="mockForm.commCount" type="number" min="0" />
            </label>
            <label class="app__field">
              <span>SAT-001 状态 · 表格</span>
              <input v-model="mockForm.sat001Status" type="text" />
            </label>
          </div>
          <div class="app__actions">
            <button type="button" class="app__btn" @click="applyMockDataFromForm">应用 Mock 数据</button>
            <button type="button" class="app__btn" @click="onPresetMockUpdate">
              修改数据（验收：total=150）
            </button>
          </div>
          <p class="app__patch-note">
            点击「应用 Mock 数据」会同时写入 satelliteOverview、satelliteTypeStats、satelliteInventory；
            Schema 不变，MetricCard / BarChart / DataTable 经 BindingEngine 自动刷新。
          </p>
        </div>
      </aside>

      <section class="app__panel app__panel--preview" aria-label="渲染预览">
        <div class="app__panel-head">
          <h2>实时渲染</h2>
        </div>
        <div class="app__preview-body">
          <SchemaRenderer v-if="activeSchema" :schema="activeSchema" />
          <p v-else class="app__empty">请输入合法 Schema 后点击「渲染」</p>
        </div>
      </section>
    </div>

    <footer class="app__status" aria-live="polite">
      <div class="app__status-item">
        <span class="app__status-label">Agent</span>
        <span>{{ generateStatusLabel }}</span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">Schema 校验</span>
        <span :class="validationSummary.ok ? 'app__ok' : 'app__err'">
          {{ validationSummary.message }}
        </span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">组件数量</span>
        <span>{{ componentCount }}</span>
      </div>
      <div class="app__status-item">
        <span class="app__status-label">组件类型</span>
        <span>{{ componentTypes.length ? componentTypes.join(", ") : "—" }}</span>
      </div>
    </footer>
  </div>
</template>

<style>
body {
  margin: 0;
  font-family:
    system-ui,
    -apple-system,
    "Segoe UI",
    Roboto,
    "Helvetica Neue",
    Arial,
    sans-serif;
  background: #e8eef4;
  color: #0f172a;
}

code {
  font-size: 0.88em;
  padding: 2px 6px;
  background: #e2e8f0;
  border-radius: 4px;
}
</style>

<style scoped>
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  max-width: 1280px;
  margin: 0 auto;
  padding: 20px 20px 16px;
  box-sizing: border-box;
}

.app__top {
  margin-bottom: 12px;
}

.app__nl {
  background: #fff;
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 14px;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
}

.app__nl-label {
  display: block;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 8px;
}

.app__nl-textarea {
  width: 100%;
  min-height: 72px;
  resize: vertical;
  font-size: 14px;
  line-height: 1.5;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  box-sizing: border-box;
  font-family: inherit;
}

.app__agent-status {
  margin: 10px 0 0;
  font-size: 12px;
  color: #475569;
  line-height: 1.45;
}

.app__panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.app__panel-head h2 {
  margin: 0;
}

.app__switch {
  font-size: 12px;
  color: #64748b;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}

.app__textarea[readonly] {
  background: #f8fafc;
  color: #334155;
}

.app__title {
  margin: 0 0 6px;
  font-size: 22px;
  font-weight: 600;
}

.app__hint {
  margin: 0;
  font-size: 13px;
  color: #475569;
  line-height: 1.5;
}

.app__main {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  min-height: 420px;
}

@media (max-width: 900px) {
  .app__main {
    grid-template-columns: 1fr;
  }
}

.app__panel {
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.app__panel-head h2 {
  font-size: 15px;
  font-weight: 600;
}

.app__textarea {
  flex: 1;
  min-height: 220px;
  width: 100%;
  resize: vertical;
  font-family: ui-monospace, "Cascadia Code", "Consolas", monospace;
  font-size: 12px;
  line-height: 1.45;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  box-sizing: border-box;
}

.app__textarea:focus {
  outline: 2px solid #2563eb44;
  border-color: #2563eb;
}

.app__mock {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid #e2e8f0;
}

.app__mock-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
}

.app__mock-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
}

.app__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: #475569;
}

.app__field input {
  padding: 6px 8px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 13px;
}

.app__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.app__btn {
  padding: 8px 14px;
  font-size: 13px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  cursor: pointer;
}

.app__btn:hover {
  background: #f1f5f9;
}

.app__btn--primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}

.app__btn--primary:hover {
  background: #1d4ed8;
}

.app__patch-note {
  margin: 10px 0 0;
  font-size: 12px;
  color: #64748b;
  line-height: 1.45;
}

.app__preview-body {
  flex: 1;
  overflow: auto;
}

.app__empty {
  color: #64748b;
  font-size: 14px;
}

.app__status {
  margin-top: 14px;
  padding: 12px 16px;
  background: #fff;
  border-radius: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 20px 32px;
  font-size: 13px;
  box-shadow: 0 1px 6px rgba(15, 23, 42, 0.05);
}

.app__status-label {
  display: block;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94a3b8;
  margin-bottom: 2px;
}

.app__ok {
  color: #15803d;
  font-weight: 500;
}

.app__err {
  color: #b91c1c;
  font-weight: 500;
}
</style>