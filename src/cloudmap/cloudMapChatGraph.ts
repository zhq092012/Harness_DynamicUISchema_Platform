/**
 * 把云图问答轮次投影成现有流程图的节点。
 * 节点只反映已经发出的问题和返回状态，不调用 MCP。
 */
import type { CloudMapGraphNodeStatus } from "@/cloudmap/cloudMapWorkflowGraph";
import {
  isCloudMapEventDiscoveryQuestion,
  isCloudMapKnowledgeEntryQuestion,
  type CloudMapStepUiContext,
} from "@/cloudmap/cloudMapKnowledgeEntry";

/** 问答步骤。 */
export type CloudMapChatStageId = "events" | "anomaly" | "intent" | "blue" | "red" | "assessment";

/**
 * 获取流程结果的显式 type 标记；事件发现不是本次约定的流程结果类型。
 *
 * @param stageId - 流程步骤
 */
export function cloudMapChatStageTypeLabel(stageId: CloudMapChatStageId | null): string | null {
  switch (stageId) {
    case "anomaly":
      return "异常";
    case "intent":
      return "意图";
    case "assessment":
      return "评估";
    case "red":
      return "红方方案";
    case "blue":
      return "蓝方方案";
    default:
      return null;
  }
}

/** 一轮已发送或已返回的云图问答。 */
export interface CloudMapChatTurn {
  /** 本轮 id。 */
  turnId: string;
  /** 用户问题。 */
  userMessage: string;
  /** 助手正文。失败时可能为空。 */
  assistantMessage: string;
  /** 本轮状态。 */
  status: "loading" | "success" | "error";
}

/** 流程图上的一个问答节点。 */
export interface CloudMapChatGraphNode {
  /** 步骤。 */
  id: CloudMapChatStageId;
  /** 展示名。 */
  label: string;
  /** 复用现有节点底色的阶段名。 */
  paintStage: "SNAPSHOT" | "INTENT_ANALYSIS" | "BLUE_PLAN" | "RED_PLAN" | "RISK_ASSESSMENT";
  /** 状态字。 */
  status: CloudMapGraphNodeStatus;
  /** 对应轮次。未发生时为 null。 */
  turnId: string | null;
}

/** 六步顺序；重跑某步时该步及之后轮次均作废。 */
export const CLOUDMAP_CHAT_STAGE_ORDER: readonly CloudMapChatStageId[] = [
  "events",
  "anomaly",
  "intent",
  "blue",
  "red",
  "assessment",
];

const STEPS: Array<{ id: CloudMapChatStageId; label: string; paintStage: CloudMapChatGraphNode["paintStage"] }> = [
  { id: "events", label: "事件", paintStage: "SNAPSHOT" },
  { id: "anomaly", label: "异常分析", paintStage: "INTENT_ANALYSIS" },
  { id: "intent", label: "意图", paintStage: "INTENT_ANALYSIS" },
  { id: "blue", label: "蓝方方案", paintStage: "BLUE_PLAN" },
  { id: "red", label: "红方方案", paintStage: "RED_PLAN" },
  { id: "assessment", label: "评估", paintStage: "RISK_ASSESSMENT" },
];

/**
 * 判断用户问题属于哪一步（与 cloudMapStepGuide 默认问法一致）。
 *
 * @param stageId - 步骤 id
 * @param userMessage - 用户问题
 */
export function matchesCloudMapChatStage(stageId: CloudMapChatStageId, userMessage: string): boolean {
  const text = userMessage.trim();
  switch (stageId) {
    case "events":
      return /有哪些事件/.test(text) || isCloudMapEventDiscoveryQuestion(text);
    case "anomaly":
      return /分析.*异常/.test(text) || /有哪些异常/.test(text);
    case "intent":
      return /分析意图/.test(text);
    case "blue":
      return /生成蓝方/.test(text);
    case "red":
      return /生成红方/.test(text);
    case "assessment":
      return /生成评估/.test(text);
    default:
      return false;
  }
}

/**
 * @param userMessage - 用户问题
 */
export function inferCloudMapChatStageId(userMessage: string): CloudMapChatStageId | null {
  const matched = STEPS.find((step) => matchesCloudMapChatStage(step.id, userMessage));
  if (matched) {
    return matched.id;
  }
  if (isCloudMapKnowledgeEntryQuestion(userMessage) || isCloudMapEventDiscoveryQuestion(userMessage)) {
    return "events";
  }
  return null;
}

/**
 * 六步在结果图中的列序号（与顶部步骤条一致）。
 *
 * @param stageId - 步骤 id
 */
export function cloudMapChatStageLayerIndex(stageId: CloudMapChatStageId): number {
  return CLOUDMAP_CHAT_STAGE_ORDER.indexOf(stageId);
}

/**
 * 六步引导条状态的中文展示。
 *
 * @param status - 流程图节点状态
 */
export function cloudMapGraphNodeStatusLabel(status: CloudMapGraphNodeStatus): string {
  switch (status) {
    case "SUCCEEDED":
      return "已完成";
    case "RUNNING":
      return "进行中";
    case "PENDING":
      return "待执行";
    case "FAILED":
      return "失败";
    case "WAITING_SELECTION":
      return "等待选择";
    case "CANCELLED":
      return "已取消";
    case "SUPERSEDED":
      return "已替代";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

/**
 * 重跑某步前：去掉该步及之后所有轮次，仅保留更早步骤。
 *
 * @param turns - 当前轮次
 * @param stageId - 即将发送的步骤
 */
export function dropCloudMapTurnsFromStage<T extends { userMessage: string }>(
  turns: readonly T[],
  stageId: CloudMapChatStageId,
): T[] {
  const cutIndex = CLOUDMAP_CHAT_STAGE_ORDER.indexOf(stageId);
  if (cutIndex < 0) {
    return [...turns];
  }
  return turns.filter((turn) => {
    const turnStage = inferCloudMapChatStageId(turn.userMessage);
    if (!turnStage) {
      return true;
    }
    return CLOUDMAP_CHAT_STAGE_ORDER.indexOf(turnStage) < cutIndex;
  });
}

/**
 * 该步在现有轮次中是否已经成功完成（用于区分重跑与首次执行）。
 *
 * @param stageId - 步骤
 * @param turns - 轮次
 */
export function isCloudMapStageSucceeded(
  stageId: CloudMapChatStageId,
  turns: readonly CloudMapChatTurn[],
): boolean {
  const graph = buildCloudMapChatGraph(turns);
  return graph.find((node) => node.id === stageId)?.status === "SUCCEEDED";
}

/**
 * @param turns - 当前会话已发生的轮次
 */
export function buildCloudMapChatGraph(
  turns: readonly CloudMapChatTurn[],
  ui?: CloudMapStepUiContext,
): CloudMapChatGraphNode[] {
  const raw = STEPS.map((step) => {
    if (step.id === "events") {
      const resolved = resolveEventsStepState(turns, ui);
      return {
        id: step.id,
        label: step.label,
        paintStage: step.paintStage,
        status: resolved.status,
        turnId: resolved.turnId,
      };
    }
    const matched = [...turns].reverse().find((turn) => matchesCloudMapChatStage(step.id, turn.userMessage));
    return {
      id: step.id,
      label: step.label,
      paintStage: step.paintStage,
      status: statusOf(matched),
      turnId: matched?.turnId ?? null,
    };
  });
  return applySequentialStepGate(raw);
}

/**
 * 「事件」步：经典事件清单轮次成功，或知识库入口轮次成功且已选点引用。
 *
 * @param turns - 轮次
 * @param ui - 界面选点状态
 */
function resolveEventsStepState(
  turns: readonly CloudMapChatTurn[],
  ui?: CloudMapStepUiContext,
): { status: CloudMapGraphNodeStatus; turnId: string | null } {
  const eventsTurn = [...turns]
    .reverse()
    .find((turn) => matchesCloudMapChatStage("events", turn.userMessage));
  if (eventsTurn) {
    return { status: statusOf(eventsTurn), turnId: eventsTurn.turnId };
  }
  const entryTurn = [...turns]
    .reverse()
    .find((turn) => turn.status === "success" && isCloudMapKnowledgeEntryQuestion(turn.userMessage));
  if (entryTurn) {
    if (isKnowledgeEntryEventsStepComplete(turns, ui)) {
      return { status: "SUCCEEDED", turnId: entryTurn.turnId };
    }
    return { status: "RUNNING", turnId: entryTurn.turnId };
  }
  return { status: "PENDING", turnId: null };
}

/**
 * 知识库入口「事件」步是否已结束：已选入口引用，或后续任一步骤已成功执行。
 *
 * @param turns - 轮次
 * @param ui - 当前选点状态
 */
function isKnowledgeEntryEventsStepComplete(
  turns: readonly CloudMapChatTurn[],
  ui?: CloudMapStepUiContext,
): boolean {
  if (ui?.entrySelectionActive) {
    return true;
  }
  for (const stageId of CLOUDMAP_CHAT_STAGE_ORDER) {
    if (stageId === "events") {
      continue;
    }
    const done = turns.some(
      (turn) => turn.status === "success" && matchesCloudMapChatStage(stageId, turn.userMessage),
    );
    if (done) {
      return true;
    }
  }
  return false;
}

/**
 * 串行六步：上一步未 SUCCEEDED 时，后续不得显示为 SUCCEEDED / RUNNING。
 *
 * @param nodes - 按轮次匹配后的原始状态
 */
function applySequentialStepGate(nodes: readonly CloudMapChatGraphNode[]): CloudMapChatGraphNode[] {
  const result: CloudMapChatGraphNode[] = [];
  let chainOpen = true;
  for (const node of nodes) {
    let status = node.status;
    let turnId = node.turnId;
    if (!chainOpen && (status === "SUCCEEDED" || status === "RUNNING")) {
      status = "PENDING";
      turnId = null;
    }
    if (status === "SUCCEEDED") {
      chainOpen = true;
    } else {
      chainOpen = false;
    }
    result.push({ ...node, status, turnId });
  }
  return result;
}

/**
 * 是否允许进入该步（发送或带入新问题）。已完成步骤可再次点选查看。
 *
 * @param stageId - 目标步骤
 * @param turns - 已有轮次
 */
export function canExecuteCloudMapStage(
  stageId: CloudMapChatStageId,
  turns: readonly CloudMapChatTurn[],
  ui?: CloudMapStepUiContext,
): { ok: boolean; reason?: string } {
  const graph = buildCloudMapChatGraph(turns, ui);
  const index = graph.findIndex((node) => node.id === stageId);
  if (index < 0) {
    return { ok: false, reason: "未知步骤" };
  }
  const target = graph[index];
  if (target?.status === "SUCCEEDED") {
    return { ok: true };
  }
  for (let priorIndex = 0; priorIndex < index; priorIndex += 1) {
    const prior = graph[priorIndex];
    if (!prior || prior.status !== "SUCCEEDED") {
      const stateLabel = prior?.status === "RUNNING"
        ? "执行中"
        : prior?.status === "FAILED"
          ? "失败"
          : "未完成";
      return {
        ok: false,
        reason: `「${prior?.label ?? "上一步"}」${stateLabel}，请先完成后再进行「${target?.label ?? "该步"}」。`,
      };
    }
  }
  return { ok: true };
}

/**
 * @param turn - 匹配到的轮次
 */
function statusOf(turn: CloudMapChatTurn | undefined): CloudMapGraphNodeStatus {
  if (!turn) {
    return "PENDING";
  }
  if (turn.status === "loading") {
    return "RUNNING";
  }
  if (turn.status === "error") {
    return "FAILED";
  }
  return "SUCCEEDED";
}
