import type { Express, Request, Response } from "express";
import { isHarnessConversationId } from "../src/agent/conversationId.js";
import { enrichHarnessBodyForArtifactExtract } from "../src/agent/enrichHarnessExtractBody.js";
import { extractAgentArtifact } from "../src/agent/extractAgentArtifact.js";
import { listCurrentTurnAssistantContentsFromRecord } from "../src/agent/harnessChatEnvelope.js";
import {
  formatToolCallDiagnostic,
  readToolNamesFromHarnessTrace,
} from "../src/agent/harnessResponseDiagnostics.js";
import { readHarnessDiagnostics } from "../src/agent/extractUiSchemaText.js";
import { commitAgentReportDocument } from "../src/schema/reportDocumentCommit.js";
import { parseGenerationMode, resolvePreferBusinessReport } from "../shared/agent/generationMode.ts";
import { composeHarnessGoal } from "./composeAgentGoal.js";
import {
  asRecord,
  chatTimeoutMs,
  fetchHarness,
  normalizeUpstreamStatus,
  readHarnessAgentId,
  readStatus,
  readUpstreamError,
  readUpstreamJson,
  requireConversationId,
  resolveHarnessBaseUrl,
  verifyConversationOwnership,
} from "./harnessUpstream.js";

/**
 * 前端 chat 请求体。currentSchema 只嵌入 goal 数据块，不作为新的 Harness 字段。
 */
interface AgentChatBody {
  message?: unknown;
  conversationId?: unknown;
  currentSchema?: unknown;
  generationMode?: unknown;
}

/**
 * 注册 Harness 会话与聊天代理。浏览器只访问 /api/harness/*。
 *
 * @param app - Express 应用
 */
export function registerAgentProxy(app: Express): void {
  app.post("/api/harness/conversations", handleCreateConversation);
  app.get("/api/harness/conversations", handleListConversations);
  app.get("/api/harness/conversations/:conversationId", handleGetConversation);
  app.post("/api/harness/agent/chat", handleAgentChat);
}

/**
 * POST /api/conversations 代理：创建真实 Harness 会话。
 */
async function handleCreateConversation(req: Request, res: Response): Promise<void> {
  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error });
    return;
  }

  const agentId = readHarnessAgentId();
  if (!agentId) {
    res.status(503).json({ success: false, error: "HARNESS_AGENT_ID 未配置" });
    return;
  }

  const body = asRecord(req.body) ?? {};
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : "新会话";
  const url = `${baseUrl.base}/api/conversations`;
  const fetched = await fetchHarness(url, {
    method: "POST",
    body: JSON.stringify({ agent_id: agentId, title }),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error });
    return;
  }

  if (fetched.response.status !== 201 && !fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
    });
    return;
  }

  const record = asRecord(parsed.body);
  const conversationId = record && typeof record.id === "string" ? record.id : undefined;
  if (!isHarnessConversationId(conversationId)) {
    res.status(502).json({ success: false, error: "Harness 创建会话未返回合法 id" });
    return;
  }

  console.log(`[agent-proxy] create conversation=${conversationId} title=${title}`);
  res.status(201).json({
    success: true,
    conversationId,
    title,
  });
}

/**
 * GET /api/conversations 代理：列表，不添加未确认的分页参数。
 */
async function handleListConversations(_req: Request, res: Response): Promise<void> {
  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error, conversations: [] });
    return;
  }

  const url = `${baseUrl.base}/api/conversations`;
  const fetched = await fetchHarness(url, { method: "GET" });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error, conversations: [] });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error, conversations: [] });
    return;
  }

  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
      conversations: [],
    });
    return;
  }

  const conversations = Array.isArray(parsed.body) ? parsed.body : [];
  res.status(200).json({ success: true, conversations });
}

/**
 * GET /api/conversations/{id} 代理：会话详情与 messages。
 */
async function handleGetConversation(req: Request, res: Response): Promise<void> {
  const idCheck = requireConversationId(req.params.conversationId);
  if (!idCheck.ok) {
    res.status(400).json({ success: false, error: idCheck.error });
    return;
  }

  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error });
    return;
  }

  const url = `${baseUrl.base}/api/conversations/${encodeURIComponent(idCheck.id)}`;
  const fetched = await fetchHarness(url, { method: "GET" });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error });
    return;
  }

  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
    });
    return;
  }

  const record = asRecord(parsed.body);
  const remoteId = record && typeof record.id === "string" ? record.id : undefined;
  if (remoteId !== idCheck.id) {
    res.status(403).json({ success: false, error: "Harness 会话 id 不一致" });
    return;
  }

  res.status(200).json({ success: true, conversation: parsed.body });
}

/**
 * GET 会话详情，用于从 messages/fullContent 恢复完整 assistant 正文。
 *
 * @param harnessBase - Harness 源站基址
 * @param conversationId - 会话 id
 */
async function fetchConversationDetailRecord(
  harnessBase: string,
  conversationId: string,
): Promise<Record<string, unknown> | undefined> {
  const url = `${harnessBase}/api/conversations/${encodeURIComponent(conversationId)}`;
  const fetched = await fetchHarness(url, { method: "GET", timeoutMs: chatTimeoutMs() });
  if (!fetched.ok || !fetched.response.ok) {
    return undefined;
  }
  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok || !parsed.body || typeof parsed.body !== "object" || Array.isArray(parsed.body)) {
    return undefined;
  }
  return parsed.body as Record<string, unknown>;
}

/**
 * 从 chat 响应提取产物；报告模式或首次失败时合并会话详情中的 messages/turns。
 *
 * @param harnessBase - Harness 源站
 * @param conversationId - 会话 id
 * @param chatBody - chat 原始 JSON
 * @param preferBusinessReport - 是否优先 ReportDocument
 */
async function extractArtifactWithConversationFallback(
  harnessBase: string,
  conversationId: string,
  chatBody: unknown,
  preferBusinessReport: boolean,
) {
  const baseRecord =
    chatBody && typeof chatBody === "object" && !Array.isArray(chatBody)
      ? (chatBody as Record<string, unknown>)
      : {};

  let record = baseRecord;
  if (preferBusinessReport) {
    const detail = await fetchConversationDetailRecord(harnessBase, conversationId);
    record = enrichHarnessBodyForArtifactExtract(baseRecord, detail);
  }

  let extracted = extractAgentArtifact(record, { preferBusinessReport });
  if (!extracted.ok) {
    const detail = await fetchConversationDetailRecord(harnessBase, conversationId);
    if (detail) {
      const merged = enrichHarnessBodyForArtifactExtract(baseRecord, detail);
      extracted = extractAgentArtifact(merged, { preferBusinessReport });
    }
  }
  return extracted;
}

/**
 * POST chat 代理：只向 Harness 发送 goal。
 */
async function handleAgentChat(req: Request, res: Response): Promise<void> {
  const baseUrl = resolveHarnessBaseUrl();
  if (!baseUrl.ok) {
    res.status(503).json({ error: baseUrl.error, currentSchemaForwarded: false });
    return;
  }

  const body = (req.body ?? {}) as AgentChatBody;
  const idCheck = requireConversationId(body.conversationId);
  if (!idCheck.ok) {
    res.status(400).json({ error: idCheck.error, currentSchemaForwarded: false });
    return;
  }
  const conversationId = idCheck.id;

  if (typeof body.message !== "string" || !body.message.trim()) {
    res.status(400).json({ conversationId, error: "message 不能为空", currentSchemaForwarded: false });
    return;
  }

  const owned = await verifyConversationOwnership(baseUrl.base, conversationId);
  if (!owned.ok) {
    res.status(owned.status).json({
      conversationId,
      error: owned.error,
      currentSchemaForwarded: false,
    });
    return;
  }

  const generationMode = parseGenerationMode(body.generationMode);
  if (
    body.generationMode !== undefined &&
    body.generationMode !== null &&
    String(body.generationMode).trim() !== "" &&
    !generationMode
  ) {
    res.status(400).json({
      conversationId,
      error:
        "generationMode 非法，允许：data-dashboard | situation-dashboard | report",
      currentSchemaForwarded: false,
    });
    return;
  }

  const messageText = body.message.trim();
  const preferBusinessReport = resolvePreferBusinessReport({
    generationMode,
    message: messageText,
  });
  const goal = composeHarnessGoal(messageText, body.currentSchema, {
    generationMode,
  });
  const schemaEmbedded = goal !== body.message.trim();
  const reportGoalHints = goal.includes("get_business_report_definition");

  const chatUrl = `${baseUrl.base}/api/conversations/${encodeURIComponent(conversationId)}/chat`;
  console.log(
    `[agent-proxy] chat conversation=${conversationId} generationMode=${generationMode ?? "-"} preferReport=${preferBusinessReport} reportGoalHints=${reportGoalHints} currentSchemaEmbeddedInGoal=${schemaEmbedded} goalLength=${goal.length}`,
  );

  const fetched = await fetchHarness(chatUrl, {
    method: "POST",
    body: JSON.stringify({ goal }),
    timeoutMs: chatTimeoutMs(),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({
      conversationId,
      error: fetched.error,
      currentSchemaForwarded: false,
    });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ conversationId, error: parsed.error, currentSchemaForwarded: false });
    return;
  }

  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      conversationId,
      status: readStatus(parsed.body),
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
      metadata: readHarnessDiagnostics(parsed.body),
      currentSchemaForwarded: false,
    });
    return;
  }

  const upstreamRecord =
    parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body)
      ? (parsed.body as Record<string, unknown>)
      : undefined;
  const turnAssistants = upstreamRecord
    ? listCurrentTurnAssistantContentsFromRecord(upstreamRecord)
    : [];
  const upstreamMeta = readHarnessDiagnostics(parsed.body);
  const traceTools = readToolNamesFromHarnessTrace(upstreamMeta?.trace);
  const calledBusinessReportTool = traceTools.includes("get_business_report_definition");

  const extracted = await extractArtifactWithConversationFallback(
    baseUrl.base,
    conversationId,
    parsed.body,
    preferBusinessReport,
  );
  if (!extracted.ok) {
    console.log(
      `[agent-proxy] extract-fail conversation=${conversationId} preferReport=${preferBusinessReport} reportGoalHints=${reportGoalHints} ${formatToolCallDiagnostic(upstreamMeta)} traceTools=${traceTools.join(",") || "-"} businessReportToolInTrace=${calledBusinessReportTool} turnAssistants=${turnAssistants.length} error=${extracted.error}`,
    );
    res.status(422).json({
      conversationId,
      status: extracted.status,
      error: extracted.error,
      metadata: extracted.metadata,
      responseSummary: extracted.responseSummary,
      currentSchemaForwarded: schemaEmbedded,
      preferBusinessReport,
      reportGoalHints,
      businessReportToolInTrace: calledBusinessReportTool,
      traceTools,
    });
    return;
  }

  console.log(
    `[agent-proxy] extracted conversation=${conversationId} artifactType=${extracted.artifactType} source=${extracted.source} preferReport=${preferBusinessReport} ${formatToolCallDiagnostic(upstreamMeta)} traceTools=${traceTools.join(",") || "-"} businessReportToolInTrace=${calledBusinessReportTool}`,
  );

  if (extracted.artifactType === "business-report") {
    const committed = commitAgentReportDocument(extracted.artifactText);
    if (!committed.ok || !committed.data) {
      res.status(422).json({
        conversationId,
        artifactType: "business-report",
        status: "done",
        error: `ReportDocument 校验未通过：${committed.errors.join("；")}`,
        reportValidationErrors: committed.errors,
        reportRepair: committed.diagnostics,
        metadata: extracted.metadata,
        currentSchemaForwarded: schemaEmbedded,
      });
      return;
    }

    console.log(
      `[agent-proxy] report done conversation=${conversationId} sections=${committed.data.sections.length} repairRounds=${committed.diagnostics.repairRounds}`,
    );

    res.status(200).json({
      conversationId,
      artifactType: "business-report",
      message: "业务报告生成完成",
      report: committed.data,
      reportDocumentText: committed.reportText,
      status: "done",
      metadata: extracted.metadata,
      currentSchemaForwarded: schemaEmbedded,
      reportWarnings: committed.warnings,
    });
    return;
  }

  if (extracted.artifactType === "ui-schema" && preferBusinessReport) {
    res.status(422).json({
      conversationId,
      artifactType: "ui-schema",
      status: "done",
      error:
        "报告任务收到 UI Schema 页面（components[]）。请输出 type=business-report 的 ReportDocument（metadata + sections）。",
      metadata: extracted.metadata,
      currentSchemaForwarded: schemaEmbedded,
      preferBusinessReport: true,
    });
    return;
  }

  const componentTypes = readComponentTypes(extracted.artifact);
  console.log(
    `[agent-proxy] done conversation=${conversationId} steps=${extracted.metadata.steps ?? "-"} toolCalls=${extracted.metadata.toolCalls ?? "-"} elapsed=${extracted.metadata.elapsed ?? "-"} components=${componentTypes.join(",") || "-"}`,
  );

  res.status(200).json({
    conversationId,
    artifactType: "ui-schema",
    message: "页面生成完成",
    uiSchema: extracted.artifact,
    status: "done",
    metadata: extracted.metadata,
    currentSchemaForwarded: schemaEmbedded,
  });
}

/**
 * 从 Schema 对象中提取组件 type 列表（服务端日志用）。
 *
 * @param uiSchema - 解析后的 Schema
 * @returns type 列表
 */
function readComponentTypes(uiSchema: Record<string, unknown>): string[] {
  if (!Array.isArray(uiSchema.components)) {
    return [];
  }
  return uiSchema.components
    .map((component) => {
      if (component && typeof component === "object" && "type" in component) {
        const type = (component as { type?: unknown }).type;
        return typeof type === "string" ? type : "";
      }
      return "";
    })
    .filter((type) => type.length > 0);
}