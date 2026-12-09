<script setup lang="ts">
import { computed, ref } from "vue";
import { isHarnessConversationId } from "@/agent/conversationId";
import {
  buildConversationRuntimeLogBundle,
  type HarnessConversationRuntimeTurn,
} from "@/agent/harnessConversationRuntimeLog";
import type { AgentClient, HarnessRuntimeSession } from "@/agent/types";

const props = defineProps<{
  /** Agent 客户端（HTTP 模式走本地 /api/harness 代理） */
  agentClient: AgentClient;
  /** 当前 Harness conversationId */
  conversationId?: string;
  /** 当前会话标题（展示用） */
  conversationTitle?: string;
  /** 在抽屉内平铺展示：隐藏 summary、默认展开 */
  flat?: boolean;
}>();

/** 模式：对话 trace（推荐）或平台 sessions */
const logMode = ref<"conversation" | "sessions">("conversation");

/** 会话日志加载中 */
const convBusy = ref(false);
const convError = ref("");
const convTurns = ref<HarnessConversationRuntimeTurn[]>([]);
/** 完整导出 JSON（含全部 messages 衍生 trace） */
const convBundleJson = ref("");
const selectedTurnIndex = ref(-1);
/** 当前会话轮次弹窗类型：trace 全文 JSON 或 user 需求正文 */
const turnModalKind = ref<"trace" | "userGoal" | null>(null);
/** 平台 session 的 goal 弹窗 */
const sessionGoalModalOpen = ref(false);
const sessionGoalModalText = ref("");
/** 平台 session 详情弹窗是否打开 */
const sessionDetailModalOpen = ref(false);

/** sessions 列表 */
const listBusy = ref(false);
const detailBusy = ref(false);
const listError = ref("");
const detailError = ref("");
const sessions = ref<HarnessRuntimeSession[]>([]);
const selectedSessionId = ref("");
const sessionDetail = ref<HarnessRuntimeSession | null>(null);
const filterByConversation = ref(false);

const sessionRows = computed(() => {
  let rows = sessions.value;
  const cid = props.conversationId?.trim();
  if (filterByConversation.value && cid) {
    rows = rows.filter((s) => s.conversation_id === cid);
  }
  return rows.map((s) => {
    const goalFull = (s.goal ?? "").trim();
    return {
      id: s.id,
      status: s.status ?? "—",
      created_at: s.created_at ?? "—",
      traceSteps: Array.isArray(s.trace) ? s.trace.length : 0,
      goalFull,
    };
  });
});

const selectedTurn = computed(() =>
  selectedTurnIndex.value >= 0 ? convTurns.value[selectedTurnIndex.value] : undefined,
);

/** 单轮详情：完整正文 + meta，避免误解为上游截断 */
const turnDetailPreview = computed(() => {
  const turn = selectedTurn.value;
  if (!turn) return "";
  return JSON.stringify(
    {
      messageId: turn.messageId,
      role: turn.role,
      created_at: turn.created_at,
      status: turn.status,
      toolCalls: turn.toolCalls,
      trace: turn.trace,
      meta: turn.meta,
      userGoal: turn.fullUserGoal,
      assistantContent: turn.fullContent,
    },
    null,
    2,
  );
});

const sessionDetailPreview = computed(() =>
  sessionDetail.value ? JSON.stringify(sessionDetail.value, null, 2) : "",
);

/**
 * 拉取当前 conversation 的完整运行 trace（messages[].meta.trace）。
 */
async function onLoadConversationRuntimeLogs(): Promise<void> {
  const cid = props.conversationId?.trim();
  if (!isHarnessConversationId(cid)) {
    convError.value = "请先选择或新建 Harness 会话";
    return;
  }
  convBusy.value = true;
  convError.value = "";
  convTurns.value = [];
  convBundleJson.value = "";
  selectedTurnIndex.value = -1;
  try {
    const result = await props.agentClient.getConversation(cid);
    if (!result.success || !result.conversation) {
      convError.value = result.error ?? "拉取会话详情失败";
      return;
    }
    const bundle = buildConversationRuntimeLogBundle(
      cid,
      result.conversation.title ?? props.conversationTitle,
      result.conversation.messages ?? [],
    );
    convTurns.value = bundle.turns;
    convBundleJson.value = JSON.stringify(bundle, null, 2);
    const hasTrace = bundle.turns.some((t) => t.trace.length > 0);
    if (!hasTrace && bundle.turns.length > 0) {
      convError.value =
        "上游 messages[].meta.trace 为空（业务报告等任务常见）。正文未截断，可点「trace」看 fullContent；逐步日志可能在当次 POST /chat 响应或 /api/sessions 中。";
    } else if (bundle.turns.length === 0) {
      convError.value = "该会话尚无 assistant 消息";
    }
  } finally {
    convBusy.value = false;
  }
}

/**
 * 打开居中弹窗，展示该轮 trace JSON 或 user 需求正文。
 *
 * @param index - 轮次下标
 * @param kind - trace | userGoal
 */
function onOpenTurnModal(index: number, kind: "trace" | "userGoal"): void {
  selectedTurnIndex.value = index;
  turnModalKind.value = kind;
}

/** 关闭当前会话轮次弹窗 */
function onCloseTurnModal(): void {
  turnModalKind.value = null;
}

/**
 * 打开 session goal 弹窗（与 trace 详情同样居中展示）。
 *
 * @param goal - 完整 goal 文本
 */
function onOpenSessionGoalModal(goal: string): void {
  sessionGoalModalText.value = goal;
  sessionGoalModalOpen.value = true;
}

/** 关闭 session goal 弹窗 */
function onCloseSessionGoalModal(): void {
  sessionGoalModalOpen.value = false;
  sessionGoalModalText.value = "";
}

/** 轮次弹窗标题 */
const turnModalTitle = computed(() => {
  const n = selectedTurnIndex.value + 1;
  if (turnModalKind.value === "userGoal") {
    return `第 ${n} 轮 user 需求`;
  }
  if (turnModalKind.value === "trace") {
    return `第 ${n} 轮运行 trace`;
  }
  return "";
});

/** 轮次弹窗正文 */
const turnModalBody = computed(() => {
  const turn = selectedTurn.value;
  if (!turn || !turnModalKind.value) {
    return "";
  }
  if (turnModalKind.value === "userGoal") {
    return turn.fullUserGoal || turn.userGoalPreview || "—";
  }
  return turnDetailPreview.value;
});

/**
 * 拉取 session 详情并在居中弹窗展示 JSON。
 *
 * @param sessionId - Harness session id
 */
async function onOpenSessionDetailModal(sessionId: string): Promise<void> {
  sessionDetailModalOpen.value = false;
  await onLoadSessionDetail(sessionId);
  if (sessionDetail.value) {
    sessionDetailModalOpen.value = true;
  }
}

/** 关闭 platform session 详情弹窗 */
function onCloseSessionDetailModal(): void {
  sessionDetailModalOpen.value = false;
}

async function onCopyConvBundle(): Promise<void> {
  if (!convBundleJson.value) return;
  try {
    await navigator.clipboard.writeText(convBundleJson.value);
  } catch {
    convError.value = "复制失败（浏览器未授权剪贴板）";
  }
}

async function onRefreshSessions(): Promise<void> {
  listBusy.value = true;
  listError.value = "";
  try {
    const result = await props.agentClient.listHarnessSessions();
    if (!result.success) {
      listError.value = result.error ?? "拉取失败";
      sessions.value = [];
      return;
    }
    sessions.value = result.sessions;
  } finally {
    listBusy.value = false;
  }
}

/**
 * 运行日志表格：状态与工具调用次数合并为一列。
 *
 * @param turn - 单轮运行摘要
 */
function formatTurnStatusAndToolCalls(turn: HarnessConversationRuntimeTurn): string {
  const status = turn.status?.trim() || "—";
  const tools =
    turn.toolCalls === undefined || turn.toolCalls === null ? "—" : String(turn.toolCalls);
  return `${status} | ${tools}次`;
}

async function onLoadSessionDetail(sessionId: string): Promise<void> {
  selectedSessionId.value = sessionId;
  detailBusy.value = true;
  detailError.value = "";
  sessionDetail.value = null;
  try {
    const result = await props.agentClient.getHarnessSession(sessionId);
    if (!result.success || !result.session) {
      detailError.value = result.error ?? "加载详情失败";
      return;
    }
    sessionDetail.value = result.session;
  } finally {
    detailBusy.value = false;
  }
}
</script>

<template>
  <details class="harness-sessions" :class="{ 'harness-sessions--flat': flat }" :open="flat || undefined">
    <summary v-if="!flat">Harness 完整运行日志（调试）</summary>
    <h3 v-else class="harness-sessions__heading">Harness 完整运行日志（调试）</h3>
    <p class="harness-sessions__hint">
      <strong>对话建站</strong>的逐步 trace 在
      <code>GET /api/conversations/{id}</code> 的 <code>messages[].meta.trace</code>，不在
      <code>/api/sessions</code>（截图里 <code>trace: []</code> 是正常现象）。
    </p>

    <div class="harness-sessions__tabs">
      <button type="button" class="harness-sessions__tab"
        :class="{ 'harness-sessions__tab--active': logMode === 'conversation' }" @click="logMode = 'conversation'">
        当前会话 trace（推荐）
      </button>
      <button type="button" class="harness-sessions__tab"
        :class="{ 'harness-sessions__tab--active': logMode === 'sessions' }" @click="logMode = 'sessions'">
        平台 /api/sessions
      </button>
    </div>

    <div v-if="logMode === 'conversation'" class="harness-sessions__pane">
      <div class="harness-sessions__toolbar">
        <button type="button" class="harness-sessions__btn" :disabled="convBusy || !conversationId"
          @click="onLoadConversationRuntimeLogs">
          {{ convBusy ? "拉取中…" : "拉取当前会话完整运行日志" }}
        </button>
        <button v-if="convBundleJson" type="button" class="harness-sessions__btn harness-sessions__btn--small"
          @click="onCopyConvBundle">
          复制全部 JSON
        </button>
      </div>
      <p v-if="convError" class="harness-sessions__err">{{ convError }}</p>
      <div v-if="convTurns.length" class="harness-sessions__table-wrap">
        <table class="harness-sessions__table harness-sessions__table--turns">
          <thead>
            <tr>
              <th>#</th>
              <th>状态 / 工具次数</th>
              <th>trace 步数</th>
              <th class="harness-sessions__th-actions">用户需求</th>
              <th class="harness-sessions__th-actions">trace</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(turn, index) in convTurns" :key="turn.messageId ?? index">
              <td>{{ index + 1 }}</td>
              <td>{{ formatTurnStatusAndToolCalls(turn) }}</td>
              <td>{{ turn.trace.length }}</td>
              <td class="harness-sessions__td-actions">
                <button type="button" class="harness-sessions__btn harness-sessions__btn--small"
                  :disabled="!(turn.fullUserGoal || turn.userGoalPreview)" @click="onOpenTurnModal(index, 'userGoal')">
                  需求
                </button>
              </td>
              <td class="harness-sessions__td-actions">
                <button type="button" class="harness-sessions__btn harness-sessions__btn--small"
                  @click="onOpenTurnModal(index, 'trace')">
                  trace
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-else class="harness-sessions__pane">
      <p class="harness-sessions__muted">
        仅部分独立 Agent 任务会在 session 上保留 trace；与 conversation 关联的建站请求请用上方的「当前会话 trace」。
      </p>
      <div class="harness-sessions__toolbar">
        <button type="button" class="harness-sessions__btn" :disabled="listBusy" @click="onRefreshSessions">
          {{ listBusy ? "拉取中…" : "刷新 sessions 列表" }}
        </button>
        <label class="harness-sessions__filter">
          <input v-model="filterByConversation" type="checkbox" :disabled="!conversationId" />
          仅 conversation_id 匹配（多为空）
        </label>
      </div>
      <p v-if="listError" class="harness-sessions__err">{{ listError }}</p>
      <div v-if="sessionRows.length" class="harness-sessions__table-wrap">
        <table class="harness-sessions__table harness-sessions__table--sessions">
          <thead>
            <tr>
              <th>session</th>
              <th>status</th>
              <th>trace</th>
              <th class="harness-sessions__th-actions">goal</th>
              <th class="harness-sessions__th-actions">详情</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in sessionRows" :key="row.id">
              <td class="harness-sessions__mono harness-sessions__session-id">{{ row.id }}</td>
              <td>{{ row.status }}</td>
              <td>{{ row.traceSteps }}</td>
              <td class="harness-sessions__td-actions">
                <button type="button" class="harness-sessions__btn harness-sessions__btn--small"
                  :disabled="!row.goalFull" @click="onOpenSessionGoalModal(row.goalFull)">
                  goal
                </button>
              </td>
              <td class="harness-sessions__td-actions">
                <button type="button" class="harness-sessions__btn harness-sessions__btn--small"
                  :disabled="detailBusy && selectedSessionId === row.id" @click="onOpenSessionDetailModal(row.id)">
                  {{ detailBusy && selectedSessionId === row.id ? "加载…" : "详情" }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="detailError" class="harness-sessions__err">{{ detailError }}</p>
    </div>

    <Teleport to="body">
      <div v-if="turnModalKind && turnModalBody" class="harness-sessions__modal-backdrop" role="presentation"
        @click.self="onCloseTurnModal">
        <div class="harness-sessions__modal" role="dialog" aria-modal="true" aria-labelledby="harness-turn-modal-title"
          @keydown.escape="onCloseTurnModal">
          <header class="harness-sessions__modal-header">
            <h4 id="harness-turn-modal-title" class="harness-sessions__modal-title">
              {{ turnModalTitle }}
            </h4>
            <button type="button" class="harness-sessions__modal-close" aria-label="关闭" @click="onCloseTurnModal">
              ×
            </button>
          </header>
          <pre class="harness-sessions__modal-pre">{{ turnModalBody }}</pre>
        </div>
      </div>

      <div v-if="sessionGoalModalOpen && sessionGoalModalText" class="harness-sessions__modal-backdrop"
        role="presentation" @click.self="onCloseSessionGoalModal">
        <div class="harness-sessions__modal" role="dialog" aria-modal="true"
          aria-labelledby="harness-session-goal-title" @keydown.escape="onCloseSessionGoalModal">
          <header class="harness-sessions__modal-header">
            <h4 id="harness-session-goal-title" class="harness-sessions__modal-title">Session goal</h4>
            <button type="button" class="harness-sessions__modal-close" aria-label="关闭"
              @click="onCloseSessionGoalModal">
              ×
            </button>
          </header>
          <pre class="harness-sessions__modal-pre">{{ sessionGoalModalText }}</pre>
        </div>
      </div>

      <div v-if="sessionDetailModalOpen && sessionDetailPreview" class="harness-sessions__modal-backdrop"
        role="presentation" @click.self="onCloseSessionDetailModal">
        <div class="harness-sessions__modal" role="dialog" aria-modal="true"
          aria-labelledby="harness-session-detail-title" @keydown.escape="onCloseSessionDetailModal">
          <header class="harness-sessions__modal-header">
            <h4 id="harness-session-detail-title" class="harness-sessions__modal-title">
              Session 详情
            </h4>
            <button type="button" class="harness-sessions__modal-close" aria-label="关闭"
              @click="onCloseSessionDetailModal">
              ×
            </button>
          </header>
          <pre class="harness-sessions__modal-pre">{{ sessionDetailPreview }}</pre>
        </div>
      </div>
    </Teleport>
  </details>
</template>

<style scoped>
.harness-sessions {
  margin-top: 0.75rem;
  font-size: 0.875rem;
  color: var(--color-text-primary);
}

.harness-sessions--flat {
  margin-top: 0;
  border: none;
}

.harness-sessions--flat>summary {
  display: none;
}

.harness-sessions>summary {
  cursor: pointer;
  color: var(--color-text-primary);
  font-weight: 600;
}

.harness-sessions__heading {
  margin: 0 0 0.5rem;
  font-size: 1rem;
  font-weight: 600;
}

.harness-sessions__hint {
  margin: 0.5rem 0;
  color: var(--color-text-secondary);
}

.harness-sessions__hint code {
  background: var(--color-code-bg);
  color: var(--color-code-text);
}

.harness-sessions__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.5rem;
}

.harness-sessions__tab {
  cursor: pointer;
  padding: 0.25rem 0.65rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  font-size: 0.8125rem;
}

.harness-sessions__tab:hover {
  background: var(--color-surface-hover);
}

.harness-sessions__tab--active {
  background: var(--color-primary-muted, var(--color-surface-active));
  border-color: var(--color-primary);
  color: var(--color-text-primary);
}

.harness-sessions__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  margin-bottom: 0.5rem;
}

.harness-sessions__filter {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--color-text-secondary);
}

.harness-sessions__btn {
  cursor: pointer;
  padding: 0.3rem 0.65rem;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  font-size: 0.8125rem;
}

.harness-sessions__btn:hover:not(:disabled) {
  background: var(--color-surface-hover);
}

.harness-sessions__btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.harness-sessions__btn--small {
  font-size: 0.8rem;
  padding: 0.15rem 0.45rem;
}

.harness-sessions__table-wrap {
  width: 100%;
  max-width: 100%;
  margin-bottom: 0.75rem;
  overflow-x: hidden;
}

.harness-sessions__table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
}

.harness-sessions__table th,
.harness-sessions__table td {
  border: 1px solid var(--color-border);
  padding: 0.25rem 0.4rem;
  text-align: left;
  vertical-align: top;
}

.harness-sessions__table--turns th:nth-child(1),
.harness-sessions__table--turns td:nth-child(1) {
  width: 2.25rem;
}

.harness-sessions__table--turns th:nth-child(2),
.harness-sessions__table--turns td:nth-child(2) {
  width: 6.5rem;
}

.harness-sessions__table--turns th:nth-child(3),
.harness-sessions__table--turns td:nth-child(3) {
  width: 4.25rem;
}

.harness-sessions__th-actions,
.harness-sessions__td-actions {
  width: 3.75rem;
  white-space: nowrap;
  text-align: center;
}

.harness-sessions__session-id {
  overflow-wrap: anywhere;
  word-break: break-all;
}

.harness-sessions__modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.25rem;
  background: rgb(0 0 0 / 45%);
}

.harness-sessions__modal {
  display: flex;
  flex-direction: column;
  width: min(56rem, 100%);
  max-height: min(85vh, 40rem);
  background: var(--color-surface-raised, var(--color-surface-muted));
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-lg, 0.5rem);
  box-shadow: 0 12px 40px rgb(0 0 0 / 22%);
}

.harness-sessions__modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.65rem 0.85rem;
  border-bottom: 1px solid var(--color-border);
}

.harness-sessions__modal-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
}

.harness-sessions__modal-close {
  cursor: pointer;
  flex-shrink: 0;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 1.25rem;
  line-height: 1;
}

.harness-sessions__modal-close:hover {
  background: var(--color-surface-hover);
  color: var(--color-text-primary);
}

.harness-sessions__modal-pre {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0.85rem;
  overflow: auto;
  font-size: 0.75rem;
  line-height: 1.4;
  background: var(--color-debug-bg);
  color: var(--color-debug-text);
  border-radius: 0 0 var(--radius-lg, 0.5rem) var(--radius-lg, 0.5rem);
}

.harness-sessions__mono {
  font-family: ui-monospace, monospace;
  font-size: 0.75rem;
}

.harness-sessions__err {
  color: var(--color-danger, #b00020);
}

.harness-sessions__muted {
  color: var(--color-text-muted);
}

.harness-sessions__pre {
  max-height: 28rem;
  overflow: auto;
  font-size: 0.75rem;
  background: var(--color-debug-bg);
  color: var(--color-debug-text);
  padding: 0.75rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}
</style>