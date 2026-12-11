/**
 * 云图 Workflow 状态服务。
 * 页面不直接改 Run。阶段工具只调用意图、蓝方和红方，不调用风险评估。
 */
import { randomUUID } from "node:crypto";
import type { WorkflowRepository } from "./workflowRepository.ts";
import {
  artifactTypeForStage,
  downstreamStages,
  emptyWorkflowDatabase,
  mcpArtifactTypeForStage,
  toolForStage,
  type WorkflowArtifact,
  type WorkflowDatabase,
  type WorkflowRun,
  type WorkflowRunCreateInput,
  type WorkflowSelection,
  type WorkflowStage,
  type WorkflowStep,
} from "./workflowModel.ts";

/**
 * 业务规则或契约错误。status 用于 HTTP 映射。
 */
export class WorkflowRuleError extends Error {
  /**
   * @param message - 给用户和日志的说明
   * @param statusCode - 409 规则拒绝，404 不存在，502 工具失败
   */
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
  }
}

/**
 * 一次阶段执行的返回。idempotent 为 true 时没有再次调用 MCP。
 */
export interface WorkflowStageExecution {
  /** 当前 Run。 */
  run: WorkflowRun;
  /** 本次或已存在的 Step。 */
  step: WorkflowStep;
  /** 是否复用了已有执行。 */
  idempotent: boolean;
}

/** MCP 工具调用。返回 structuredContent。 */
export type WorkflowToolCaller = (
  name: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

/**
 * 从 MCP 候选读出的登记字段。
 */
interface CandidateDraft {
  /** MCP artifactId。 */
  artifactId: string;
  /** MCP candidateId。风险评估结果没有候选 ID。 */
  candidateId: string | null;
  /** 原文。 */
  payload: Record<string, unknown>;
  /** 工具声明的 mock。 */
  mock: boolean;
  /** 工具声明的 inferred。 */
  inferred: boolean | null;
}

/**
 * Workflow 权威状态。
 */
export class WorkflowService {
  /** 所有读改写串行，避免不同 Run 的保存互相覆盖。 */
  private commitChain: Promise<void> = Promise.resolve();
  /** 同一 Run、同一阶段进行中的工具调用。重复点击共享这一次。 */
  private readonly inflight = new Map<string, Promise<WorkflowStageExecution>>();

  /**
   * @param repository - 内存或文件库
   * @param callTool - MCP 调用。测试注入假实现。
   * @param now - 时间源
   */
  constructor(
    private readonly repository: WorkflowRepository,
    private readonly callTool: WorkflowToolCaller,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  /**
   * 由 Task A Handoff 创建 Run，并登记异常快照。
   * 同一个 preparationId 再次调用返回已有 Run。
   *
   * @param input - 确认快照
   */
  async createRun(input: WorkflowRunCreateInput): Promise<WorkflowRun> {
    return this.commit((database) => {
      const existing = database.runs.find((run) => run.preparationId === input.preparationId);
      if (existing) {
        return existing;
      }
      if (!input.preparationId || !input.scenarioId || !input.querySnapshotId) {
        throw new WorkflowRuleError("创建 Run 缺少 preparationId、scenarioId 或 querySnapshotId", 409);
      }
      if (input.selectedAnomalyIds.length === 0) {
        throw new WorkflowRuleError("创建 Run 至少需要一个异常 ID", 409);
      }
      const createdAt = this.now();
      const run: WorkflowRun = {
        runId: id("run"),
        preparationId: input.preparationId,
        scenarioId: input.scenarioId,
        querySnapshotId: input.querySnapshotId,
        selectedAnomalyIds: [...input.selectedAnomalyIds],
        currentStage: "INTENT_ANALYSIS",
        status: "ACTIVE",
        stepIds: [],
        createdAt,
        updatedAt: createdAt,
        error: null,
        recovery: "NONE",
      };
      const snapshot: WorkflowArtifact = {
        artifactId: id("art"),
        runId: run.runId,
        stepId: "",
        artifactType: "ANOMALY_SNAPSHOT",
        stage: "PREPARATION",
        sourceArtifactIds: [],
        candidateId: null,
        payload: {
          querySnapshotId: input.querySnapshotId,
          selectedAnomalyIds: [...input.selectedAnomalyIds],
        },
        createdAt,
        version: 1,
        recordStatus: "ACTIVE",
        supersededAt: null,
        dataQuality: {
          mock: input.sourceMock,
          inferred: null,
          source: input.sourceSystem,
        },
      };
      database.runs.push(run);
      database.artifacts.push(snapshot);
      return run;
    });
  }

  /**
   * @param runId - Run ID
   */
  async getRun(runId: string): Promise<WorkflowRun> {
    const database = await this.repository.load();
    return requireRun(database, runId);
  }

  /**
   * 全部 Run，新的在前。
   */
  async listRuns(): Promise<WorkflowRun[]> {
    const database = await this.repository.load();
    return [...database.runs].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  /**
   * @param runId - Run ID
   */
  async getRunSteps(runId: string): Promise<WorkflowStep[]> {
    const database = await this.repository.load();
    requireRun(database, runId);
    return database.steps.filter((step) => step.runId === runId);
  }

  /**
   * @param runId - Run ID
   */
  async getRunArtifacts(runId: string): Promise<WorkflowArtifact[]> {
    const database = await this.repository.load();
    requireRun(database, runId);
    return database.artifacts.filter((artifact) => artifact.runId === runId);
  }

  /**
   * @param runId - Run ID
   */
  async getRunSelections(runId: string): Promise<WorkflowSelection[]> {
    const database = await this.repository.load();
    requireRun(database, runId);
    return database.selections.filter((selection) => selection.runId === runId);
  }

  /**
   * 执行一个阶段。已有 RUNNING 或 SUCCEEDED 的当前 Step 时不再次调用工具。
   *
   * @param runId - Run ID
   * @param stage - 目标阶段
   */
  async executeStage(runId: string, stage: WorkflowStage): Promise<WorkflowStageExecution> {
    return this.startStage(runId, stage, false);
  }

  /**
   * 重试最近一次失败的阶段。
   *
   * @param runId - Run ID
   * @param stage - 失败阶段
   */
  async retryStage(runId: string, stage: WorkflowStage): Promise<WorkflowStageExecution> {
    return this.startStage(runId, stage, true);
  }

  /**
   * 选择当前阶段的一个候选，并让下游失效。
   *
   * @param runId - Run ID
   * @param artifactId - MCP artifactId
   */
  async selectCandidate(runId: string, artifactId: string): Promise<WorkflowSelection> {
    return this.commit((database) => {
      const run = requireRun(database, runId);
      const artifact = database.artifacts.find(
        (item) => item.artifactId === artifactId && item.runId === runId && item.recordStatus === "ACTIVE",
      );
      if (!artifact || artifact.recordStatus !== "ACTIVE" || !artifact.candidateId) {
        throw new WorkflowRuleError(`Artifact 不存在或已失效: ${artifactId}`, 404);
      }
      if (artifact.stage === "PREPARATION" || artifact.artifactType === "RISK_ASSESSMENT") {
        throw new WorkflowRuleError("这个产物不能作为候选选择", 409);
      }
      const stage = artifact.stage;
      const already = database.selections.find(
        (selection) => selection.runId === runId && selection.stage === stage && selection.status === "ACTIVE" && selection.selectedArtifactId === artifact.artifactId,
      );
      if (already) {
        return already;
      }
      const step = database.steps.find((item) => item.stepId === artifact.stepId && item.runId === runId && item.status === "SUCCEEDED");
      if (!step) {
        throw new WorkflowRuleError("只能选择已成功阶段产出的候选", 409);
      }
      const timestamp = this.now();
      for (const selection of database.selections) {
        if (selection.runId === runId && selection.stage === stage && selection.status === "ACTIVE") {
          selection.status = "SUPERSEDED";
          selection.supersededAt = timestamp;
        }
      }
      this.invalidateDownstream(database, runId, stage, timestamp);
      const upstream = activeSelection(database, runId, previousStage(stage));
      const selection: WorkflowSelection = {
        selectionId: id("sel"),
        runId,
        stepId: step.stepId,
        stage,
        selectedArtifactId: artifact.artifactId,
        candidateId: artifact.candidateId,
        createdAt: timestamp,
        status: "ACTIVE",
        upstreamSelectionId: upstream?.selectionId ?? null,
        supersededAt: null,
      };
      database.selections.push(selection);
      run.currentStage = nextStage(stage);
      run.status = "ACTIVE";
      run.error = null;
      run.recovery = "NONE";
      run.updatedAt = timestamp;
      return selection;
    });
  }

  /**
   * 重复点击共享同一次工具调用。工具返回后只写回仍处于本次 RUNNING 的 Step。
   *
   * @param runId - Run ID
   * @param stage - 阶段
   * @param retry - 是否为失败重试
   */
  private startStage(runId: string, stage: WorkflowStage, retry: boolean): Promise<WorkflowStageExecution> {
    const key = `${runId}:${stage}:${retry ? "retry" : "execute"}`;
    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }
    const promise = this.executeStageBody(runId, stage, retry).finally(() => {
      if (this.inflight.get(key) === promise) {
        this.inflight.delete(key);
      }
    });
    this.inflight.set(key, promise);
    return promise;
  }

  /**
   * @param runId - Run ID
   * @param stage - 阶段
   * @param retry - 是否只接受失败重试
   */
  private async executeStageBody(
    runId: string,
    stage: WorkflowStage,
    retry: boolean,
  ): Promise<WorkflowStageExecution> {
    const prepared = await this.commit((database) => {
      const run = requireRun(database, runId);
      const current = latestEffectiveStep(database, runId, stage);
      if (!retry && current && (current.status === "RUNNING" || current.status === "SUCCEEDED")) {
        return { kind: "existing" as const, run, step: current };
      }
      if (retry) {
        if (!current || current.status !== "FAILED") {
          throw new WorkflowRuleError("只有失败的阶段可以重试", 409);
        }
      } else if (current?.status === "FAILED") {
        throw new WorkflowRuleError("阶段已失败，请使用重试", 409);
      }
      this.assertStageReady(database, run, stage);
      const timestamp = this.now();
      const snapshot = database.artifacts.find(
        (item) => item.runId === runId && item.artifactType === "ANOMALY_SNAPSHOT" && item.recordStatus === "ACTIVE",
      );
      if (!snapshot) {
        throw new WorkflowRuleError("Run 缺少异常快照", 409);
      }
      const inputArtifactIds = stage === "INTENT_ANALYSIS"
        ? [snapshot.artifactId]
        : sourceArtifactIdsForStage(database, runId, stage);
      const attempt = (current?.attempt ?? 0) + 1;
      const step: WorkflowStep = {
        stepId: id("step"),
        runId,
        stage,
        status: "RUNNING",
        priorStatus: null,
        inputArtifactIds,
        outputArtifactIds: [],
        startedAt: timestamp,
        finishedAt: null,
        error: null,
        attempt,
      };
      database.steps.push(step);
      run.stepIds.push(step.stepId);
      run.status = "ACTIVE";
      run.currentStage = stage;
      run.error = null;
      run.recovery = "NONE";
      run.updatedAt = timestamp;
      return {
        kind: "started" as const,
        stepId: step.stepId,
        attempt,
        inputArtifactIds,
        args: toolArgs(database, run, stage),
      };
    });
    if (prepared.kind === "existing") {
      return { run: prepared.run, step: prepared.step, idempotent: true };
    }

    try {
      const payload = await this.callTool(toolForStage(stage), prepared.args);
      const candidates = readCandidates(payload, stage);
      return await this.commit((database) => {
        const savedRun = requireRun(database, runId);
        const savedStep = requireStep(database, prepared.stepId);
        if (!canApplyStageResult(savedStep, prepared.attempt)) {
          return { run: savedRun, step: savedStep, idempotent: true };
        }
        const finishedAt = this.now();
        for (const candidate of candidates) {
          database.artifacts.push({
            artifactId: candidate.artifactId,
            runId,
            stepId: prepared.stepId,
            artifactType: artifactTypeForStage(stage),
            stage,
            sourceArtifactIds: prepared.inputArtifactIds,
            candidateId: candidate.candidateId,
            payload: candidate.payload,
            createdAt: finishedAt,
            version: 1,
            recordStatus: "ACTIVE",
            supersededAt: null,
            dataQuality: {
              mock: candidate.mock,
              inferred: candidate.inferred,
              source: toolForStage(stage),
            },
          });
          savedStep.outputArtifactIds.push(candidate.artifactId);
        }
        savedStep.status = "SUCCEEDED";
        savedStep.finishedAt = finishedAt;
        if (stage === "RISK_ASSESSMENT") {
          if (candidates.length === 0) {
            savedRun.status = "ACTIVE";
            savedRun.currentStage = "RISK_ASSESSMENT";
            savedRun.error = "工具没有返回风险评估结果";
          } else {
            savedRun.status = "COMPLETED";
            savedRun.currentStage = "COMPLETE";
            savedRun.error = null;
          }
        } else {
          savedRun.status = "WAITING_SELECTION";
          savedRun.error = candidates.length === 0 ? "工具没有返回候选，不能自动进入下一阶段" : null;
        }
        savedRun.recovery = "NONE";
        savedRun.updatedAt = finishedAt;
        return { run: savedRun, step: savedStep, idempotent: false };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "阶段工具调用失败";
      await this.commit((database) => {
        const savedRun = requireRun(database, runId);
        const savedStep = requireStep(database, prepared.stepId);
        if (!canApplyStageResult(savedStep, prepared.attempt)) {
          return;
        }
        const finishedAt = this.now();
        savedStep.status = "FAILED";
        savedStep.error = message;
        savedStep.finishedAt = finishedAt;
        savedRun.status = "FAILED";
        savedRun.error = message;
        savedRun.recovery = "RETRY_AVAILABLE";
        savedRun.updatedAt = finishedAt;
      });
      throw new WorkflowRuleError(message, 502);
    }
  }

  /**
   * @param database - 当前库
   * @param run - Run
   * @param stage - 要执行的阶段
   */
  private assertStageReady(database: WorkflowDatabase, run: WorkflowRun, stage: WorkflowStage): void {
    const required = prerequisiteStage(stage);
    if (!required) {
      return;
    }
    const previous = latestEffectiveStep(database, run.runId, required);
    if (!previous || previous.status !== "SUCCEEDED") {
      throw new WorkflowRuleError(`${stage} 需要 ${required} 已成功`, 409);
    }
    const selection = activeSelection(database, run.runId, required);
    if (!selection) {
      throw new WorkflowRuleError(`${stage} 需要已选择的上游候选`, 409);
    }
    if (stage === "RISK_ASSESSMENT") {
      for (const earlier of ["INTENT_ANALYSIS", "BLUE_PLAN", "RED_PLAN"] as const) {
        if (!activeSelection(database, run.runId, earlier)) {
          throw new WorkflowRuleError(`风险评估缺少有效的 ${earlier} 选择`, 409);
        }
      }
    }
  }

  /**
   * @param database - 当前库
   * @param runId - Run ID
   * @param stage - 发生变化的阶段
   * @param timestamp - 失效时间
   */
  private invalidateDownstream(
    database: WorkflowDatabase,
    runId: string,
    stage: WorkflowStage,
    timestamp: string,
  ): void {
    const downstream = new Set(downstreamStages(stage));
    for (const step of database.steps) {
      if (step.runId !== runId || !downstream.has(step.stage) || step.status === "CANCELLED") {
        continue;
      }
      step.priorStatus = step.status;
      step.status = "CANCELLED";
      step.error = "上游选择已变化";
      step.finishedAt = timestamp;
    }
    for (const selection of database.selections) {
      if (selection.runId === runId && downstream.has(selection.stage) && selection.status === "ACTIVE") {
        selection.status = "SUPERSEDED";
        selection.supersededAt = timestamp;
      }
    }
    for (const artifact of database.artifacts) {
      if (artifact.runId === runId && artifact.stage !== "PREPARATION" && downstream.has(artifact.stage) && artifact.recordStatus === "ACTIVE") {
        artifact.recordStatus = "SUPERSEDED";
        artifact.supersededAt = timestamp;
      }
    }
  }

  /**
   * 串行读改写。action 抛错时不保存，已成功的其他 Run 不会被半截写入覆盖。
   *
   * @param action - 就地修改已加载的库
   */
  private commit<T>(action: (database: WorkflowDatabase) => T): Promise<T> {
    const task = this.commitChain.then(async () => {
      const database = await this.repository.load();
      const result = action(database);
      await this.repository.save(database);
      return result;
    });
    this.commitChain = task.then(() => undefined, () => undefined);
    return task;
  }
}

/**
 * @param database - 库
 * @param runId - Run ID
 */
/**
 * 只允许把结果写回仍属于这一次尝试的 RUNNING Step。
 *
 * @param step - 当前 Step
 * @param attempt - 发起调用时的尝试次数
 */
export function canApplyStageResult(step: WorkflowStep, attempt: number): boolean {
  return step.status === "RUNNING" && step.attempt === attempt;
}

function requireRun(database: WorkflowDatabase, runId: string): WorkflowRun {
  const run = database.runs.find((item) => item.runId === runId);
  if (!run) {
    throw new WorkflowRuleError(`WorkflowRun 不存在: ${runId}`, 404);
  }
  return run;
}

/**
 * @param database - 库
 * @param stepId - Step ID
 */
function requireStep(database: WorkflowDatabase, stepId: string): WorkflowStep {
  const step = database.steps.find((item) => item.stepId === stepId);
  if (!step) {
    throw new WorkflowRuleError(`WorkflowStep 不存在: ${stepId}`, 404);
  }
  return step;
}

/**
 * 当前仍有效的最近一次阶段执行。已取消的不挡住重跑。
 *
 * @param database - 库
 * @param runId - Run ID
 * @param stage - 阶段
 */
function latestEffectiveStep(database: WorkflowDatabase, runId: string, stage: WorkflowStage): WorkflowStep | undefined {
  return [...database.steps].reverse().find((step) => step.runId === runId && step.stage === stage && step.status !== "CANCELLED");
}

/**
 * @param database - 库
 * @param runId - Run ID
 * @param stage - 阶段。null 表示没有上游。
 */
function activeSelection(
  database: WorkflowDatabase,
  runId: string,
  stage: WorkflowStage | null,
): WorkflowSelection | undefined {
  if (!stage) {
    return undefined;
  }
  return database.selections.find((selection) => selection.runId === runId && selection.stage === stage && selection.status === "ACTIVE");
}

/**
 * @param stage - 当前阶段
 */
function prerequisiteStage(stage: WorkflowStage): WorkflowStage | null {
  return previousStage(stage);
}

function previousStage(stage: WorkflowStage): WorkflowStage | null {
  if (stage === "BLUE_PLAN") {
    return "INTENT_ANALYSIS";
  }
  if (stage === "RED_PLAN") {
    return "BLUE_PLAN";
  }
  if (stage === "RISK_ASSESSMENT") {
    return "RED_PLAN";
  }
  return null;
}

/**
 * @param stage - 刚完成选择的阶段
 */
function nextStage(stage: WorkflowStage): WorkflowRun["currentStage"] {
  if (stage === "INTENT_ANALYSIS") {
    return "BLUE_PLAN";
  }
  if (stage === "BLUE_PLAN") {
    return "RED_PLAN";
  }
  if (stage === "RED_PLAN") {
    return "RISK_ASSESSMENT";
  }
  return "COMPLETE";
}

/**
 * @param database - 库
 * @param runId - Run ID
 * @param stage - 蓝方或红方
 */
function sourceArtifactIdsForStage(database: WorkflowDatabase, runId: string, stage: WorkflowStage): string[] {
  if (stage === "RISK_ASSESSMENT") {
    return (["INTENT_ANALYSIS", "BLUE_PLAN", "RED_PLAN"] as const).flatMap((item) => {
      const selection = activeSelection(database, runId, item);
      return selection ? [selection.selectedArtifactId] : [];
    });
  }
  const upstream = stage === "BLUE_PLAN" ? "INTENT_ANALYSIS" : "BLUE_PLAN";
  const selection = activeSelection(database, runId, upstream);
  return selection ? [selection.selectedArtifactId] : [];
}

/**
 * @param database - 库
 * @param run - Run
 * @param stage - 阶段
 */
function toolArgs(database: WorkflowDatabase, run: WorkflowRun, stage: WorkflowStage): Record<string, unknown> {
  if (stage === "INTENT_ANALYSIS") {
    return { scenarioId: run.scenarioId, selectedAnomalyIds: [...run.selectedAnomalyIds] };
  }
  if (stage === "BLUE_PLAN") {
    const selection = activeSelection(database, run.runId, "INTENT_ANALYSIS");
    return { scenarioId: run.scenarioId, selectedIntentCandidateId: selection?.candidateId };
  }
  if (stage === "RED_PLAN") {
    const selection = activeSelection(database, run.runId, "BLUE_PLAN");
    return { scenarioId: run.scenarioId, selectedBluePlanCandidateId: selection?.candidateId };
  }
  return {
    scenarioId: run.scenarioId,
    selectedIntentCandidateId: activeSelection(database, run.runId, "INTENT_ANALYSIS")?.candidateId,
    selectedBluePlanCandidateId: activeSelection(database, run.runId, "BLUE_PLAN")?.candidateId,
    selectedRedPlanCandidateId: activeSelection(database, run.runId, "RED_PLAN")?.candidateId,
  };
}

/**
 * @param payload - MCP envelope
 * @param stage - 阶段
 */
function readCandidates(payload: unknown, stage: WorkflowStage): CandidateDraft[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("阶段工具响应不是对象");
  }
  const envelope = payload as Record<string, unknown>;
  if (envelope.status !== "success") {
    throw new Error(readError(envelope) ?? "阶段工具未返回 success");
  }
  const data = envelope.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("阶段工具 data 不是对象");
  }
  const artifacts = (data as { artifacts?: unknown }).artifacts;
  if (!Array.isArray(artifacts)) {
    throw new Error("阶段工具 data.artifacts 不是数组");
  }
  const expected = mcpArtifactTypeForStage(stage);
  return artifacts.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`artifacts[${index}] 不是对象`);
    }
    const row = item as Record<string, unknown>;
    if (typeof row.artifactId !== "string") {
      throw new Error(`artifacts[${index}] 缺少 artifactId`);
    }
    if (stage !== "RISK_ASSESSMENT" && typeof row.candidateId !== "string") {
      throw new Error(`artifacts[${index}] 缺少 candidateId`);
    }
    if (row.artifactType !== expected) {
      throw new Error(`artifacts[${index}].artifactType 不是 ${expected}`);
    }
    const quality = row.dataQuality;
    if (!quality || typeof quality !== "object" || Array.isArray(quality) || typeof (quality as { mock?: unknown }).mock !== "boolean") {
      throw new Error(`artifacts[${index}].dataQuality.mock 缺失`);
    }
    const qualityRecord = quality as { mock: boolean; inferred?: unknown };
    return {
      artifactId: row.artifactId,
      candidateId: typeof row.candidateId === "string" ? row.candidateId : null,
      payload: row,
      mock: qualityRecord.mock,
      inferred: typeof qualityRecord.inferred === "boolean" ? qualityRecord.inferred : null,
    };
  });
}

/**
 * @param envelope - 错误 envelope
 */
function readError(envelope: Record<string, unknown>): string | null {
  const error = envelope.error;
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

/**
 * @param prefix - ID 前缀
 */
function id(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

/** 供测试观察空库形状。 */
export { emptyWorkflowDatabase };
