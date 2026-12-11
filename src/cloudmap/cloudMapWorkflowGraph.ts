/**
 * 把当前 WorkflowRun 投影成图。
 * 图不是状态权威，阶段顺序来自已有领域阶段。
 */
import type {
  CloudMapWorkflowArtifact,
  CloudMapWorkflowBundle,
  CloudMapWorkflowSelection,
  CloudMapWorkflowStep,
} from "@/cloudmap/cloudMapWorkflowClient";

/** 图上的阶段。SNAPSHOT 对应异常快照 Artifact。 */
export type CloudMapGraphStage =
  | "SNAPSHOT"
  | "INTENT_ANALYSIS"
  | "BLUE_PLAN"
  | "RED_PLAN"
  | "RISK_ASSESSMENT";

/** 节点上展示的领域状态。等待选择来自 Step 已成功且还没有有效 Selection。 */
export type CloudMapGraphNodeStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCEEDED"
  | "WAITING_SELECTION"
  | "FAILED"
  | "CANCELLED"
  | "SUPERSEDED";

/**
 * 一个阶段节点的摘要。
 */
export interface CloudMapGraphNode {
  /** 阶段 ID。 */
  id: CloudMapGraphStage;
  /** 展示名。 */
  label: string;
  /** 由 Step、Selection、Artifact 推导的状态。 */
  status: CloudMapGraphNodeStatus;
  /** 输入说明，只使用已有 ID 和快照。 */
  inputSummary: string;
  /** 当前有效产物数量。 */
  outputCount: number;
  /** 当前有效候选 ID。没有则为空。 */
  selectionId: string | null;
  /** 最近一条未取消 Step。 */
  stepId: string | null;
  /** 最近错误。 */
  error: string | null;
}

/**
 * 阶段之间的依赖边。
 */
export interface CloudMapGraphEdge {
  /** 上游阶段。 */
  from: CloudMapGraphStage;
  /** 下游阶段。 */
  to: CloudMapGraphStage;
}

/** 与服务端阶段顺序一致。 */
export const CLOUDMAP_GRAPH_STAGE_ORDER: readonly CloudMapGraphStage[] = [
  "SNAPSHOT",
  "INTENT_ANALYSIS",
  "BLUE_PLAN",
  "RED_PLAN",
  "RISK_ASSESSMENT",
];

const LABELS: Record<CloudMapGraphStage, string> = {
  SNAPSHOT: "异常快照",
  INTENT_ANALYSIS: "意图分析",
  BLUE_PLAN: "蓝方方案",
  RED_PLAN: "红方方案",
  RISK_ASSESSMENT: "风险评估",
};

/**
 * 用户选择成功后的下一可执行阶段。风险评估没有再下一阶段。
 *
 * @param stage - 刚完成选择的阶段
 */
export function nextWorkflowStage(stage: string): CloudMapGraphStage | null {
  const order = ["INTENT_ANALYSIS", "BLUE_PLAN", "RED_PLAN", "RISK_ASSESSMENT"] as const;
  const index = order.indexOf(stage as (typeof order)[number]);
  if (index < 0 || index >= order.length - 1) {
    return null;
  }
  return order[index + 1];
}

/**
 * 只有新的有效选择才自动执行下一阶段。重复选择同一条不会推进。
 *
 * @param previousSelectionId - 选择前的有效 Selection ID
 * @param nextSelectionId - 选择后的有效 Selection ID
 * @param stage - 当前阶段
 */
export function shouldAdvanceAfterSelection(
  previousSelectionId: string | null,
  nextSelectionId: string | null,
  stage: string,
): boolean {
  if (!nextSelectionId || previousSelectionId === nextSelectionId) {
    return false;
  }
  return nextWorkflowStage(stage) !== null;
}

/**
 * 由一个 Run 的读模型生成节点和边。
 *
 * @param bundle - 服务端返回的当前 Run
 */
export function buildCloudMapWorkflowGraph(bundle: CloudMapWorkflowBundle): {
  nodes: CloudMapGraphNode[];
  edges: CloudMapGraphEdge[];
} {
  const nodes = CLOUDMAP_GRAPH_STAGE_ORDER.map((stage) => buildNode(bundle, stage));
  const edges = CLOUDMAP_GRAPH_STAGE_ORDER.slice(1).map((stage, index) => ({
    from: CLOUDMAP_GRAPH_STAGE_ORDER[index],
    to: stage,
  }));
  return { nodes, edges };
}

/**
 * @param bundle - 当前 Run
 * @param stage - 阶段
 */
function buildNode(bundle: CloudMapWorkflowBundle, stage: CloudMapGraphStage): CloudMapGraphNode {
  if (stage === "SNAPSHOT") {
    return {
      id: stage,
      label: LABELS[stage],
      status: "SUCCEEDED",
      inputSummary: bundle.run.selectedAnomalyIds.join("、") || "没有异常 ID",
      outputCount: bundle.run.selectedAnomalyIds.length,
      selectionId: null,
      stepId: null,
      error: null,
    };
  }
  const step = latestStep(bundle.steps, stage);
  const activeArtifacts = bundle.artifacts.filter((item) => item.stage === stage && item.recordStatus === "ACTIVE");
  const superseded = bundle.artifacts.some((item) => item.stage === stage && item.recordStatus === "SUPERSEDED");
  const selection = activeSelection(bundle.selections, stage);
  return {
    id: stage,
    label: LABELS[stage],
    status: nodeStatus(step, selection, activeArtifacts, superseded, stage),
    inputSummary: inputSummary(bundle, stage),
    outputCount: activeArtifacts.length,
    selectionId: selection?.candidateId ?? null,
    stepId: step?.stepId ?? null,
    error: step?.error ?? null,
  };
}

/**
 * @param step - 最近 Step
 * @param selection - 当前选择
 * @param artifacts - 有效产物
 * @param superseded - 是否有失效历史
 * @param stage - 阶段
 */
function nodeStatus(
  step: CloudMapWorkflowStep | undefined,
  selection: CloudMapWorkflowSelection | undefined,
  artifacts: CloudMapWorkflowArtifact[],
  superseded: boolean,
  stage: CloudMapGraphStage,
): CloudMapGraphNodeStatus {
  if (!step) {
    return superseded ? "SUPERSEDED" : "PENDING";
  }
  if (step.status === "CANCELLED") {
    return "CANCELLED";
  }
  if (step.status === "FAILED") {
    return "FAILED";
  }
  if (step.status === "RUNNING") {
    return "RUNNING";
  }
  if (step.status === "SUCCEEDED" && stage !== "RISK_ASSESSMENT" && artifacts.some((item) => item.candidateId) && !selection) {
    return "WAITING_SELECTION";
  }
  if (step.status === "SUCCEEDED") {
    return "SUCCEEDED";
  }
  return "PENDING";
}

/**
 * @param steps - 全部 Step
 * @param stage - 阶段
 */
function latestStep(steps: CloudMapWorkflowStep[], stage: string): CloudMapWorkflowStep | undefined {
  return [...steps].reverse().find((step) => step.stage === stage);
}

/**
 * @param selections - 全部选择
 * @param stage - 阶段
 */
function activeSelection(selections: CloudMapWorkflowSelection[], stage: string): CloudMapWorkflowSelection | undefined {
  return selections.find((selection) => selection.stage === stage && selection.status === "ACTIVE");
}

/**
 * @param bundle - 当前 Run
 * @param stage - 阶段
 */
function inputSummary(bundle: CloudMapWorkflowBundle, stage: CloudMapGraphStage): string {
  if (stage === "INTENT_ANALYSIS") {
    return bundle.run.selectedAnomalyIds.join("、") || "异常快照";
  }
  const upstream = stage === "BLUE_PLAN"
    ? "INTENT_ANALYSIS"
    : stage === "RED_PLAN"
      ? "BLUE_PLAN"
      : "RED_PLAN";
  const selection = activeSelection(bundle.selections, upstream);
  return selection ? `上游选择 ${selection.candidateId}` : "上游尚未选择";
}
