/**
 * 云图 Workflow 业务对象。
 * 权威状态在服务端。preparationId 只关联 Task A 确认快照，不是 Run 本身。
 */

/** 云图分析阶段。风险评估接在红方选择之后。 */
export type WorkflowStage =
  /** 由已确认异常生成意图候选。 */
  | "INTENT_ANALYSIS"
  /** 由已选意图生成蓝方候选。 */
  | "BLUE_PLAN"
  /** 由已选蓝方方案生成红方候选。 */
  | "RED_PLAN"
  /** 由三个已选候选生成风险评估。 */
  | "RISK_ASSESSMENT";

/** Run 当前停在哪个阶段。完成后为 COMPLETE。 */
export type WorkflowRunStage = WorkflowStage | "COMPLETE";

/** Run 总体状态。 */
export type WorkflowRunStatus =
  /** 可以执行当前阶段。 */
  | "ACTIVE"
  /** 阶段已成功，等待用户选择候选。 */
  | "WAITING_SELECTION"
  /** 最近阶段失败，可以重试。 */
  | "FAILED"
  /** 风险评估已产出当前有效结果。 */
  | "COMPLETED";

/** Step 执行状态。 */
export type WorkflowStepStatus =
  /** 已创建，尚未调用工具。 */
  | "PENDING"
  /** 正在调用 MCP。 */
  | "RUNNING"
  /** 工具返回并完成产物登记。 */
  | "SUCCEEDED"
  /** 工具或契约失败。 */
  | "FAILED"
  /** 上游选择变化后不再作为当前结果。执行结果保留在 priorStatus。 */
  | "CANCELLED";

/** 阶段产物类型。 */
export type WorkflowArtifactType =
  /** Task A 确认时冻结的异常 ID 快照。 */
  | "ANOMALY_SNAPSHOT"
  /** 意图候选。 */
  | "INTENT_CANDIDATE"
  /** 蓝方候选。 */
  | "BLUE_PLAN_CANDIDATE"
  /** 红方候选。 */
  | "RED_PLAN_CANDIDATE"
  /** 风险评估结果。 */
  | "RISK_ASSESSMENT";

/** 记录是否仍是当前有效版本。历史记录改为 SUPERSEDED，不删除。 */
export type WorkflowRecordStatus =
  /** 当前有效。 */
  | "ACTIVE"
  /** 被后续选择替代，正文仍保留。 */
  | "SUPERSEDED";

/** 选择是否仍约束下游。 */
export type WorkflowSelectionStatus =
  /** 当前阶段正在使用的选择。 */
  | "ACTIVE"
  /** 被同阶段的新选择替代。 */
  | "SUPERSEDED";

/**
 * 一次云图分析实例。
 */
export interface WorkflowRun {
  /** Run ID。 */
  runId: string;
  /** Task A 确认快照 ID。同一个 preparationId 只创建一次 Run。 */
  preparationId: string;
  /** 场景 ID。 */
  scenarioId: string;
  /** 异常查询快照 ID。 */
  querySnapshotId: string;
  /** 确认时冻结的异常 ID。 */
  selectedAnomalyIds: string[];
  /** 当前阶段。 */
  currentStage: WorkflowRunStage;
  /** 总体状态。 */
  status: WorkflowRunStatus;
  /** 本 Run 的 Step ID，按创建顺序。 */
  stepIds: string[];
  /** 创建时间。 */
  createdAt: string;
  /** 最近更新时间。 */
  updatedAt: string;
  /** 最近一次可见错误。没有则为 null。 */
  error: string | null;
  /** 失败后是否允许重试当前阶段。 */
  recovery: "NONE" | "RETRY_AVAILABLE";
}

/**
 * 一个阶段的一次执行。
 */
export interface WorkflowStep {
  /** Step ID。 */
  stepId: string;
  /** 所属 Run。 */
  runId: string;
  /** 阶段。 */
  stage: WorkflowStage;
  /** 执行状态。 */
  status: WorkflowStepStatus;
  /** 取消前的状态。未取消时为 null。 */
  priorStatus: WorkflowStepStatus | null;
  /** 输入 Artifact。意图阶段引用异常快照。 */
  inputArtifactIds: string[];
  /** 本阶段产出的候选 Artifact。 */
  outputArtifactIds: string[];
  /** 开始时间。未开始为 null。 */
  startedAt: string | null;
  /** 结束时间。未结束为 null。 */
  finishedAt: string | null;
  /** 失败或取消原因。 */
  error: string | null;
  /** 从 1 开始的执行次数。重试递增。 */
  attempt: number;
}

/**
 * 阶段产物。payload 保存 MCP 候选原文。
 */
export interface WorkflowArtifact {
  /** Artifact ID。候选使用 MCP 返回的 artifactId。 */
  artifactId: string;
  /** 所属 Run。 */
  runId: string;
  /** 产出它的 Step。异常快照没有执行 Step 时为空字符串。 */
  stepId: string;
  /** 产物类型。 */
  artifactType: WorkflowArtifactType;
  /** 产出阶段。异常快照为 PREPARATION。 */
  stage: WorkflowStage | "PREPARATION";
  /** 上游 Artifact。 */
  sourceArtifactIds: string[];
  /** 用户选择使用的候选 ID。异常快照为 null。 */
  candidateId: string | null;
  /** MCP 候选或异常快照正文。 */
  payload: Record<string, unknown>;
  /** 创建时间。 */
  createdAt: string;
  /** 同一候选登记版本。首次为 1。 */
  version: number;
  /** 是否仍可被选择。 */
  recordStatus: WorkflowRecordStatus;
  /** 被替代的时间。 */
  supersededAt: string | null;
  /** 数据质量。mock 来自工具响应，不在这里写死。 */
  dataQuality: {
    /** 工具声明是否为模拟数据。 */
    mock: boolean;
    /** 工具声明是否为推断内容。没有该字段时为 null。 */
    inferred: boolean | null;
    /** 来源系统或 meta.source。 */
    source: string;
  };
}

/**
 * 用户对一个候选的正式选择。
 */
export interface WorkflowSelection {
  /** 选择 ID。 */
  selectionId: string;
  /** 所属 Run。 */
  runId: string;
  /** 产出该候选的 Step。 */
  stepId: string;
  /** 阶段。 */
  stage: WorkflowStage;
  /** 被选中的 Artifact。 */
  selectedArtifactId: string;
  /** 被选中的 candidateId。 */
  candidateId: string;
  /** 选择时间。 */
  createdAt: string;
  /** 是否仍是该阶段的当前选择。 */
  status: WorkflowSelectionStatus;
  /** 上一阶段的有效选择。意图阶段为 null。 */
  upstreamSelectionId: string | null;
  /** 被替代的时间。 */
  supersededAt: string | null;
}

/**
 * Repository 保存的整库。
 */
export interface WorkflowDatabase {
  /** 全部 Run。 */
  runs: WorkflowRun[];
  /** 全部 Step。 */
  steps: WorkflowStep[];
  /** 全部 Artifact。 */
  artifacts: WorkflowArtifact[];
  /** 全部 Selection。 */
  selections: WorkflowSelection[];
}

/**
 * 创建 Run 时从 Task A Handoff 读取的字段。
 */
export interface WorkflowRunCreateInput {
  /** 确认快照 ID。 */
  preparationId: string;
  /** 场景 ID。 */
  scenarioId: string;
  /** 查询快照 ID。 */
  querySnapshotId: string;
  /** 冻结的异常 ID。 */
  selectedAnomalyIds: string[];
  /** 工具声明的 mock。 */
  sourceMock: boolean;
  /** 工具来源。 */
  sourceSystem: string;
}

/** 四个阶段的固定顺序。 */
export const WORKFLOW_STAGES: readonly WorkflowStage[] = [
  "INTENT_ANALYSIS",
  "BLUE_PLAN",
  "RED_PLAN",
  "RISK_ASSESSMENT",
];

/**
 * 阶段对应的 MCP 工具。
 *
 * @param stage - 阶段
 */
export function toolForStage(stage: WorkflowStage): string {
  if (stage === "INTENT_ANALYSIS") {
    return "get_cloudmap_intent_candidates";
  }
  if (stage === "BLUE_PLAN") {
    return "get_cloudmap_blue_plan_candidates";
  }
  if (stage === "RED_PLAN") {
    return "get_cloudmap_red_plan_candidates";
  }
  return "get_cloudmap_risk_assessment";
}

/**
 * 阶段对应的候选产物类型。
 *
 * @param stage - 阶段
 */
export function artifactTypeForStage(stage: WorkflowStage): WorkflowArtifactType {
  if (stage === "INTENT_ANALYSIS") {
    return "INTENT_CANDIDATE";
  }
  if (stage === "BLUE_PLAN") {
    return "BLUE_PLAN_CANDIDATE";
  }
  if (stage === "RED_PLAN") {
    return "RED_PLAN_CANDIDATE";
  }
  return "RISK_ASSESSMENT";
}

/**
 * MCP 候选上的 artifactType 字面量。
 *
 * @param stage - 阶段
 */
export function mcpArtifactTypeForStage(stage: WorkflowStage): "INTENT" | "BLUE_PLAN" | "RED_PLAN" | "ASSESSMENT" {
  if (stage === "INTENT_ANALYSIS") {
    return "INTENT";
  }
  if (stage === "BLUE_PLAN") {
    return "BLUE_PLAN";
  }
  if (stage === "RED_PLAN") {
    return "RED_PLAN";
  }
  return "ASSESSMENT";
}

/**
 * 当前阶段的下游阶段。
 *
 * @param stage - 已变化的上游阶段
 */
export function downstreamStages(stage: WorkflowStage): WorkflowStage[] {
  const index = WORKFLOW_STAGES.indexOf(stage);
  return WORKFLOW_STAGES.slice(index + 1);
}

/**
 * 空库。
 */
export function emptyWorkflowDatabase(): WorkflowDatabase {
  return { runs: [], steps: [], artifacts: [], selections: [] };
}
