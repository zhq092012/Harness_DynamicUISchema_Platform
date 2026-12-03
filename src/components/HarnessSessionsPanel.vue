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
  if (filterByConversation.value && props.conversationId?.trim()) {
    rows = rows.filter((s) => s.conversation_id === props.conversationId.trim());
  }
  return rows.map((s) => ({
    id: s.id,
    status: s.status ?? "—",
    created_at: s.created_at ?? "—",
    traceSteps: Array.isArray(s.trace) ? s.trace.length : 0,
    goalPreview: (s.goal ?? "").replace(/\s+/g, " ").trim().slice(0, 72),
  }));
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
        "上游 messages[].meta.trace 为空（业务报告等任务常见）。正文未截断，可点「查看 trace」看 fullContent；逐步日志可能在当次 POST /chat 响应或 /api/sessions 中。";
    } else if (bundle.turns.length === 0) {
      convError.value = "该会话尚无 assistant 消息";
    }
  } finally {
    convBusy.value = false;
  }
}

/**
 * @param index - 轮次下标
 */
function onSelectTurn(index: number): void {
  selectedTurnIndex.value = index;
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
  <details class="harness-sessions">
    <summary>Harness 完整运行日志（调试）</summary>
    <p class="harness-sessions__hint">
      <strong>对话建站</strong>的逐步 trace 在
      <code>GET /api/conversations/{id}</code> 的 <code>messages[].meta.trace</code>，不在
      <code>/api/sessions</code>（截图里 <code>trace: []</code> 是正常现象）。
    </p>

    <div class="harness-sessions__tabs">
      <button
        type="button"
        class="harness-sessions__tab"
        :class="{ 'harness-sessions__tab--active': logMode === 'conversation' }"
        @click="logMode = 'conversation'"
      >
        当前会话 trace（推荐）
      </button>
      <button
        type="button"
        class="harness-sessions__tab"
        :class="{ 'harness-sessions__tab--active': logMode === 'sessions' }"
        @click="logMode = 'sessions'"
      >
        平台 /api/sessions
      </button>
    </div>

    <div v-if="logMode === 'conversation'" class="harness-sessions__pane">
      <div class="harness-sessions__toolbar">
        <button
          type="button"
          class="harness-sessions__btn"
          :disabled="convBusy || !conversationId"
          @click="onLoadConversationRuntimeLogs"
        >
          {{ convBusy ? "拉取中…" : "拉取当前会话完整运行日志" }}
        </button>
        <button
          v-if="convBundleJson"
          type="button"
          class="harness-sessions__btn harness-sessions__btn--small"
          @click="onCopyConvBundle"
        >
          复制全部 JSON
        </button>
      </div>
      <p v-if="convError" class="harness-sessions__err">{{ convError }}</p>
      <table v-if="convTurns.length" class="harness-sessions__table">
        <thead>
          <tr>
            <th>#</th>
            <th>status</th>
            <th>tool_calls</th>
            <th>trace 步数</th>
            <th>user 需求</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="(turn, index) in convTurns" :key="turn.messageId ?? index">
            <td>{{ index + 1 }}</td>
            <td>{{ turn.status ?? "—" }}</td>
            <td>{{ turn.toolCalls ?? "—" }}</td>
            <td>{{ turn.trace.length }}</td>
            <td>{{ turn.userGoalPreview || "—" }}</td>
            <td>
              <button
                type="button"
                class="harness-sessions__btn harness-sessions__btn--small"
                @click="onSelectTurn(index)"
              >
                查看 trace
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <pre v-if="turnDetailPreview" class="harness-sessions__pre">{{ turnDetailPreview }}</pre>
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
      <table v-if="sessionRows.length" class="harness-sessions__table">
        <thead>
          <tr>
            <th>session</th>
            <th>status</th>
            <th>trace</th>
            <th>goal</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in sessionRows" :key="row.id">
            <td class="harness-sessions__mono">{{ row.id }}</td>
            <td>{{ row.status }}</td>
            <td>{{ row.traceSteps }}</td>
            <td>{{ row.goalPreview || "—" }}</td>
            <td>
              <button
                type="button"
                class="harness-sessions__btn harness-sessions__btn--small"
                :disabled="detailBusy && selectedSessionId === row.id"
                @click="onLoadSessionDetail(row.id)"
              >
                详情
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="detailError" class="harness-sessions__err">{{ detailError }}</p>
      <pre v-if="sessionDetailPreview" class="harness-sessions__pre">{{ sessionDetailPreview }}</pre>
    </div>
  </details>
</template>

<style scoped>
.harness-sessions {
  margin-top: 0.75rem;
  font-size: 0.875rem;
}
.harness-sessions__hint {
  margin: 0.5rem 0;
  color: var(--app-muted, #666);
}
.harness-sessions__tabs {
  display: flex;
  gap: 0.35rem;
  margin-bottom: 0.5rem;
}
.harness-sessions__tab {
  cursor: pointer;
  padding: 0.2rem 0.55rem;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
}
.harness-sessions__tab--active {
  background: #e8f0fe;
  border-color: #6b8fc7;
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
}
.harness-sessions__btn {
  cursor: pointer;
  padding: 0.25rem 0.6rem;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #f8f8f8;
}
.harness-sessions__btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.harness-sessions__btn--small {
  font-size: 0.8rem;
  padding: 0.15rem 0.45rem;
}
.harness-sessions__table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 0.75rem;
}
.harness-sessions__table th,
.harness-sessions__table td {
  border: 1px solid #ddd;
  padding: 0.25rem 0.4rem;
  text-align: left;
  vertical-align: top;
}
.harness-sessions__mono {
  font-family: ui-monospace, monospace;
  font-size: 0.75rem;
}
.harness-sessions__err {
  color: #b00020;
}
.harness-sessions__muted {
  color: var(--app-muted, #888);
}
.harness-sessions__pre {
  max-height: 28rem;
  overflow: auto;
  font-size: 0.75rem;
  background: #1e1e1e;
  color: #d4d4d4;
  padding: 0.75rem;
  border-radius: 4px;
}
</style>