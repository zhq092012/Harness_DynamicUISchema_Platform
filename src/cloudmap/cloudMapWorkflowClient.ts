/**
 * 浏览器访问云图 Workflow API。
 * 不调用 MCP，也不保存权威 Run 状态。
 */
import type { CloudMapAnalysisHandoff } from "@/cloudmap/cloudMapTypes";

/** 服务端返回的 Run。 */
export interface CloudMapWorkflowRun {
  /** Run ID。 */
  runId: string;
  /** 关联的确认快照。 */
  preparationId: string;
  /** 场景。 */
  scenarioId: string;
  /** 查询快照。 */
  querySnapshotId: string;
  /** 冻结的异常。 */
  selectedAnomalyIds: string[];
  /** 当前阶段。 */
  currentStage: string;
  /** 总体状态。 */
  status: string;
  /** 最近错误。 */
  error: string | null;
  /** 是否可以重试。 */
  recovery: "NONE" | "RETRY_AVAILABLE";
}

/** 服务端返回的 Step。 */
export interface CloudMapWorkflowStep {
  /** Step ID。 */
  stepId: string;
  /** 阶段。 */
  stage: string;
  /** 执行状态。 */
  status: string;
  /** 取消前状态。 */
  priorStatus: string | null;
  /** 第几次执行。 */
  attempt: number;
  /** 错误。 */
  error: string | null;
}

/** 服务端返回的 Artifact。 */
export interface CloudMapWorkflowArtifact {
  /** Artifact ID。 */
  artifactId: string;
  /** 类型。 */
  artifactType: string;
  /** 阶段。 */
  stage: string;
  /** 候选 ID。 */
  candidateId: string | null;
  /** 是否仍可选择。 */
  recordStatus: string;
  /** MCP 原文。只读取实际存在的字段。 */
  payload: {
    /** 摘要。 */
    summary?: string;
    /** 详情。 */
    details?: string;
    /** 风险评估正文。 */
    assessment?: unknown;
  };
  /** 数据质量。 */
  dataQuality: { mock: boolean; source: string };
}

/** 服务端返回的 Selection。 */
export interface CloudMapWorkflowSelection {
  /** 选择 ID。 */
  selectionId: string;
  /** 阶段。 */
  stage: string;
  /** Artifact。 */
  selectedArtifactId: string;
  /** 候选 ID。 */
  candidateId: string;
  /** 是否当前有效。 */
  status: string;
}

/** 一个 Run 的完整读模型。 */
export interface CloudMapWorkflowBundle {
  /** Run。 */
  run: CloudMapWorkflowRun;
  /** Step。 */
  steps: CloudMapWorkflowStep[];
  /** Artifact。 */
  artifacts: CloudMapWorkflowArtifact[];
  /** Selection。 */
  selections: CloudMapWorkflowSelection[];
}

/**
 * 用确认快照创建 Run。
 *
 * @param handoff - Task A 确认结果
 */
export async function createCloudMapWorkflowRun(handoff: CloudMapAnalysisHandoff): Promise<CloudMapWorkflowRun> {
  return request("/api/cloudmap/workflow/runs", {
    method: "POST",
    body: JSON.stringify({
      preparationId: handoff.preparationId,
      scenarioId: handoff.scenarioId,
      querySnapshotId: handoff.querySnapshotId,
      selectedAnomalyIds: handoff.selectedAnomalyIds,
      source: handoff.source,
    }),
  });
}

/**
 * 列出可恢复的 Run。
 */
export async function listCloudMapWorkflowRuns(): Promise<CloudMapWorkflowRun[]> {
  const body = await request<{ runs: CloudMapWorkflowRun[] }>("/api/cloudmap/workflow/runs");
  return body.runs;
}

/**
 * @param runId - Run ID
 */
export async function loadCloudMapWorkflowRun(runId: string): Promise<CloudMapWorkflowBundle> {
  return request(`/api/cloudmap/workflow/runs/${encodeURIComponent(runId)}`);
}

/**
 * @param runId - Run ID
 * @param stage - 阶段
 */
export async function executeCloudMapWorkflowStage(runId: string, stage: string): Promise<CloudMapWorkflowBundle> {
  await request(`/api/cloudmap/workflow/runs/${encodeURIComponent(runId)}/stages/${stage}/execute`, { method: "POST", body: "{}" });
  return loadCloudMapWorkflowRun(runId);
}

/**
 * @param runId - Run ID
 * @param stage - 失败阶段
 */
export async function retryCloudMapWorkflowStage(runId: string, stage: string): Promise<CloudMapWorkflowBundle> {
  await request(`/api/cloudmap/workflow/runs/${encodeURIComponent(runId)}/stages/${stage}/retry`, { method: "POST", body: "{}" });
  return loadCloudMapWorkflowRun(runId);
}

/**
 * @param runId - Run ID
 * @param artifactId - 候选 Artifact
 */
export async function selectCloudMapWorkflowCandidate(runId: string, artifactId: string): Promise<CloudMapWorkflowBundle> {
  await request(`/api/cloudmap/workflow/runs/${encodeURIComponent(runId)}/selections`, {
    method: "POST",
    body: JSON.stringify({ artifactId }),
  });
  return loadCloudMapWorkflowRun(runId);
}

/**
 * @param path - API 路径
 * @param init - fetch 参数
 */
async function request<T>(path: string, init?: { method?: string; body?: string }): Promise<T> {
  const response = await fetch(path, {
    method: init?.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: init?.body,
  });
  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error ?? `Workflow 请求失败: HTTP ${response.status}`);
  }
  return payload;
}
