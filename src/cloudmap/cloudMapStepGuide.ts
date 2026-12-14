/**
 * 云图六步引导：说明每步做什么、默认问什么、是否必须先选引用。
 * 与主区「分析结果图」分离；引导条只负责步骤状态与带入左侧问题。
 */
import type { CloudMapAnalysisNodeKind } from "@/cloudmap/cloudMapAnalysisGraph";
import { buildCloudMapChatGraph, type CloudMapChatStageId, type CloudMapChatTurn } from "@/cloudmap/cloudMapChatGraph";

/** 单步引导配置。 */
export interface CloudMapStepGuideItem {
  /** 步骤 id，与问答图一致。 */
  id: CloudMapChatStageId;
  /** 短标签。 */
  label: string;
  /** 给用户看的说明。 */
  hint: string;
  /** 点选本步时写入左侧输入框的默认问法。 */
  question: string;
  /** 为 true 时发送前必须已选引用。 */
  requiresCitation: boolean;
}

/** 六步引导定义。 */
export const CLOUDMAP_STEP_GUIDE: readonly CloudMapStepGuideItem[] = [
  {
    id: "events",
    label: "事件",
    hint: "三种入口：事件清单、全部轨迹或基础设施。问出列表后在地图/结果图点选一条即完成本步。",
    question: "有哪些事件",
    requiresCitation: false,
  },
  {
    id: "anomaly",
    label: "异常分析",
    hint: "针对你选中的一条事件或轨迹，分析异常与威胁信号。",
    question: "分析当前事件有哪些异常？",
    requiresCitation: true,
  },
  {
    id: "intent",
    label: "意图",
    hint: "在异常分析结果中选一段，研判意图与候选对象。",
    question: "分析意图",
    requiresCitation: true,
  },
  {
    id: "blue",
    label: "蓝方方案",
    hint: "在意图候选中选一条，生成蓝方 COA。",
    question: "生成蓝方方案",
    requiresCitation: true,
  },
  {
    id: "red",
    label: "红方方案",
    hint: "在蓝方方案中选一条，生成红方 COA。",
    question: "生成红方方案",
    requiresCitation: true,
  },
  {
    id: "assessment",
    label: "评估",
    hint: "在红方方案中选一条，生成评估与风险结论。",
    question: "生成评估方案",
    requiresCitation: true,
  },
];

/**
 * 计算当前建议操作的步骤。
 * 返回第一个尚未成功的步骤；若全部成功则返回最后一步。
 *
 * @param turns - 已发生的轮次
 */
export function suggestActiveGuideStep(turns: readonly CloudMapChatTurn[]): CloudMapChatStageId {
  const graph = buildCloudMapChatGraph(turns);
  const running = graph.find((node) => node.status === "RUNNING");
  if (running) {
    return running.id;
  }
  const pending = graph.find((node) => node.status === "PENDING" || node.status === "FAILED");
  if (pending) {
    return pending.id;
  }
  return graph[graph.length - 1]?.id ?? "events";
}

/**
 * 结果图上点选一类节点后，应带入问答框的下一步。
 * 评估节点没有下一步，返回 null。
 *
 * @param kind - 结果图节点类型
 * @returns 下一步引导 id；没有下一步时为 null
 */
export function guideStepAfterAnalysisKind(kind: CloudMapAnalysisNodeKind): CloudMapChatStageId | null {
  switch (kind) {
    case "event":
    case "trajectory":
    case "infrastructure":
      return "anomaly";
    case "anomaly":
    case "threat":
      return "intent";
    case "intent":
      return "blue";
    case "blue":
      return "red";
    case "red":
      return "assessment";
    default:
      return null;
  }
}

/**
 * @param id - 步骤 id
 */
export function readStepGuideItem(id: CloudMapChatStageId): CloudMapStepGuideItem {
  const item = CLOUDMAP_STEP_GUIDE.find((step) => step.id === id);
  if (!item) {
    throw new Error(`未知云图引导步骤: ${id}`);
  }
  return item;
}