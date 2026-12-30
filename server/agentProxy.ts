/**
 * 注册 Harness 会话与聊天代理。浏览器只访问 /api/harness/*。
 */
import type { Express, Request, Response } from "express";
import { isHarnessConversationId } from "../src/agent/conversationId.js";
import { enrichHarnessBodyForArtifactExtract } from "../src/agent/enrichHarnessExtractBody.js";
import { resolveHarnessTurnArtifact } from "../src/agent/resolveHarnessTurnArtifact.js";
import {
  formatToolCallDiagnostic,
  readToolNamesFromHarnessTrace,
} from "../src/agent/harnessResponseDiagnostics.js";
import { readHarnessDiagnostics } from "../src/agent/extractUiSchemaText.js";
import { parseGenerationMode, resolvePreferBusinessReport } from "../shared/agent/generationMode.ts";
import { hasRegistryBindings, wantsInlineSchemaData } from "../shared/agent/inlineSchemaData.ts";
import { parseUiSchemaStructure } from "../src/schema/uiSchema.ts";
import { composeHarnessGoal } from "./composeAgentGoal.js";
import {
  asRecord,
  chatTimeoutMs,
  fetchHarness,
  normalizeUpstreamStatus,
  readCloudMapHarnessAgentId,
  readHarnessAgentId,
  readStatus,
  readUpstreamError,
  readUpstreamJson,
  requireConversationId,
  resolveHarnessBaseUrl,
  verifyConversationOwnership,
} from "./harnessUpstream.js";
import { resolveCloudMapHarnessTurnAnswer } from "../src/cloudmap/resolveCloudMapHarnessTurnAnswer.js";
import {
  agentIdForSessionKind,
  buildCloudMapGoal,
  readSelectedContext,
  readSessionKind,
  selectedContextBelongsToConversation,
} from "./cloudmapChatGoal.js";
import { rememberConversationAgent, readRememberedConversationAgent } from "./cloudmapConversationBinding.js";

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
 * 注册代理路由
 *
 * @param app - Express 应用
 */
export function registerAgentProxy(app: Express): void {
  app.post("/api/harness/conversations", handleCreateConversation);// 创建会话
  app.get("/api/harness/conversations", handleListConversations);// 列表会话
  app.get("/api/harness/conversations/:conversationId", handleGetConversation);// 获取会话
  app.post("/api/harness/agent/chat", (req, res) => void handleAgentChat(req, res, false));
  app.post("/api/cloudmap/agent/chat", (req, res) => void handleAgentChat(req, res, true));
}

/** 只在服务端有明确 Agent 绑定时标识云图业务会话，未知时不猜测。 */
function annotateConversationScope(value: unknown): unknown {
  const record = asRecord(value);
  if (!record || typeof record.id !== "string") return value;
  const agentId = typeof record.agent_id === "string" ? record.agent_id : undefined;
  const remembered = readRememberedConversationAgent(record.id);
  const cloudAgent = readCloudMapHarnessAgentId();
  const uiAgent = readHarnessAgentId();
  const cloudmap = agentId && cloudAgent && agentId === cloudAgent && cloudAgent !== uiAgent
    || remembered?.sessionKind === "cloudmap" && (!agentId || agentId === remembered.agentId);
  return cloudmap ? { ...record, businessScope: "cloudmap" } : record;
}

/**
 * POST /api/conversations 代理：创建真实 Harness 会话。
 */
async function handleCreateConversation(req: Request, res: Response): Promise<void> {

  const baseUrl = resolveHarnessBaseUrl();// 解析 Harness 基址
  if (!baseUrl.ok) {
    res.status(503).json({ success: false, error: baseUrl.error });
    return;
  }

  const body = asRecord(req.body) ?? {};
  const sessionKindResult = readSessionKind(body);
  if (!sessionKindResult.ok) {
    res.status(400).json({ success: false, error: sessionKindResult.error });
    return;
  }
  const chosen = agentIdForSessionKind(
    sessionKindResult.sessionKind,
    readHarnessAgentId(),
    readCloudMapHarnessAgentId(),
  );
  if (!chosen.ok) {
    res.status(503).json({ success: false, error: chosen.error });
    return;
  }
  const agentId = chosen.agentId;

  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : "新会话";
  const url = `${baseUrl.base}/api/conversations`;// 构建请求 URL
  // 发送请求
  const fetched = await fetchHarness(url, {
    method: "POST",
    body: JSON.stringify({ agent_id: agentId, title }),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({ success: false, error: fetched.error });
    return;
  }

  const parsed = await readUpstreamJson(fetched.response);// 解析响应
  if (!parsed.ok) {
    res.status(502).json({ success: false, error: parsed.error });
    return;
  }

  // 判断响应是否成功
  if (fetched.response.status !== 201 && !fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      success: false,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
    });
    return;
  }

  const record = asRecord(parsed.body);// 解析响应体
  const conversationId = record && typeof record.id === "string" ? record.id : undefined;
  // 判断 conversationId 是否合法
  if (!isHarnessConversationId(conversationId)) {
    // 返回错误
    res.status(502).json({ success: false, error: "Harness 创建会话未返回合法 id" });
    return;
  }

  const upstreamAgentId = record && typeof record.agent_id === "string" ? record.agent_id : agentId;
  rememberConversationAgent(conversationId, upstreamAgentId, sessionKindResult.sessionKind);
  console.log(`[agent-proxy] create conversation=${conversationId} title=${title} sessionKind=${sessionKindResult.sessionKind}`);
  res.status(201).json({
    success: true,
    conversationId,
    title,
    agentId: upstreamAgentId,
    sessionKind: sessionKindResult.sessionKind,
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

  const conversations = Array.isArray(parsed.body) ? parsed.body.map(annotateConversationScope) : [];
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

  res.status(200).json({ success: true, conversation: annotateConversationScope(parsed.body) });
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
 * POST chat 代理：只向 Harness 发送 goal。
 */
async function handleAgentChat(req: Request, res: Response, cloudMapBusiness: boolean): Promise<void> {
  const baseUrl = resolveHarnessBaseUrl();// 解析 Harness 基址
  if (!baseUrl.ok) {
    res.status(503).json({ error: baseUrl.error, currentSchemaForwarded: false });
    return;
  }

  const body = (req.body ?? {}) as AgentChatBody;// 解析请求体
  const idCheck = requireConversationId(body.conversationId);// 验证 conversationId
  if (!idCheck.ok) {// 判断 conversationId 是否合法
    res.status(400).json({ error: idCheck.error, currentSchemaForwarded: false });
    return;
  }
  const conversationId = idCheck.id;// 获取 conversationId

  if (typeof body.message !== "string" || !body.message.trim()) {// 判断 message 是否合法
    res.status(400).json({ conversationId, error: "message 不能为空", currentSchemaForwarded: false });
    return;
  }

  const owned = await verifyConversationOwnership(baseUrl.base, conversationId);// 验证会话所有权
  if (!owned.ok) {
    res.status(owned.status).json({
      conversationId,
      error: owned.error,
      currentSchemaForwarded: false,
    });
    return;
  }

  const messageText = body.message.trim();
  if (cloudMapBusiness) {
    await handleCloudMapChat(res, baseUrl.base, conversationId, messageText, body as AgentChatBody & { selectedContext?: unknown }, false);
    return;
  }

  // 解析 UI 生成模式；cloudmap 仅为旧客户端兼容。
  const generationMode = parseGenerationMode(body.generationMode);// 解析生成模式
  if (
    body.generationMode !== undefined &&
    body.generationMode !== null &&
    String(body.generationMode).trim() !== "" &&
    !generationMode
  ) {
    res.status(400).json({
      conversationId,
      error:
        "generationMode 非法，允许：dashboard | static-html | report | assistant-chat | cloudmap（兼容旧大屏模式）",
      currentSchemaForwarded: false,
    });
    return;
  }

  if (generationMode === "cloudmap") {
    await handleCloudMapChat(res, baseUrl.base, conversationId, messageText, body as AgentChatBody & { selectedContext?: unknown }, true);
    return;
  }
  const inlineData = generationMode !== "assistant-chat" && wantsInlineSchemaData(messageText);

  const preferBusinessReport = resolvePreferBusinessReport({
    generationMode,
    message: messageText,
  });
  const goal = composeHarnessGoal(messageText, body.currentSchema, { generationMode });
  const schemaEmbedded = goal !== body.message.trim();
  const reportGoalHints = goal.includes("get_business_report_definition");

  const chatUrl = `${baseUrl.base}/api/conversations/${encodeURIComponent(conversationId)}/chat`;
  console.log(
    `[agent-proxy] chat conversation=${conversationId} generationMode=${generationMode ?? "-"} preferReport=${preferBusinessReport} reportGoalHints=${reportGoalHints} currentSchemaEmbeddedInGoal=${schemaEmbedded} goalLength=${goal.length}`,
  );


  // 发送聊天请求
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

  const parsed = await readUpstreamJson(fetched.response);// 解析响应
  if (!parsed.ok) {
    res.status(502).json({ conversationId, error: parsed.error, currentSchemaForwarded: false });
    return;
  }

  if (!fetched.response.ok) {// 判断响应是否成功
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      conversationId,
      status: readStatus(parsed.body),
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
      metadata: readHarnessDiagnostics(parsed.body),
      currentSchemaForwarded: false,
    });
    return;
  }

  const upstreamMeta = readHarnessDiagnostics(parsed.body);// 读取上游诊断
  const traceTools = readToolNamesFromHarnessTrace(upstreamMeta?.trace);// 读取工具名称
  const calledBusinessReportTool = traceTools.includes("get_business_report_definition");// 判断是否包含业务报告工具

  const baseRecord =
    parsed.body && typeof parsed.body === "object" && !Array.isArray(parsed.body)
      ? (parsed.body as Record<string, unknown>)
      : {};

  let enrichedBodyForExtract: Record<string, unknown> | undefined;
  if (preferBusinessReport) {
    const detail = await fetchConversationDetailRecord(baseUrl.base, conversationId);
    if (detail) {
      enrichedBodyForExtract = enrichHarnessBodyForArtifactExtract(baseRecord, detail);
    }
  }

  const resolved = resolveHarnessTurnArtifact(parsed.body, {
    generationMode,
    preferBusinessReport,
    enrichedBodyForExtract,
  });

  if (!resolved.ok) {
    console.log(
      `[agent-proxy] resolve-fail conversation=${conversationId} phase=${resolved.phase} preferReport=${preferBusinessReport} mode=${generationMode ?? "-"} triedFallback=${resolved.triedAssistantFallback} ${formatToolCallDiagnostic(upstreamMeta)} error=${resolved.error}`,
    );
    res.status(422).json({
      conversationId,
      status: "error",
      artifactStatus: "error",
      error: resolved.error,
      phase: resolved.phase,
      generationMode: resolved.generationMode,
      metadata: resolved.metadata,
      responseSummary: resolved.responseSummary,
      triedAssistantFallback: resolved.triedAssistantFallback,
      structuredErrors: resolved.structuredErrors,
      currentSchemaForwarded: schemaEmbedded,
      preferBusinessReport,
      reportGoalHints,
      businessReportToolInTrace: calledBusinessReportTool,
      traceTools,
      harnessToolCalls: traceTools,
    });
    return;
  }

  console.log(
    `[agent-proxy] resolved conversation=${conversationId} artifactType=${resolved.artifactType} artifactStatus=${resolved.status} generationSucceeded=${resolved.generationSucceeded} mode=${generationMode ?? "-"}`,
  );

  if (resolved.artifactType === "assistant-message" && resolved.assistantMessage) {
    res.status(200).json({
      conversationId,
      success: resolved.generationSucceeded,
      artifactType: "assistant-message",
      artifactStatus: resolved.status,
      generationSucceeded: resolved.generationSucceeded,
      generationMode: resolved.generationMode,
      assistantMessageArtifact: resolved.assistantMessage,
      assistantMessage: resolved.assistantMessage.content,
      fallback: resolved.fallback,
      message: resolved.fallback
        ? "未生成符合要求的结构化产物，以下为 Agent 原始回答"
        : "对话完成",
      status: "done",
      metadata: resolved.metadata,
      currentSchemaForwarded: schemaEmbedded,
      harnessToolCalls: traceTools,
    });
    return;
  }

  if (resolved.artifactType === "business-report" && resolved.reportDocument) {
    const components = resolved.reportDocument.sections.flatMap(section => section.blocks.flatMap(block =>
      block.type === "component" ? [block.component] : []));
    if (inlineData && hasRegistryBindings(components)) {
      res.status(422).json({ conversationId, error: "内嵌数据报告仍引用了外部数据源，请在 props 提供已有数据。" });
      return;
    }
    res.status(200).json({
      conversationId,
      success: true,
      artifactType: "business-report",
      artifactStatus: "done",
      generationSucceeded: true,
      message: "业务报告生成完成",
      report: resolved.reportDocument,
      reportDocumentText: resolved.reportDocumentText,
      status: "done",
      metadata: resolved.metadata,
      currentSchemaForwarded: schemaEmbedded,
      harnessToolCalls: traceTools,
    });
    return;
  }

  if (resolved.artifactType === "ui-schema" && resolved.uiSchemaText) {
    if (inlineData) {
      const parsedSchema = parseUiSchemaStructure(resolved.uiSchemaText);
      if (!parsedSchema.success || hasRegistryBindings(parsedSchema.data.components)) {
        const error = parsedSchema.success ? "内嵌数据页面仍引用了外部数据源，请在 props 提供已有数据。" : parsedSchema.errors.join("；");
        res.status(422).json({ conversationId, error });
        return;
      }
    }
    let uiSchema: Record<string, unknown>;
    try {
      uiSchema = JSON.parse(resolved.uiSchemaText) as Record<string, unknown>;
    } catch {
      res.status(422).json({
        conversationId,
        error: "UI Schema JSON 解析失败",
        currentSchemaForwarded: schemaEmbedded,
      });
      return;
    }
    const componentTypes = readComponentTypes(uiSchema);
    console.log(
      `[agent-proxy] done conversation=${conversationId} components=${componentTypes.join(",") || "-"}`,
    );
    res.status(200).json({
      conversationId,
      success: true,
      artifactType: "ui-schema",
      artifactStatus: "done",
      generationSucceeded: true,
      message: "页面生成完成",
      uiSchema,
      status: "done",
      metadata: resolved.metadata,
      currentSchemaForwarded: schemaEmbedded,
      harnessToolCalls: traceTools,
    });
    return;
  }

  res.status(422).json({
    conversationId,
    error: "产物解析成功但缺少可返回内容",
    currentSchemaForwarded: schemaEmbedded,
  });
}

/**
 * 从 Schema 对象中提取组件 type 列表（服务端日志用）。
 *
 * @param uiSchema - 解析后的 Schema
 * @returns type 列表
 */
/**
 * 云图聊天：校验会话 Agent 与引用后，只把问题和引用发给已绑定的会话。
 *
 * @param res - 响应
 * @param harnessBase - Harness 基址
 * @param conversationId - 会话
 * @param messageText - 用户问题
 * @param body - 原始请求体
 */
async function handleCloudMapChat(
  res: Response,
  harnessBase: string,
  conversationId: string,
  messageText: string,
  body: AgentChatBody & { selectedContext?: unknown },
  legacyWireMode: boolean,
): Promise<void> {
  const expectedAgentId = readCloudMapHarnessAgentId();
  if (!expectedAgentId) {
    res.status(503).json({ conversationId, error: "CLOUDMAP_HARNESS_AGENT_ID 未配置", currentSchemaForwarded: false });
    return;
  }
  const detail = await fetchConversationDetailRecord(harnessBase, conversationId);
  if (!detail) {
    res.status(502).json({ conversationId, error: "无法读取会话以校验云图 Agent", currentSchemaForwarded: false });
    return;
  }
  const remoteAgentId = typeof detail.agent_id === "string" ? detail.agent_id : undefined;
  const remembered = readRememberedConversationAgent(conversationId);
  const boundAgentId = remoteAgentId ?? remembered?.agentId;
  if (!boundAgentId) {
    res.status(409).json({
      conversationId,
      error: "会话没有可验证的 agent_id，不能当作云图会话使用",
      currentSchemaForwarded: false,
    });
    return;
  }
  if (boundAgentId !== expectedAgentId) {
    res.status(409).json({
      conversationId,
      error: "该会话绑定的 Agent 不是云图调度 Agent，不能改用当前模式发送",
      currentSchemaForwarded: false,
    });
    return;
  }
  const selected = readSelectedContext(body.selectedContext);
  if (!selected.ok) {
    res.status(400).json({ conversationId, error: selected.error, currentSchemaForwarded: false });
    return;
  }
  const messages = Array.isArray(detail.messages)
    ? detail.messages.filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item))
    : [];
  if (selected.value && !selectedContextBelongsToConversation(messages, selected.value)) {
    res.status(400).json({
      conversationId,
      error: "选中内容不属于当前会话的助手回答",
      currentSchemaForwarded: false,
    });
    return;
  }
  const goal = buildCloudMapGoal(messageText, selected.value);
  const chatUrl = `${harnessBase}/api/conversations/${encodeURIComponent(conversationId)}/chat`;
  console.log(`[agent-proxy] cloudmap chat conversation=${conversationId} goalLength=${goal.length} cited=${selected.value ? "yes" : "no"}`);
  const fetched = await fetchHarness(chatUrl, {
    method: "POST",
    body: JSON.stringify({ goal }),
    timeoutMs: chatTimeoutMs(),
  });
  if (!fetched.ok) {
    res.status(fetched.status).json({ conversationId, error: fetched.error, currentSchemaForwarded: false, artifactType: "cloudmap-turn" });
    return;
  }
  const parsed = await readUpstreamJson(fetched.response);
  if (!parsed.ok) {
    res.status(502).json({ conversationId, error: parsed.error, currentSchemaForwarded: false, artifactType: "cloudmap-turn" });
    return;
  }
  if (!fetched.response.ok) {
    res.status(normalizeUpstreamStatus(fetched.response.status)).json({
      conversationId,
      error: readUpstreamError(parsed.body) ?? `Harness HTTP ${fetched.response.status}`,
      rawResponse: parsed.body,
      currentSchemaForwarded: false,
      artifactType: "cloudmap-turn",
    });
    return;
  }
  const record = asRecord(parsed.body) ?? {};
  const detailAfter = await fetchConversationDetailRecord(harnessBase, conversationId);
  const messagesAfter = Array.isArray(detailAfter?.messages)
    ? (detailAfter.messages as import("../src/agent/tryExtractSchemaFromMessage.js").HarnessConversationMessage[])
    : undefined;
  const answer = resolveCloudMapHarnessTurnAnswer(record, messagesAfter, messageText);
  res.status(200).json({
    conversationId,
    success: answer.ok,
    artifactType: "cloudmap-turn",
    ...(legacyWireMode ? { generationMode: "cloudmap" } : {}),
    assistantMessage: answer.ok ? answer.content : "",
    rawResponse: parsed.body,
    selectedContext: selected.value,
    status: answer.ok ? "done" : "error",
    error: answer.ok ? undefined : answer.reason,
    currentSchemaForwarded: false,
  });
}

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
