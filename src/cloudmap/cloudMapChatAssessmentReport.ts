/**
 * 云图问答「评估」轮次 → 与工作流相同的 ReportDocument（复用 buildCloudMapAssessmentReport）。
 */
import { looksLikeReportDocumentRoot } from "@/agent/artifactNormalize";
import { parseReportDocument } from "@/schema/reportValidator";
import type { CloudMapAgentTurn } from "@/cloudmap/cloudMapAgentSession";
import {
  buildCloudMapAssessmentReport,
  type CloudMapAssessmentReportResult,
} from "@/cloudmap/cloudMapAssessmentReport";
import { inferCloudMapChatStageId } from "@/cloudmap/cloudMapChatGraph";
import { parseChatAssessmentDetailsToPayloadAssessment } from "@/cloudmap/cloudMapChatAssessmentDetailsParse";
import {
  adaptCloudMapAnswer,
  readCloudMapItemDetailsBody,
  type CloudMapCandidateItem,
} from "@/cloudmap/cloudMapTurnAdapter";
import type { CloudMapWorkflowArtifact } from "@/cloudmap/cloudMapWorkflowClient";

/**
 * @param raw - item 原文
 * @param name - 字段名
 */
function fieldFromRaw(raw: string, name: string): string | null {
  const match = raw.match(new RegExp(`^${name}:\\s*(.+)$`, "m"));
  return match?.[1]?.trim() ?? null;
}

/**
 * @param text - details 或其它段落
 */
function tryParseEmbeddedAssessmentObject(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

/**
 * @param item - 完整 item 块
 */
function itemToArtifactPayload(item: CloudMapCandidateItem): Record<string, unknown> {
  const riskLevel = fieldFromRaw(item.raw, "riskLevel");
  const details = item.details.trim() || readCloudMapItemDetailsBody(item.raw);
  const payload: Record<string, unknown> = {
    summary: item.summary,
    confidence: item.confidence,
    details,
  };
  if (riskLevel || /^isRecommended:\s*true/m.test(item.raw)) {
    payload.flags = {
      ...(riskLevel ? { riskLevel } : {}),
      ...( /^isRecommended:\s*true/m.test(item.raw) ? { isRecommended: true } : {}),
    };
  }
  const embedded = tryParseEmbeddedAssessmentObject(details);
  if (embedded && typeof embedded === "object") {
    payload.assessment = embedded;
  } else {
    const parsed = parseChatAssessmentDetailsToPayloadAssessment(details);
    if (parsed) {
      payload.assessment = parsed;
    }
  }
  return payload;
}

/**
 * @param artifactId - 报告 id
 * @param payload - MCP 形字段
 */
function makeWorkflowArtifact(artifactId: string, payload: Record<string, unknown>): CloudMapWorkflowArtifact {
  return {
    artifactId,
    artifactType: "RISK_ASSESSMENT",
    stage: "RISK_ASSESSMENT",
    candidateId: null,
    recordStatus: "ACTIVE",
    payload,
    dataQuality: { mock: false, source: "cloudmap-agent-chat" },
  };
}

/**
 * 助手正文若已是 ReportDocument JSON，直接校验后用于 ReportRenderer。
 *
 * @param text - 助手正文
 */
function tryParseReportDocumentText(text: string): CloudMapAssessmentReportResult | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) {
    return null;
  }
  let record: Record<string, unknown>;
  try {
    record = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (record.type !== "business-report" && !looksLikeReportDocumentRoot(record)) {
    return null;
  }
  const parsed = parseReportDocument(trimmed);
  if (!parsed.success) {
    return { ok: false, message: parsed.errors.join("；") };
  }
  return { ok: true, document: parsed.data };
}

/**
 * @param raw - POST /chat rawResponse
 */
function extractRiskArtifactFromRawResponse(raw: unknown): CloudMapWorkflowArtifact | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const traces: unknown[] = [];
  const root = raw as Record<string, unknown>;
  if (Array.isArray(root.trace)) {
    traces.push(...root.trace);
  }
  const meta = root.meta;
  if (meta && typeof meta === "object" && !Array.isArray(meta) && Array.isArray((meta as { trace?: unknown }).trace)) {
    traces.push(...(meta as { trace: unknown[] }).trace);
  }
  for (let index = traces.length - 1; index >= 0; index -= 1) {
    const step = traces[index];
    if (!step || typeof step !== "object" || Array.isArray(step)) {
      continue;
    }
    const contractJson = (step as { contract_json?: string }).contract_json;
    if (typeof contractJson !== "string") {
      continue;
    }
    let contract: unknown;
    try {
      contract = JSON.parse(contractJson);
    } catch {
      continue;
    }
    const artifacts = (contract as { data?: { artifacts?: unknown } })?.data?.artifacts;
    if (!Array.isArray(artifacts)) {
      continue;
    }
    for (const artifact of artifacts) {
      if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
        continue;
      }
      const row = artifact as Record<string, unknown>;
      const type = typeof row.artifactType === "string" ? row.artifactType : "";
      if (type !== "RISK_ASSESSMENT" && type !== "risk_assessment") {
        continue;
      }
      return makeWorkflowArtifact(`harness_contract_${index}`, {
        summary: row.summary,
        confidence: row.confidence,
        details: row.details,
        flags: row.flags,
        assessment: row.assessment ?? (row as { entity?: unknown }).entity,
        createdAt: row.createdAt,
      });
    }
  }
  return null;
}

/**
 * 为评估轮次的某个 item 节点生成报告。
 *
 * @param turn - 评估轮次
 * @param itemLocalId - 图上 blockId（item localId）
 */
export function buildCloudMapChatAssessmentReportForItem(
  turn: CloudMapAgentTurn,
  itemLocalId: string,
): CloudMapAssessmentReportResult | null {
  if (turn.status !== "success") {
    return null;
  }
  if (inferCloudMapChatStageId(turn.userMessage) !== "assessment") {
    return null;
  }
  const direct = tryParseReportDocumentText(turn.assistantMessage);
  if (direct) {
    return direct;
  }
  const adapted = adaptCloudMapAnswer(turn.assistantMessage);
  if (itemLocalId !== "markdown") {
    for (const block of adapted.blocks) {
      if (block.type !== "candidate-list") {
        continue;
      }
      const item = block.items.find((row) => row.localId === itemLocalId);
      if (item) {
        return buildCloudMapAssessmentReport(
          makeWorkflowArtifact(`chat_${turn.turnId}_${item.localId}`, itemToArtifactPayload(item)),
        );
      }
    }
  }
  const markdown = adapted.blocks.find((row) => row.type === "markdown");
  if (markdown?.type === "markdown" && markdown.content.trim()) {
    return buildCloudMapAssessmentReport(
      makeWorkflowArtifact(`chat_${turn.turnId}`, { summary: "风险评估", details: markdown.content }),
    );
  }
  const fromRaw = extractRiskArtifactFromRawResponse(turn.rawResponse);
  if (fromRaw) {
    return buildCloudMapAssessmentReport(fromRaw);
  }
  return null;
}

/**
 * 评估轮次的主报告（第一个完整 item）。
 *
 * @param turn - 评估问答轮次
 */
export function buildCloudMapChatAssessmentReportForTurn(
  turn: CloudMapAgentTurn,
): CloudMapAssessmentReportResult | null {
  if (turn.status !== "success" || inferCloudMapChatStageId(turn.userMessage) !== "assessment") {
    return null;
  }
  const adapted = adaptCloudMapAnswer(turn.assistantMessage);
  const firstItem = adapted.blocks.find((block) => block.type === "candidate-list")?.items[0];
  if (firstItem) {
    return buildCloudMapChatAssessmentReportForItem(turn, firstItem.localId);
  }
  return buildCloudMapChatAssessmentReportForItem(turn, "markdown");
}