/**
 * 把阶段产物读成候选卡片。
 * 只使用 payload 里已有的字段。推荐标记不代表用户已经选中。
 */
import type { CloudMapWorkflowArtifact } from "@/cloudmap/cloudMapWorkflowClient";

/**
 * 蓝方或红方方案生成前的参谋中间结果。
 * 它不是一张可以点选的候选。
 */
export interface CloudMapPriorStepView {
  /** 参谋名称。 */
  agent: string;
  /** 中间结果摘要。 */
  summary: string;
  /** 中间结果置信度。字段不是数字时为 null。 */
  confidence: number | null;
  /** 中间结果全文。 */
  details: string;
}

/**
 * 一张意图、蓝方或红方候选卡。
 * candidateId 用于回传选择，nodeId 只用于图谱。
 */
export interface CloudMapCandidateCard {
  /** 产物 ID。 */
  artifactId: string;
  /** 用户选择时回传的 ID。评估没有这个字段。 */
  candidateId: string | null;
  /** 图谱节点 ID。 */
  nodeId: string | null;
  /** 卡片摘要。 */
  summary: string;
  /** 0–100 置信度。不是数字时为 null。 */
  confidence: number | null;
  /** 候选全文。前端整段展示，不拆成新字段。 */
  details: string;
  /** 是否剪枝。true 时仍要展示。 */
  pruned: boolean;
  /** 剪枝原因。未剪枝或未提供时为 null。 */
  pruneReason: string | null;
  /** 装备是否不匹配。 */
  weaponMismatch: boolean;
  /** 装备不匹配的说明。 */
  weaponMismatchNotes: string[];
  /** 风险等级原文。 */
  riskLevel: string | null;
  /** 业务推荐。null 表示这一阶段没有该标记。true 不是用户已选。 */
  isRecommended: boolean | null;
  /** 参谋中间结果。意图阶段没有。 */
  priorStep: CloudMapPriorStepView | null;
  /** 工具是否声明为模拟数据。 */
  mock: boolean;
}

/**
 * @param artifact - Workflow 保存的阶段产物
 * @returns 供卡片渲染的字段
 */
export function readCloudMapCandidateCard(artifact: CloudMapWorkflowArtifact): CloudMapCandidateCard {
  const payload = artifact.payload;
  const flags = readRecord(payload.flags);
  return {
    artifactId: artifact.artifactId,
    candidateId: artifact.candidateId,
    nodeId: readString(payload.nodeId),
    summary: readString(payload.summary) ?? artifact.candidateId ?? artifact.artifactId,
    confidence: readNumber(payload.confidence),
    details: readString(payload.details) ?? "",
    pruned: flags?.pruned === true,
    pruneReason: flags ? readString(flags.pruneReason) : null,
    weaponMismatch: flags?.weaponMismatch === true,
    weaponMismatchNotes: readNotes(flags?.weaponMismatchNotes),
    riskLevel: flags ? readString(flags.riskLevel) : null,
    isRecommended: flags && typeof flags.isRecommended === "boolean" ? flags.isRecommended : null,
    priorStep: readPriorStep(payload.priorStep),
    mock: artifact.dataQuality.mock,
  };
}

/**
 * 按 candidateId 字典序排列。没有 candidateId 的评估放在后面，按 artifactId 排。
 *
 * @param cards - 当前阶段卡片
 * @returns 新数组，不修改入参
 */
export function sortCloudMapCandidateCards<T extends { candidateId: string | null; artifactId: string }>(cards: readonly T[]): T[] {
  return [...cards].sort((left, right) => {
    if (left.candidateId && right.candidateId) {
      return left.candidateId.localeCompare(right.candidateId);
    }
    if (left.candidateId) {
      return -1;
    }
    if (right.candidateId) {
      return 1;
    }
    return left.artifactId.localeCompare(right.artifactId);
  });
}

/**
 * @param value - priorStep
 */
function readPriorStep(value: unknown): CloudMapPriorStepView | null {
  const record = readRecord(value);
  const agent = record ? readString(record.agent) : null;
  if (!record || !agent) {
    return null;
  }
  return {
    agent,
    summary: readString(record.summary) ?? "",
    confidence: readNumber(record.confidence),
    details: readString(record.details) ?? "",
  };
}

/**
 * @param value - weaponMismatchNotes
 */
function readNotes(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

/**
 * @param value - 任意 JSON 值
 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * @param value - 任意 JSON 值
 */
function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/**
 * @param value - 任意 JSON 值
 */
function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}
