/**
 * 云图 Workflow HTTP。
 * 提供旧版工作流记录的读取与选择。
 */
import type { Express, Response } from "express";
import { WorkflowRuleError, WorkflowService } from "./cloudmap/workflowService.ts";
import { FileWorkflowRepository, defaultWorkflowStorePath } from "./cloudmap/workflowRepository.ts";
import type { WorkflowStage } from "./cloudmap/workflowModel.ts";

const STAGES = new Set<WorkflowStage>(["INTENT_ANALYSIS", "BLUE_PLAN", "RED_PLAN", "RISK_ASSESSMENT"]);

/**
 * 注册 Run 创建、查询、阶段执行、重试和选择。
 *
 * @param app - Express 应用
 * @param service - 默认使用开发 JSON 文件库
 */
export function registerCloudMapWorkflowRoutes(
  app: Express,
  service: WorkflowService = createDefaultWorkflowService(),
): void {
  app.post("/api/cloudmap/workflow/runs", (req, res) => {
    void respond(res, () => service.createRun(readCreateInput(req.body)));
  });
  app.get("/api/cloudmap/workflow/runs", (_req, res) => {
    void respond(res, async () => ({ runs: await service.listRuns() }));
  });
  app.get("/api/cloudmap/workflow/runs/:runId", async (req, res) => {
    await respond(res, async () => bundle(service, req.params.runId));
  });
  app.post("/api/cloudmap/workflow/runs/:runId/stages/:stage/execute", (req, res) => {
    void respond(res, () => service.executeStage(req.params.runId, readStage(req.params.stage)));
  });
  app.post("/api/cloudmap/workflow/runs/:runId/stages/:stage/retry", (req, res) => {
    void respond(res, () => service.retryStage(req.params.runId, readStage(req.params.stage)));
  });
  app.post("/api/cloudmap/workflow/runs/:runId/selections", (req, res) => {
    const artifactId = req.body?.artifactId;
    if (typeof artifactId !== "string" || !artifactId) {
      res.status(400).json({ error: "artifactId 不能为空" });
      return;
    }
    void respond(res, () => service.selectCandidate(req.params.runId, artifactId));
  });
}

/**
 * 进程内默认服务。文件库只用于开发恢复，不替代生产数据库。
 */
export function createDefaultWorkflowService(): WorkflowService {
  return new WorkflowService(new FileWorkflowRepository(defaultWorkflowStorePath()), async () => {
    throw new WorkflowRuleError("旧版阶段执行已停用，请使用云图深度分析工作区", 410);
  });
}

/**
 * @param service - 服务
 * @param runId - Run ID
 */
async function bundle(service: WorkflowService, runId: string) {
  const [run, steps, artifacts, selections] = await Promise.all([
    service.getRun(runId),
    service.getRunSteps(runId),
    service.getRunArtifacts(runId),
    service.getRunSelections(runId),
  ]);
  return { run, steps, artifacts, selections };
}

/**
 * @param body - 请求体
 */
function readCreateInput(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new WorkflowRuleError("创建 Run 的请求体不是对象", 400);
  }
  const record = body as Record<string, unknown>;
  const source = record.source;
  const sourceRecord = source && typeof source === "object" && !Array.isArray(source)
    ? source as Record<string, unknown>
    : null;
  if (!sourceRecord || typeof sourceRecord.mock !== "boolean" || typeof sourceRecord.system !== "string") {
    throw new WorkflowRuleError("创建 Run 需要 source.mock 和 source.system", 400);
  }
  if (!Array.isArray(record.selectedAnomalyIds) || record.selectedAnomalyIds.some((item) => typeof item !== "string")) {
    throw new WorkflowRuleError("selectedAnomalyIds 必须是字符串数组", 400);
  }
  return {
    preparationId: stringField(record, "preparationId"),
    scenarioId: stringField(record, "scenarioId"),
    querySnapshotId: stringField(record, "querySnapshotId"),
    selectedAnomalyIds: record.selectedAnomalyIds as string[],
    sourceMock: sourceRecord.mock,
    sourceSystem: sourceRecord.system,
  };
}

/**
 * @param record - 请求对象
 * @param key - 字段
 */
function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || !value) {
    throw new WorkflowRuleError(`${key} 不能为空`, 400);
  }
  return value;
}

/**
 * @param value - 路径参数
 */
function readStage(value: string): WorkflowStage {
  if (!STAGES.has(value as WorkflowStage)) {
    throw new WorkflowRuleError(`未知阶段: ${value}`, 400);
  }
  return value as WorkflowStage;
}

/**
 * @param res - 响应
 * @param action - 业务调用
 */
async function respond(res: Response, action: () => Promise<unknown>): Promise<void> {
  try {
    res.status(200).json(await action());
  } catch (error) {
    const statusCode = error instanceof WorkflowRuleError ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : "Workflow 请求失败";
    res.status(statusCode).json({ error: message });
  }
}
