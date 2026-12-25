import { localAnomalies } from "../../scripts/cloudmapLocalDemoData";

export interface LogisticsTask {
  id: string;
  name: string;
  stage: number;
  depends: string[];
  group?: string;
  parameter: string;
  options: string[];
  approval?: boolean;
  outputs: string[];
}

export const logisticsStages = ["异常分析", "原因推断", "资源分析", "路线分析", "配送方案", "应急方案", "评估报告"];

export const logisticsAnomalies = [
  { id: "EX-01", name: "配送车 A 偏离计划路线", detail: "东城区配送途中偏航", time: "08:20", order: "订单 D-101", mapReplay: localAnomalies[0].mapReplay },
  { id: "EX-02", name: "配送车 B 长时间停留", detail: "北区站点附近停留超过预期", time: "09:05", order: "订单 D-102", mapReplay: localAnomalies[1].mapReplay },
  { id: "EX-03", name: "配送车 C 配送超时", detail: "西区配送未按预期到达", time: "10:10", order: "订单 D-103", mapReplay: localAnomalies[2].mapReplay },
  ...localAnomalies.map(item => ({ id: item.id, name: item.object, detail: item.desc, time: item.time, order: item.type, mapReplay: item.mapReplay })),
];

export const logisticsTasks: LogisticsTask[] = [
  { id: "clean", name: "轨迹检查", stage: 0, depends: [], parameter: "分析时间范围", options: ["全部时间", "上午", "下午"], outputs: ["轨迹有效记录", "待核查记录"] },
  { id: "deviation", name: "偏航识别", stage: 0, depends: ["clean"], group: "异常识别", parameter: "偏航阈值", options: ["宽松", "标准", "严格"], outputs: ["偏航记录", "需复核偏航"] },
  { id: "stop", name: "停留识别", stage: 0, depends: ["clean"], group: "异常识别", parameter: "停留时长", options: ["15 分钟", "30 分钟", "60 分钟"], outputs: ["异常停留", "待核实停留"] },
  { id: "delay", name: "超时识别", stage: 0, depends: ["clean"], group: "异常识别", parameter: "超时阈值", options: ["15 分钟", "30 分钟", "60 分钟"], outputs: ["配送超时", "可能超时"] },
  { id: "anomaly_summary", name: "异常汇总", stage: 0, depends: ["deviation", "stop", "delay"], parameter: "汇总范围", options: ["全部已选结果", "重点异常"], approval: true, outputs: ["异常分析结果", "待核查清单"] },
  { id: "traffic", name: "路况分析", stage: 1, depends: ["anomaly_summary"], group: "原因分析", parameter: "路况范围", options: ["异常时段", "全天", "高峰时段"], outputs: ["道路拥堵", "道路施工"] },
  { id: "vehicle", name: "车辆状态分析", stage: 1, depends: ["anomaly_summary"], group: "原因分析", parameter: "车辆指标", options: ["全部指标", "车辆状态", "驾驶时长"], outputs: ["车辆状态正常", "车辆需检查"] },
  { id: "orders", name: "订单与站点分析", stage: 1, depends: ["anomaly_summary"], group: "原因分析", parameter: "订单范围", options: ["关联订单", "同站点订单"], outputs: ["站点等待", "订单变更"] },
  { id: "causes", name: "原因汇总", stage: 1, depends: ["traffic", "vehicle", "orders"], parameter: "原因筛选", options: ["全部候选", "主要候选"], approval: true, outputs: ["路况因素", "站点因素", "车辆因素"] },
  { id: "stock", name: "库存分析", stage: 2, depends: ["causes"], group: "资源分析", parameter: "预留库存", options: ["不预留", "预留 10%", "预留 20%"], outputs: ["中心仓库存", "北区仓库存"] },
  { id: "capacity", name: "运力分析", stage: 2, depends: ["causes"], group: "资源分析", parameter: "预留运力", options: ["不预留", "预留 1 辆", "预留 2 辆"], outputs: ["车辆 A 可用", "车辆 B 可用"] },
  { id: "demand", name: "配送需求分析", stage: 2, depends: ["causes"], group: "资源分析", parameter: "订单优先级", options: ["全部订单", "紧急优先", "常规优先"], outputs: ["紧急订单需求", "常规订单需求"] },
  { id: "match", name: "资源匹配", stage: 2, depends: ["stock", "capacity", "demand"], parameter: "匹配偏好", options: ["均衡", "优先时效", "优先资源利用"], approval: true, outputs: ["资源组合 A", "资源组合 B"] },
  { id: "sites", name: "配送站点分析", stage: 3, depends: ["match"], group: "路线准备", parameter: "站点范围", options: ["全部站点", "东区站点", "北区站点"], outputs: ["东区站点", "北区站点"] },
  { id: "routes", name: "候选路线分析", stage: 3, depends: ["match"], group: "路线准备", parameter: "路线偏好", options: ["均衡", "距离优先", "稳定优先"], outputs: ["路线 A", "路线 B"] },
  { id: "batches", name: "配送批次分析", stage: 3, depends: ["sites", "routes"], parameter: "批次数量", options: ["1 批", "2 批", "3 批"], outputs: ["第一批配送", "第二批配送"] },
  { id: "assignment", name: "车辆批次安排", stage: 3, depends: ["batches"], parameter: "车辆安排", options: ["均衡安排", "优先紧急订单"], approval: true, outputs: ["车辆安排 A", "车辆安排 B"] },
  { id: "delivery", name: "候选配送计划", stage: 4, depends: ["assignment"], group: "配送方案", parameter: "配送时限", options: ["常规", "加急", "宽松"], outputs: ["配送计划 A", "配送计划 B"] },
  { id: "check", name: "时限与资源核对", stage: 4, depends: ["assignment"], group: "配送方案", parameter: "核对范围", options: ["全部", "时限", "资源"], outputs: ["时限核对", "资源核对"] },
  { id: "plan", name: "配送方案汇总", stage: 4, depends: ["delivery", "check"], parameter: "方案偏好", options: ["均衡", "时效优先"], approval: true, outputs: ["配送方案 A", "配送方案 B"] },
  { id: "alternate", name: "替代路线", stage: 5, depends: ["plan"], group: "应急准备", parameter: "中断场景", options: ["道路施工", "天气影响", "道路拥堵"], outputs: ["替代路线 A", "替代路线 B"] },
  { id: "replacement", name: "替换车辆", stage: 5, depends: ["plan"], group: "应急准备", parameter: "车辆场景", options: ["车辆故障", "运力不足"], outputs: ["备用车辆 A", "备用车辆 B"] },
  { id: "contingency", name: "应急方案汇总", stage: 5, depends: ["alternate", "replacement"], parameter: "触发条件", options: ["道路中断", "车辆故障", "任一异常"], approval: true, outputs: ["应急方案 A", "应急方案 B"] },
  { id: "timeliness", name: "配送时效评估", stage: 6, depends: ["contingency"], group: "评估检查", parameter: "评估范围", options: ["全部订单", "紧急订单"], outputs: ["时效检查结果"] },
  { id: "coverage", name: "资源覆盖评估", stage: 6, depends: ["contingency"], group: "评估检查", parameter: "资源范围", options: ["全部资源", "车辆资源", "库存资源"], outputs: ["资源覆盖结果"] },
  { id: "unresolved", name: "未解决异常检查", stage: 6, depends: ["contingency"], group: "评估检查", parameter: "检查范围", options: ["全部异常", "重点异常"], outputs: ["待处理事项"] },
  { id: "report", name: "生成评估报告", stage: 6, depends: ["timeliness", "coverage", "unresolved"], parameter: "报告范围", options: ["完整报告", "重点摘要"], outputs: ["评估报告"] },
];
