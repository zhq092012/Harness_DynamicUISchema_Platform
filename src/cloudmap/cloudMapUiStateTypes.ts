/**
 * 云图界面持久化字段（存于 ConversationLocalState.cloudMapUiState）。
 */
import type { CloudMapSelectedContext } from "@/agent/types";
import type { CloudMapChatStageId } from "@/cloudmap/cloudMapChatGraph";

/** 单会话云图 UI 快照。 */
export interface CloudMapConversationUiState {
  /** 下一轮引用。 */
  citation: CloudMapSelectedContext | null;
  /** 输入框草稿。 */
  draft: string;
  /** 当前查看的轮次 id。 */
  activeTurnId: string | null;
  /** 结果图选中节点 id。 */
  focusedResultNodeId: string | null;
  /** 右侧 Schema 版本 id。 */
  selectedSchemaVersionId: string | null;
  /** 引导条当前步骤。 */
  guideStepId: CloudMapChatStageId | null;
  /** true 时刷新优先用本地 schemaHistory。 */
  localTurnsAuthoritative: boolean;
  /** 快照时间 ISO。 */
  updatedAt: string;
}