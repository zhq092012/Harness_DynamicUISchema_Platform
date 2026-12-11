/**
 * 把云图问答轮次投影成现有流程图的节点。
 * 节点只反映已经发出的问题和返回状态，不调用 MCP。
 */
import type { CloudMapGraphNodeStatus } from "@/cloudmap/cloudMapWorkflowGraph";

/** 问答步骤。 */
export type CloudMapChatStageId = "events" | "anomaly" | "intent" | "blue" | "red" | "assessment";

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

const STEPS: Array<{ id: CloudMapChatStageId; label: string; pattern: RegExp; paintStage: CloudMapChatGraphNode["paintStage"] }> = [
  { id: "events", label: "事件", pattern: /有哪些事件/, paintStage: "SNAPSHOT" },
  { id: "anomaly", label: "异常分析", pattern: /分析异常/, paintStage: "INTENT_ANALYSIS" },
  { id: "intent", label: "意图", pattern: /分析意图/, paintStage: "INTENT_ANALYSIS" },
  { id: "blue", label: "蓝方方案", pattern: /生成蓝方方案/, paintStage: "BLUE_PLAN" },
  { id: "red", label: "红方方案", pattern: /生成红方方案/, paintStage: "RED_PLAN" },
  { id: "assessment", label: "评估", pattern: /生成评估/, paintStage: "RISK_ASSESSMENT" },
];

/**
 * @param turns - 当前会话已发生的轮次
 */
export function buildCloudMapChatGraph(turns: readonly CloudMapChatTurn[]): CloudMapChatGraphNode[] {
  return STEPS.map((step) => {
    const matched = [...turns].reverse().find((turn) => step.pattern.test(turn.userMessage));
    return {
      id: step.id,
      label: step.label,
      paintStage: step.paintStage,
      status: statusOf(matched),
      turnId: matched?.turnId ?? null,
    };
  });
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
