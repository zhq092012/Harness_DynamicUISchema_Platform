import type { GraphViewData } from "@/types/graphViewData";
import type { UISchema } from "@/schema/uiSchema";

/** 独立示例数据：层级关系、跨组链路与分组均可用于布局演示。 */
export const COMMUNICATION_GRAPH_DEMO: GraphViewData = {
  combos: [
    { id: "space", label: "空间段" },
    { id: "ground", label: "地面段" },
    { id: "operations", label: "业务中心" },
  ],
  nodes: [
    { id: "network", label: "卫星通信网络", type: "communication", data: { 状态: "运行中", 用途: "通信保障" } },
    { id: "constellation", label: "通信星座", type: "satellite", combo: "space", data: { 轨道: "低轨" } },
    { id: "relay", label: "中继卫星", type: "satellite", combo: "space", data: { 状态: "正常" } },
    { id: "sat-a", label: "曙光一号", type: "satellite", combo: "space", data: { 频段: "Ka" } },
    { id: "sat-b", label: "曙光二号", type: "satellite", combo: "space", data: { 频段: "Ka" } },
    { id: "sat-c", label: "天链一号", type: "satellite", combo: "space", data: { 频段: "S" } },
    { id: "ground-network", label: "地面站网络", type: "ground-station", combo: "ground" },
    { id: "beijing", label: "北京地面站", type: "ground-station", combo: "ground", data: { 状态: "在线" } },
    { id: "xian", label: "西安地面站", type: "ground-station", combo: "ground", data: { 状态: "在线" } },
    { id: "sanya", label: "三亚地面站", type: "ground-station", combo: "ground", data: { 状态: "在线" } },
    { id: "bj-antenna", label: "北京测控天线", type: "ground-station", combo: "ground" },
    { id: "xa-antenna", label: "西安接收天线", type: "ground-station", combo: "ground" },
    { id: "center", label: "任务运行中心", type: "data-center", combo: "operations" },
    { id: "control", label: "测控中心", type: "data-center", combo: "operations" },
    { id: "data", label: "数据处理中心", type: "data-center", combo: "operations" },
    { id: "monitor", label: "链路监控平台", type: "data-center", combo: "operations" },
    { id: "archive", label: "数据归档服务", type: "data-center", combo: "operations" },
    { id: "users", label: "业务用户", type: "communication", combo: "operations" },
  ],
  edges: [
    ...[
      ["network", "constellation"], ["network", "ground-network"], ["network", "center"],
      ["constellation", "relay"], ["constellation", "sat-a"], ["constellation", "sat-b"],
      ["relay", "sat-c"], ["ground-network", "beijing"], ["ground-network", "xian"],
      ["ground-network", "sanya"], ["beijing", "bj-antenna"], ["xian", "xa-antenna"],
      ["center", "control"], ["center", "data"], ["center", "monitor"], ["data", "archive"],
      ["data", "users"],
    ].map(([source, target], index) => ({ id: `tree-${index + 1}`, source, target, label: "管理", directed: true })),
    { id: "link-a", source: "sat-a", target: "beijing", label: "测控链路", directed: true },
    { id: "link-b", source: "sat-b", target: "xian", label: "数据下传", directed: true },
    { id: "link-c", source: "sat-c", target: "sanya", label: "中继通信", directed: true },
    { id: "link-d", source: "beijing", target: "control", label: "测控回传", directed: true },
    { id: "link-e", source: "xian", target: "data", label: "数据回传", directed: true },
    { id: "link-f", source: "sat-a", target: "sat-b", label: "星间链路", directed: false },
  ],
};

export const COMMUNICATION_GRAPH_DEMO_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星通信关系图谱示例",
  components: [{
    id: "communication-demo", type: "graph-view",
    props: { title: "卫星通信网络", height: 600, layout: "force", fitView: true, showNodeLabels: true, showEdgeLabels: true, showToolbar: true, showLegend: true, selectable: true, draggable: true, zoomable: true, data: COMMUNICATION_GRAPH_DEMO },
    events: { "node-click": { action: "selectGraphNode", args: { id: "$event.nodeId" } } },
  }],
};
