import type { AuthorizedOperationPlan, SchemaOperation } from "@/schema/schemaOperation";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/**
 * 用户是否在描述关系图 / 知识图谱 / graph-view。
 *
 * @param message - 用户自然语言
 */
export function isGraphViewRequest(message: string): boolean {
  return /关系图|知识图谱|拓扑图|通信关系|通信链路|节点.*边|graph-view|图谱/.test(
    message,
  );
}

/**
 * 构建默认 graph-view 组件（卫星通信拓扑）。
 *
 * @param id - 组件实例 id
 */
export function buildDefaultGraphViewComponent(id = "satellite-topology"): UISchemaComponent {
  return {
    id,
    type: "graph-view",
    props: {
      title: "卫星与地面站通信关系",
      height: 520,
      layout: "force",
      fitView: true,
      showNodeLabels: true,
      showEdgeLabels: true,
      showToolbar: true,
      showLegend: true,
      selectable: true,
      draggable: true,
      zoomable: true,
    },
    bindings: {
      data: { source: "satelliteTopologyGraph", path: "graph" },
      selectedNodeId: { source: "uiState", path: "selectedGraphNodeId" },
    },
    events: {
      "node-click": {
        action: "selectGraphNode",
        args: { id: "$event.nodeId" },
      },
    },
  };
}

/**
 * 为已有 graph-view 补齐推荐 bindings/events。
 *
 * @param baseline - 当前页
 */
export function planGraphViewUpdate(baseline: UISchema): AuthorizedOperationPlan {
  const graphs = baseline.components.filter((component) => component.type === "graph-view");
  if (graphs.length > 1) {
    return {
      intent: "graph-view",
      operations: [],
      errors: ["页面存在多个 graph-view，无法自动确定目标"],
    };
  }

  if (graphs.length === 1) {
    const target = graphs[0]!;
    const operation: SchemaOperation = {
      type: "UPDATE",
      targetId: target.id,
      changes: {
        props: {
          showNodeLabels: true,
          showEdgeLabels: true,
          showToolbar: true,
          showLegend: true,
          selectable: true,
          fitView: true,
          layout: "force",
        },
        bindings: {
          ...(target.props.data === undefined ? { data: { source: "satelliteTopologyGraph", path: "graph" } } : {}),
          selectedNodeId: { source: "uiState", path: "selectedGraphNodeId" },
        },
        events: {
          "node-click": {
            action: "selectGraphNode",
            args: { id: "$event.nodeId" },
          },
        },
      },
    };
    return { intent: "graph-view", operations: [operation] };
  }

  const operation: SchemaOperation = {
    type: "ADD",
    component: buildDefaultGraphViewComponent(),
  };
  return { intent: "graph-view", operations: [operation] };
}

/**
 * 无基准页时生成单 graph-view 整页 Schema。
 */
export function buildGraphViewOnlyPageSchema(): UISchema {
  return {
    version: "1.0",
    title: "卫星通信关系图",
    components: [buildDefaultGraphViewComponent()],
  };
}

/**
 * 是否优先图谱意图（与柱状图/区域等互斥）。
 *
 * @param message - 用户原文
 */
export function shouldPreferGraphViewIntent(message: string): boolean {
  if (!isGraphViewRequest(message)) return false;
  if (/柱状图|柱图/.test(message) && /横向|竖向|纵向/.test(message)) {
    return false;
  }
  if (/监视区域|地图|map-2d|二维地图/.test(message) && !/关系图|图谱|知识图谱/.test(message)) {
    return false;
  }
  return true;
}
