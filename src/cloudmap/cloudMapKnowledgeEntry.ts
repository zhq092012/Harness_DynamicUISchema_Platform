/**
 * 云图业务三种知识库入口问法（事件清单 / 轨迹 / 基础设施）与「事件」步完成判定。
 */
import type { CloudMapSelectedContext } from "@/agent/types";

/** 六步图计算时可附带的界面状态。 */
export interface CloudMapStepUiContext {
  /**
   * 用户已在地图或结果图上选中入口条目并生成引用。
   * 为 true 时，知识库入口轮次视为完成「事件」步。
   */
  entrySelectionActive: boolean;
}

/**
 * 是否为三种知识库入口问法（不含经典「有哪些事件」清单）。
 *
 * @param message - 用户问题
 */
export function isCloudMapKnowledgeEntryQuestion(message: string): boolean {
  const text = message.trim();
  if (/有哪些事件/.test(text)) {
    return false;
  }
  return /^有哪些(全部|所有)/.test(text);
}

/**
 * 事件检索类首步问法（具体事件名/主题），非「有哪些事件」清单、非轨迹/基础设施入口。
 *
 * @param message - 用户问题
 */
export function isCloudMapEventDiscoveryQuestion(message: string): boolean {
  const text = message.trim();
  if (!text || isCloudMapKnowledgeEntryQuestion(text) || /有哪些事件/.test(text)) {
    return false;
  }
  if (/分析|生成|意图|异常|方案|COA/i.test(text)) {
    return false;
  }
  return /事件/.test(text);
}

/**
 * 判定「事件」步是否因选点/选节点而完成（知识库入口轮次 + 有效引用）。
 *
 * @param citation - 当前引用
 * @param turns - 云图轮次
 */
export function isCloudMapEntrySelectionActive(
  citation: CloudMapSelectedContext | null,
  turns: readonly { turnId: string; userMessage: string; status: string }[],
): boolean {
  if (!citation?.sourceTurnId.trim()) {
    return false;
  }
  const turn = turns.find((item) => item.turnId === citation.sourceTurnId);
  if (!turn || turn.status !== "success") {
    return false;
  }
  if (isCloudMapKnowledgeEntryQuestion(turn.userMessage)) {
    return true;
  }
  if (/有哪些事件/.test(turn.userMessage.trim())) {
    return Boolean(citation.sourceBlockId?.trim() || citation.content.trim());
  }
  return false;
}