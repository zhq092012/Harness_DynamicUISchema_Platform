/**
 * 集中式 Harness 单轮产物解析：结合 generationMode、结构化提取与普通正文回退。
 */
import type { GenerationMode } from "@/agent/generationMode";
import {
  classifyAssistantMessageFormat,
  extractHarnessAssistantFinalText,
  readHarnessUpstreamError,
} from "@/agent/extractAssistantMessage";
import { resolveHarnessFinalAnswer } from "@/agent/resolveHarnessFinalAnswer";
import {
  extractAgentArtifact,
  type ExtractAgentArtifactResult,
} from "@/agent/extractAgentArtifact";
import { resolveHarnessChatStatus } from "@/agent/harnessChatEnvelope";
import { isHarnessChatTurnComplete } from "@/agent/resolveHarnessArtifactText";
import type {
  ArtifactFallbackInfo,
  AssistantMessageArtifact,
  HarnessArtifactType,
} from "@/agent/artifacts";
import type { AgentTurnMetadata } from "@/agent/extractUiSchemaText";
import type { ReportDocument } from "@/schema/reportSchema";
import { commitAgentReportDocument } from "@/schema/reportDocumentCommit";
import { parseUiSchemaStructure } from "@/schema/uiSchema";
import { extractStaticHtml } from "@/agent/staticHtml";

/** 解析阶段 */
export type ArtifactResolvePhase =
  | "upstream-error"
  | "structured-extract"
  | "structured-validate"
  | "assistant-text"
  | "final-failure";

/** 产物解析结果状态 */
export type ArtifactResolveStatus = "done" | "fallback" | "error";

/**
 * 成功解析到某一种产物。
 */
export interface ResolveHarnessTurnArtifactSuccess {
  ok: true;
  artifactType: HarnessArtifactType;
  status: ArtifactResolveStatus;
  generationSucceeded: boolean;
  generationMode?: GenerationMode;
  metadata?: AgentTurnMetadata;
  uiSchemaText?: string;
  reportDocumentText?: string;
  reportDocument?: ReportDocument;
  assistantMessage?: AssistantMessageArtifact;
  fallback?: ArtifactFallbackInfo;
  structuredExtract?: ExtractAgentArtifactSuccess;
  assistantTextSource?: "final" | "final_answer" | "turn_assistant";
  /** final 与 final_answer 不一致时采用 final */
  textConflict?: "final-preferred";
}

type ExtractAgentArtifactSuccess = ExtractAgentArtifactResult & { ok: true };

/**
 * 解析失败。
 */
export interface ResolveHarnessTurnArtifactFailure {
  ok: false;
  status: "error";
  error: string;
  phase: ArtifactResolvePhase;
  generationMode?: GenerationMode;
  metadata?: AgentTurnMetadata;
  triedAssistantFallback: boolean;
  structuredErrors?: string[];
  responseSummary?: string;
}

export type ResolveHarnessTurnArtifactResult =
  | ResolveHarnessTurnArtifactSuccess
  | ResolveHarnessTurnArtifactFailure;

/** {@link resolveHarnessTurnArtifact} 入参 */
export interface ResolveHarnessTurnArtifactOptions {
  /** 当前业务模式 */
  generationMode?: GenerationMode;
  /** 报告模式优先 ReportDocument */
  preferBusinessReport?: boolean;
  /** 合并会话详情后的响应体：报告模式 structured 重试与正文 fallback 共用 */
  enrichedBodyForExtract?: Record<string, unknown>;
}

/**
 * 选取用于读取 assistant 正文的 Harness 响应体（优先合并后的详情）。
 *
 * @param chatBody - POST /chat 原始体
 * @param enriched - 可选的会话详情合并体
 */
function pickBodyForAssistantText(
  chatBody: Record<string, unknown>,
  enriched?: Record<string, unknown>,
): Record<string, unknown> {
  return enriched ?? chatBody;
}

function buildAssistantSuccess(options: {
  content: string;
  source: "final" | "final_answer" | "turn_assistant";
  generationMode?: GenerationMode;
  generationSucceeded: boolean;
  status: "done" | "fallback";
  fallback?: ArtifactFallbackInfo;
  metadata?: AgentTurnMetadata;
  textConflict?: "final-preferred";
}): ResolveHarnessTurnArtifactSuccess {
  return {
    ok: true,
    artifactType: "assistant-message",
    status: options.status,
    generationSucceeded: options.generationSucceeded,
    generationMode: options.generationMode,
    metadata: options.metadata,
    assistantMessage: {
      format: classifyAssistantMessageFormat(options.content),
      content: options.content,
    },
    fallback: options.fallback,
    assistantTextSource: options.source,
    textConflict: options.textConflict,
  };
}

function tryStructured(
  body: unknown,
  preferBusinessReport: boolean,
): ExtractAgentArtifactResult {
  return extractAgentArtifact(body, { preferBusinessReport });
}

/**
 * 解析单轮 Harness chat 响应产物。
 *
 * @param chatBody - 当前 chat 响应 JSON（不用历史回合冒充本轮结构化产物）
 * @param options - 模式与报告重试体
 */
export function resolveHarnessTurnArtifact(
  chatBody: unknown,
  options?: ResolveHarnessTurnArtifactOptions,
): ResolveHarnessTurnArtifactResult {
  const generationMode = options?.generationMode;
  const preferBusinessReport = options?.preferBusinessReport ?? false;

  if (chatBody === null || typeof chatBody !== "object" || Array.isArray(chatBody)) {
    return {
      ok: false,
      status: "error",
      error: "Harness 响应不是 JSON 对象",
      phase: "final-failure",
      generationMode,
      triedAssistantFallback: false,
    };
  }

  const record = chatBody as Record<string, unknown>;
  const upstreamError = readHarnessUpstreamError(record.error);
  const harnessStatus = resolveHarnessChatStatus(record);
  const finalAnswer = resolveHarnessFinalAnswer(record);

  if (harnessStatus === "error" || upstreamError) {
    return {
      ok: false,
      status: "error",
      error: upstreamError
        ? `Harness error: ${upstreamError}`
        : "Harness status 为 error",
      phase: "upstream-error",
      generationMode,
      metadata: undefined,
      triedAssistantFallback: false,
    };
  }

  if (!finalAnswer.ok && !isHarnessChatTurnComplete(harnessStatus)) {
    return {
      ok: false,
      status: "error",
      error: harnessStatus
        ? `Harness status 为 ${harnessStatus}；当前仅支持 status=done`
        : finalAnswer.reason,
      phase: "upstream-error",
      generationMode,
      triedAssistantFallback: false,
    };
  }

  if (generationMode === "static-html") {
    const text = finalAnswer.ok ? finalAnswer.content : "";
    const html = extractStaticHtml(text);
    if (!html) return { ok: false, status: "error", error: "静态 HTML 生成失败：Agent 未返回完整的 HTML 文档", phase: "structured-validate", generationMode, triedAssistantFallback: false };
    return buildAssistantSuccess({ content: html, source: finalAnswer.ok ? finalAnswer.source : "final", generationMode, generationSucceeded: true, status: "done" });
  }

  if (generationMode === "assistant-chat") {
    const text = finalAnswer.ok
      ? { ok: true as const, content: finalAnswer.content, source: finalAnswer.source }
      : extractHarnessAssistantFinalText(record);
    if (!text.ok) {
      return {
        ok: false,
        status: "error",
        error: "普通对话模式下未找到非空的 final / final_answer / 本轮 assistant 正文",
        phase: "assistant-text",
        generationMode,
        triedAssistantFallback: false,
      };
    }
    return buildAssistantSuccess({
      content: text.content,
      source: text.source,
      generationMode,
      generationSucceeded: true,
      status: "done",
    });
  }

  const enrichedBody = options?.enrichedBodyForExtract;
  const finalIsAuthoritative = finalAnswer.ok && finalAnswer.source === "final";
  const assistantTextBody = finalIsAuthoritative
    ? record
    : pickBodyForAssistantText(record, enrichedBody);
  /**
   * final 是本轮完成字段。结构化提取只用这段正文，
   * 避免 final_answer 截断片段或历史 messages 里的旧报告覆盖它。
   */
  const structuredRecord =
    finalAnswer.ok && finalAnswer.source === "final"
      ? { ...record, status: "done", final_answer: finalAnswer.content, messages: [], turns: [] }
      : record;

  let structured = tryStructured(structuredRecord, preferBusinessReport);
  if (
    !structured.ok &&
    preferBusinessReport &&
    enrichedBody &&
    !finalIsAuthoritative
  ) {
    structured = tryStructured(enrichedBody, true);
  }

  if (structured.ok) {
    if (structured.artifactType === "business-report") {
      const committed = commitAgentReportDocument(structured.artifactText);
      if (committed.ok && committed.data) {
        return {
          ok: true,
          artifactType: "business-report",
          status: "done",
          generationSucceeded: true,
          generationMode,
          metadata: structured.metadata,
          reportDocumentText: committed.reportText,
          reportDocument: committed.data,
          structuredExtract: structured,
        };
      }
      const structuredErrors = committed.errors;
      const text = extractHarnessAssistantFinalText(assistantTextBody);
      if (text.ok) {
        return buildAssistantSuccess({
          content: text.content,
          source: text.source,
          generationMode,
          generationSucceeded: false,
          status: "fallback",
          fallback: {
            from: "business-report",
            reason: "report-artifact-invalid",
          },
          metadata: structured.metadata,
        });
      }
      return {
        ok: false,
        status: "error",
        error: `ReportDocument 校验未通过：${structuredErrors.join("；")}`,
        phase: "structured-validate",
        generationMode,
        metadata: structured.metadata,
        triedAssistantFallback: true,
        structuredErrors,
      };
    }

    if (structured.artifactType === "ui-schema") {
      if (preferBusinessReport) {
        const text = extractHarnessAssistantFinalText(assistantTextBody);
        if (text.ok) {
          return buildAssistantSuccess({
            content: text.content,
            source: text.source,
            generationMode,
            generationSucceeded: false,
            status: "fallback",
            fallback: {
              from: "business-report",
              reason: "report-expected-but-got-ui-schema",
            },
            metadata: structured.metadata,
          });
        }
        return {
          ok: false,
          status: "error",
          error:
            "报告任务收到 UI Schema 页面（components[]），且无可用 assistant 正文回退",
          phase: "structured-validate",
          generationMode,
          metadata: structured.metadata,
          triedAssistantFallback: true,
        };
      }

      const parsed = parseUiSchemaStructure(structured.artifactText);
      if (parsed.success) {
        return {
          ok: true,
          artifactType: "ui-schema",
          status: "done",
          generationSucceeded: true,
          generationMode,
          metadata: structured.metadata,
          uiSchemaText: structured.artifactText,
          structuredExtract: structured,
        };
      }

      const text = extractHarnessAssistantFinalText(assistantTextBody);
      if (text.ok) {
        return buildAssistantSuccess({
          content: text.content,
          source: text.source,
          generationMode,
          generationSucceeded: false,
          status: "fallback",
          fallback: {
            from: "ui-schema",
            reason: "ui-schema-invalid",
          },
          metadata: structured.metadata,
        });
      }

      return {
        ok: false,
        status: "error",
        error: `UI Schema 结构校验未通过：${parsed.errors.join("；")}`,
        phase: "structured-validate",
        generationMode,
        metadata: structured.metadata,
        triedAssistantFallback: true,
        structuredErrors: parsed.errors,
      };
    }
  }

  const text = extractHarnessAssistantFinalText(assistantTextBody);
  if (text.ok) {
    const from: ArtifactFallbackInfo["from"] = preferBusinessReport
      ? "business-report"
      : "ui-schema";
    return buildAssistantSuccess({
      content: text.content,
      source: text.source,
      generationMode,
      generationSucceeded: false,
      status: "fallback",
      fallback: {
        from,
        reason: preferBusinessReport ? "report-artifact-missing" : "ui-schema-invalid",
      },
      metadata: structured.ok ? undefined : structured.metadata,
      textConflict: finalAnswer.ok ? finalAnswer.conflict : undefined,
    });
  }

  const extractError = structured.ok ? "未知结构化错误" : structured.error;
  return {
    ok: false,
    status: "error",
    error: extractError,
    phase: structured.ok ? "final-failure" : "structured-extract",
    generationMode,
    metadata: structured.ok ? undefined : structured.metadata,
    triedAssistantFallback: true,
    responseSummary: structured.ok ? undefined : structured.responseSummary,
  };
}
