/**
 * 从 Harness assistant 消息或 meta.trace 提取云图可展示的助手正文。
 * 上游有时只在 trace.contract_json 里落契约，message.content 为空。
 */
import type { HarnessConversationMessage } from "@/agent/tryExtractSchemaFromMessage";
import { readHarnessAssistantAnswer } from "@/cloudmap/cloudMapHarnessMessages";
import { adaptCloudMapAnswer, sanitizeTruncatedCloudMapItemAnswer } from "@/cloudmap/cloudMapTurnAdapter";

/** trace 中单步结构（仅读取已知字段）。 */
interface HarnessTraceStepRecord {
  /** 步骤类型 */
  type?: string;
  /** 明文回答 */
  answer?: string;
  /** 契约 JSON 字符串 */
  contract_json?: string;
  /** UI 步骤里的契约 */
  ui_schema?: string;
}

/**
 * 把契约 artifacts 格式化成与 Agent item 块相近的文本，供云图适配器解析。
 *
 * @param contractJson - trace 中的 contract_json 字符串
 */
export function formatCloudMapTextFromContractJson(contractJson: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contractJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const data = (parsed as { data?: { artifacts?: unknown } }).data;
  const artifacts = data?.artifacts;
  if (!Array.isArray(artifacts) || artifacts.length === 0) {
    return null;
  }
  const blocks: string[] = [];
  for (let index = 0; index < artifacts.length; index += 1) {
    const artifact = artifacts[index];
    if (!artifact || typeof artifact !== "object" || Array.isArray(artifact)) {
      continue;
    }
    const record = artifact as Record<string, unknown>;
    const lines: string[] = [`--- item ${index + 1} ---`];
    if (typeof record.sourceNodeIds === "object" && Array.isArray(record.sourceNodeIds) && record.sourceNodeIds[0]) {
      lines.push(`sourceNodeId: ${String(record.sourceNodeIds[0])}`);
    } else if (typeof record.sourceNodeId === "string") {
      lines.push(`sourceNodeId: ${record.sourceNodeId}`);
    }
    if (typeof record.summary === "string") {
      lines.push(`summary: ${record.summary}`);
    }
    if (typeof record.confidence === "number") {
      lines.push(`confidence: ${record.confidence.toFixed(1)}`);
    }
    if (typeof record.details === "string" && record.details.trim()) {
      lines.push("details:");
      lines.push(record.details.trim());
    }
    const flags = record.flags as Record<string, unknown> | undefined;
    lines.push(`pruned: ${flags?.pruned === true ? "true" : "false"}`);
    lines.push("pruneReason:");
    lines.push(`weaponMismatch: ${flags?.weaponMismatch === true ? "true" : "false"}`);
    if (typeof flags?.riskLevel === "string" && flags.riskLevel.trim()) {
      lines.push(`riskLevel: ${flags.riskLevel}`);
    } else if (typeof record.riskLevelRaw === "string" && record.riskLevelRaw.trim()) {
      lines.push(`riskLevel: ${record.riskLevelRaw}`);
    }
    if (flags?.isRecommended === true) {
      lines.push("isRecommended: true");
    }
    blocks.push(lines.join("\n"));
  }
  const text = blocks.join("\n\n").trim();
  return text || null;
}

/**
 * 从 assistant meta.trace 拼装正文：dispatch answer、contract_json 等。
 *
 * @param meta - message.meta
 */
export function readHarnessAssistantAnswerFromTrace(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return null;
  }
  const trace = (meta as { trace?: unknown }).trace;
  if (!Array.isArray(trace) || trace.length === 0) {
    return null;
  }
  const textParts: string[] = [];
  for (const step of trace as HarnessTraceStepRecord[]) {
    if (!step || typeof step !== "object") {
      continue;
    }
    const stepRecord = step as Record<string, unknown>;
    for (const key of ["answer", "final", "final_answer", "content", "output", "text"] as const) {
      const value = stepRecord[key];
      if (typeof value === "string" && value.trim()) {
        textParts.push(value.trim());
        break;
      }
    }
    if (typeof step.contract_json === "string") {
      const fromContract = formatCloudMapTextFromContractJson(step.contract_json);
      if (fromContract) {
        textParts.push(fromContract);
      }
    }
  }
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const step = trace[index] as HarnessTraceStepRecord;
    if (step?.type === "ui_step" && typeof step.contract_json === "string") {
      const fromContract = formatCloudMapTextFromContractJson(step.contract_json);
      if (fromContract) {
        return textParts.length > 0 ? `${textParts.join("\n\n")}\n\n${fromContract}` : fromContract;
      }
    }
  }
  const joined = textParts.join("\n\n").trim();
  return joined || null;
}

/**
 * 从 meta.trace 读取 ui/contract 步的契约 item 正文。
 *
 * @param meta - message.meta
 */
function readContractItemTextFromMeta(meta: unknown): string | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    return null;
  }
  const trace = (meta as { trace?: unknown }).trace;
  if (!Array.isArray(trace)) {
    return null;
  }
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const step = trace[index] as HarnessTraceStepRecord;
    if (typeof step?.contract_json === "string") {
      const fromContract = formatCloudMapTextFromContractJson(step.contract_json);
      if (fromContract) {
        return fromContract;
      }
    }
  }
  return null;
}

/**
 * 多步 COA 回答若正文缺末步完整 item，用 trace 契约块补上（避免历史 sanitize 已裁掉第二步）。
 *
 * @param sanitizedDirect - 已逐条 sanitize 的正文
 * @param meta - message.meta
 */
function mergeContractCoaWhenFinalStageMissing(sanitizedDirect: string, meta: unknown): string {
  if (!sanitizedDirect.includes("--- item ") && !/【第\s*\d+\/\d+\s*步/.test(sanitizedDirect)) {
    return sanitizedDirect;
  }
  const adapted = adaptCloudMapAnswer(sanitizedDirect);
  const lists = adapted.blocks.filter(
    (block): block is Extract<typeof block, { type: "candidate-list" }> => block.type === "candidate-list",
  );
  const finalItems = lists.length > 0 ? lists[lists.length - 1]?.items.length ?? 0 : 0;
  if (finalItems > 0) {
    return sanitizedDirect;
  }
  const fromContract = readContractItemTextFromMeta(meta);
  if (!fromContract) {
    return sanitizedDirect;
  }
  const stageSuffix = sanitizedDirect.includes("【第")
    ? "\n\n【第 2/2 步 · 云图数据契约】\n"
    : "\n\n";
  const merged = `${sanitizedDirect.trimEnd()}${stageSuffix}${fromContract}`;
  return sanitizeTruncatedCloudMapItemAnswer(merged).text;
}

/**
 * 读取助手正文：content / fullContent，再回退 meta.trace。
 *
 * @param message - Harness assistant 消息
 */
export function readCloudMapHarnessAssistantAnswer(message: HarnessConversationMessage | undefined): string | null {
  if (!message || message.role !== "assistant") {
    return null;
  }
  const direct = readHarnessAssistantAnswer(message);
  if (direct) {
    const sanitized = sanitizeTruncatedCloudMapItemAnswer(direct).text;
    return mergeContractCoaWhenFinalStageMissing(sanitized, message.meta);
  }
  const fromTrace = readHarnessAssistantAnswerFromTrace(message.meta);
  if (fromTrace) {
    return sanitizeTruncatedCloudMapItemAnswer(fromTrace).text;
  }
  return null;
}