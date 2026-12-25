/**
 * 旧版云图查询入口，保留参数校验及明确的停用响应。
 */
import type { Express, Request, Response } from "express";
import type { ZodType } from "zod";
import { CLOUDMAP_TOOLS } from "../src/cloudmap/cloudMapAdapter.ts";
import {
  cloudMapAnomalyQuerySchema,
  cloudMapScenarioInputSchema,
} from "../src/cloudmap/cloudMapQuerySchema.ts";

/**
 * 注册云图场景和异常查询。
 * 不注册意图、蓝方、红方和风险评估。
 *
 * @param app - Express 应用
 */
export function registerCloudMapRoutes(app: Express): void {
  app.post("/api/cloudmap/scenario", (req, res) => {
    handleRetiredQuery(req, res, CLOUDMAP_TOOLS.scenario, cloudMapScenarioInputSchema);
  });
  app.post("/api/cloudmap/anomalies", (req, res) => {
    handleRetiredQuery(req, res, CLOUDMAP_TOOLS.anomalies, cloudMapAnomalyQuerySchema);
  });
}

/**
 * 对旧客户端返回具体的参数错误或停用提示。
 *
 * @param req - 请求
 * @param res - 响应
 * @param toolName - MCP 工具名
 * @param schema - 与工具 inputSchema 对应的 Zod 对象
 */
function handleRetiredQuery(
  req: Request,
  res: Response,
  toolName: string,
  schema: ZodType,
): void {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues.map((issue) => `${issue.path.join(".") || toolName}: ${issue.message}`).join("；"),
    });
    return;
  }
  res.status(410).json({ error: "旧版云图查询已停用，请使用云图工作区的异常输入或本地演示案例" });
}
