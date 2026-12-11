/**
 * 云图 MCP 代理。
 * 浏览器只访问 /api/cloudmap/*。工具调用和 token 留在服务端。
 * 调用失败时返回错误，不回退到本地夹具。
 */
import type { Express, Request, Response } from "express";
import type { ZodType } from "zod";
import { CLOUDMAP_TOOLS } from "../src/cloudmap/cloudMapAdapter.ts";
import {
  cloudMapAnomalyQuerySchema,
  cloudMapScenarioInputSchema,
} from "../src/cloudmap/cloudMapQuerySchema.ts";
import { getDefaultMcpSession, withTimeout } from "./providers/mcp/mcpClientSession.ts";
import { extractJsonPayloadFromMcpResult } from "./providers/mcp/parseMcpToolResult.ts";
import { loadProviderRuntimeConfig } from "./providers/providerConfig.ts";

/**
 * 注册云图场景和异常查询。
 * 不注册意图、蓝方、红方和风险评估。
 *
 * @param app - Express 应用
 */
export function registerCloudMapRoutes(app: Express): void {
  app.post("/api/cloudmap/scenario", (req, res) => {
    void handleCloudMapTool(req, res, CLOUDMAP_TOOLS.scenario, cloudMapScenarioInputSchema);
  });
  app.post("/api/cloudmap/anomalies", (req, res) => {
    void handleCloudMapTool(req, res, CLOUDMAP_TOOLS.anomalies, cloudMapAnomalyQuerySchema);
  });
}

/**
 * 校验入参后调用已注册工具，并把 structuredContent 原样返回。
 *
 * @param req - 请求
 * @param res - 响应
 * @param toolName - MCP 工具名
 * @param schema - 与工具 inputSchema 对应的 Zod 对象
 */
async function handleCloudMapTool(
  req: Request,
  res: Response,
  toolName: string,
  schema: ZodType,
): Promise<void> {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues.map((issue) => `${issue.path.join(".") || toolName}: ${issue.message}`).join("；"),
    });
    return;
  }
  const args = parsed.data;
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    res.status(400).json({ error: `${toolName} 入参不是对象` });
    return;
  }
  try {
    const config = loadProviderRuntimeConfig();
    const session = getDefaultMcpSession(config);
    const result = await withTimeout(
      session.callTool(toolName, args as Record<string, unknown>),
      config.mcp.timeoutMs,
      toolName,
    );
    const payload = extractJsonPayloadFromMcpResult(result);
    res.status(200).json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : `${toolName} 调用失败`;
    res.status(502).json({ error: message });
  }
}
