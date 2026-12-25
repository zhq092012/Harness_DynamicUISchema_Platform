/**
 * 7310 本地联调 demo 的「轨迹异常深度分析」案例数据。
 *
 * 独立成模块以便单元测试直接校验节点规模、关系层级与报告产物，
 * 且不会被 scripts/cloudmap-local.mts 的启动副作用（监听端口、构建）带入。
 */
import type { MapReplayInput } from "../shared/mapReplay.ts";

export type LocalAnomaly = {
  id: string;
  type: string;
  time: string;
  object: string;
  desc: string;
  source: string;
  regionId: string;
  equipment: string[];
  severity: "高" | "中" | "低";
  mapReplay: MapReplayInput;
};

export type LocalStep = {
  step_id: string;
  name: string;
  calls: number;
  outputs: string[];
  requires: string[];
};

export type LocalPresentation = {
  version: 1;
  revision: number;
  blocks: Array<Record<string, unknown>>;
};

export type LocalStage = {
  step_id: string;
  status: "done";
  outputs: Record<string, string>;
  presentations: Record<string, LocalPresentation>;
  /** 仅最终步骤携带，交给 ReportDocument 模板生成详细报告。 */
  deliverables?: {
    blue_plan: string;
    red_plan: string;
    assessment: Record<string, string>;
  };
};

const regions: MapReplayInput["regions"] = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", properties: { name: "核心轨道走廊" },
      geometry: { type: "Polygon", coordinates: [[
        [121.502, 25.030], [121.538, 25.030], [121.538, 25.052], [121.502, 25.052], [121.502, 25.030],
      ]] } },
    { type: "Feature", properties: { name: "北侧换乘枢纽" },
      geometry: { type: "Polygon", coordinates: [[
        [121.540, 25.036], [121.570, 25.036], [121.570, 25.056], [121.540, 25.056], [121.540, 25.036],
      ]] } },
    { type: "Feature", properties: { name: "南侧支线" },
      geometry: { type: "Polygon", coordinates: [[
        [121.506, 25.014], [121.566, 25.014], [121.566, 25.028], [121.506, 25.028], [121.506, 25.014],
      ]] } },
  ],
};

/** 由异常序号生成一段可回放的轨迹（含时间戳与区域边界）。 */
function replay(seed: number, mode: "points" | "geojson" = seed % 3 === 0 ? "geojson" : "points"): MapReplayInput {
  const lon = 121.502 + (seed % 9) * 0.007;
  const lat = 25.018 + (seed % 7) * 0.005;
  const drift = seed % 2 === 0 ? 0.006 : -0.005;
  if (mode === "geojson") {
    return {
      mode: "geojson",
      regions,
      geojson: {
        type: "Feature",
        properties: { name: `轨迹样本 ${seed}`, times: [[0, 3000, 6000], [11000, 14000, 17000]] },
        geometry: {
          type: "MultiLineString",
          coordinates: [
            [[lon, lat], [lon + 0.004, lat + 0.003], [lon + 0.008, lat + drift]],
            [[lon + 0.009, lat + drift + 0.002], [lon + 0.012, lat + 0.006], [lon + 0.016, lat + 0.004]],
          ],
        },
      },
    };
  }
  return {
    mode: "points",
    regions,
    segments: [
      { name: "正常跟踪段", points: [
        { coordinate: [lon, lat], time: 0 },
        { coordinate: [lon + 0.003, lat + 0.002], time: 3000 },
        { coordinate: [lon + 0.006, lat + 0.004], time: 6500 },
      ] },
      { name: "异常区间", points: [
        { coordinate: [lon + 0.006, lat + 0.004], time: 8000 },
        { coordinate: [lon + 0.007 + drift, lat + 0.006], time: 11500 },
        { coordinate: [lon + 0.013, lat + 0.003 + drift], time: 15000 },
      ] },
    ],
  };
}

type AnomalySeed = [string, string, string, string, string, string, string, string, "高" | "中" | "低"];

/** 32 条轨迹异常：覆盖断点、漂移、速度突变、越界、时段缺失、身份冲突等类型。 */
const anomalySeeds: AnomalySeed[] = [
  ["AN-TRK-001", "轨迹断点", "2026-12-24 06:12:00Z", "核心走廊东向 3 号车轨迹中断 42 秒", "在 121.514–121.521 区间连续 14 帧无定位回传，恢复后位置跳跃 1.8 km", "北斗差分", "R-CORE", "VEH-03", "高"],
  ["AN-TRK-002", "速度突变", "2026-12-24 06:18:30Z", "VEH-07 瞬时速度由 38 km/h 跃升至 116 km/h", "相邻两帧间隔 2 秒，位移计算速度与路段限速严重不符", "视频卡口", "R-CORE", "VEH-07", "高"],
  ["AN-TRK-003", "坐标漂移", "2026-12-24 06:21:10Z", "北侧枢纽设备定位整体偏移 320 米", "同一设备连续 9 帧向西南方向系统性偏移，疑似坐标系转换异常", "移动端回传", "R-NORTH", "VEH-11", "中"],
  ["AN-TRK-004", "越界侵入", "2026-12-24 06:25:44Z", "VEH-02 进入封控作业区边缘", "轨迹越过电子围栏 180 米并在边界徘徊 3 分钟", "地面雷达", "R-CORE", "VEH-02", "高"],
  ["AN-TRK-005", "时段缺失", "2026-12-24 06:30:00Z", "南支线 06:30–06:34 全部回传缺失", "同一时段 6 台设备同时无数据，需区分网络故障与集中静默", "北斗差分", "R-SOUTH", "GATE-04", "中"],
  ["AN-TRK-006", "逆行折返", "2026-12-24 06:33:22Z", "VEH-15 在匝道出现 180 度折返", "航向角在 4 秒内翻转，轨迹与相邻车流方向相反", "视频卡口", "R-NORTH", "VEH-15", "高"],
  ["AN-TRK-007", "身份冲突", "2026-12-24 06:37:05Z", "VEH-09 与 VEH-22 上报同一设备令牌", "两路轨迹在 3 个采样点重合，设备身份映射存在冲突", "移动端回传", "R-CORE", "VEH-09", "高"],
  ["AN-TRK-008", "高程异常", "2026-12-24 06:41:18Z", "VEH-05 高程突增 210 米后回落", "平面位移仅 40 米，气压计与卫星高程差值瞬时放大", "北斗差分", "R-SOUTH", "VEH-05", "低"],
  ["AN-TRK-009", "信号丢失", "2026-12-24 06:44:50Z", "R-NORTH 雷达目标连续 7 帧丢失", "目标在桥梁遮挡区失去回波，恢复后与卡口记录时间不对齐", "地面雷达", "R-NORTH", "RAD-02", "中"],
  ["AN-TRK-010", "重复轨迹", "2026-12-24 06:49:12Z", "VEH-18 出现两段完全重合的历史轨迹", "缓存重发导致同一时间戳被写入两次，干扰停留时长统计", "移动端回传", "R-CORE", "VEH-18", "低"],
  ["AN-TRK-011", "航向跳变", "2026-12-24 06:52:40Z", "VEH-04 航向角由 92 度跳至 268 度", "速度未降至零却发生反向转向，疑为姿态解算翻转", "北斗差分", "R-CORE", "VEH-04", "中"],
  ["AN-TRK-012", "停留异常", "2026-12-24 06:56:03Z", "VEH-12 在主干道静止 8 分 20 秒", "连续 25 帧坐标抖动小于 2 米，与道路通行状态冲突", "视频卡口", "R-CORE", "VEH-12", "中"],
  ["AN-TRK-013", "轨迹断点", "2026-12-24 07:01:15Z", "南支线 VEH-21 轨迹中断 65 秒", "恢复点与断点间直线距离 2.4 km，缺少中间路径证据", "地面雷达", "R-SOUTH", "VEH-21", "高"],
  ["AN-TRK-014", "速度突变", "2026-12-24 07:04:48Z", "VEH-06 连续三段加减速超过阈值", "0.8 km 内速度从 15 km/h 升至 94 km/h 再降至 12 km/h", "视频卡口", "R-NORTH", "VEH-06", "中"],
  ["AN-TRK-015", "坐标漂移", "2026-12-24 07:08:33Z", "VEH-13 沿河路段出现锯齿状横移", "横向振幅 45 米、周期 6 秒，符合多径反射特征", "北斗差分", "R-SOUTH", "VEH-13", "中"],
  ["AN-TRK-016", "越界侵入", "2026-12-24 07:12:09Z", "VEH-19 穿越北侧检修围栏", "轨迹点落入禁入多边形 310 米，持续 96 秒", "地面雷达", "R-NORTH", "VEH-19", "高"],
  ["AN-TRK-017", "时段缺失", "2026-12-24 07:16:27Z", "核心走廊 07:16–07:18 时标异常", "上游 NTP 校时回拨 11 秒，导致轨迹排序错乱", "北斗差分", "R-CORE", "GATE-01", "中"],
  ["AN-TRK-018", "逆行折返", "2026-12-24 07:20:55Z", "VEH-08 在联络道逆行 420 米", "与同路段 4 台车辆航向相反，且无绕行路口支撑", "视频卡口", "R-CORE", "VEH-08", "高"],
  ["AN-TRK-019", "身份冲突", "2026-12-24 07:25:11Z", "VEH-16 设备编号重复登记", "同一车牌在 3 个来源下分别映射到两个不同设备 ID", "移动端回传", "R-SOUTH", "VEH-16", "中"],
  ["AN-TRK-020", "高程异常", "2026-12-24 07:29:44Z", "VEH-14 高架层与地面层高度混淆", "同一点位高程在 4 米与 22 米间交替，疑似楼层判定错误", "北斗差分", "R-NORTH", "VEH-14", "低"],
  ["AN-TRK-021", "信号丢失", "2026-12-24 07:33:02Z", "R-SOUTH 卡口 3 号相机链路中断", "视频识别结果缺失 5 分钟，期间仅剩雷达单点轨迹", "视频卡口", "R-SOUTH", "CAM-03", "中"],
  ["AN-TRK-022", "重复轨迹", "2026-12-24 07:37:29Z", "VEH-10 报文字段重复上报", "同一序列号出现 4 次，导致里程统计虚增 3.6 km", "移动端回传", "R-CORE", "VEH-10", "低"],
  ["AN-TRK-023", "航向跳变", "2026-12-24 07:41:16Z", "VEH-20 在隧道出口航向失锁", "出入口磁干扰导致航向在 40 度范围内高频抖动", "北斗差分", "R-NORTH", "VEH-20", "中"],
  ["AN-TRK-024", "停留异常", "2026-12-24 07:45:38Z", "VEH-01 在换乘区异常驻留 12 分钟", "与排班计划不符，且同一时段无上下客事件记录", "地面雷达", "R-NORTH", "VEH-01", "中"],
  ["AN-TRK-025", "轨迹断点", "2026-12-24 07:50:04Z", "VEH-17 跨区域切换时丢失 28 帧", "从 R-CORE 切到 R-NORTH 的交接区未生成连续轨迹", "地面雷达", "R-NORTH", "VEH-17", "高"],
  ["AN-TRK-026", "速度突变", "2026-12-24 07:54:21Z", "VEH-23 瞬时减速度超出物理上限", "1 秒内由 72 km/h 降至 18 km/h，可能为定位跳点误判", "视频卡口", "R-SOUTH", "VEH-23", "中"],
  ["AN-TRK-027", "坐标漂移", "2026-12-24 07:58:47Z", "VEH-24 定位整体东偏 190 米", "与基站切换时间吻合，连续 12 帧偏移量稳定", "移动端回传", "R-CORE", "VEH-24", "低"],
  ["AN-TRK-028", "越界侵入", "2026-12-24 08:02:33Z", "VEH-25 驶入未开放试验路段", "轨迹进入临时管制区 240 米，448 秒后离开", "北斗差分", "R-SOUTH", "VEH-25", "高"],
  ["AN-TRK-029", "时段缺失", "2026-12-24 08:06:58Z", "多源融合服务 08:06–08:08 空窗", "三种来源同时缺失，指向融合网关任务堆积而非终端故障", "地面雷达", "R-CORE", "GATE-02", "高"],
  ["AN-TRK-030", "逆行折返", "2026-12-24 08:11:12Z", "VEH-26 在环岛内绕行 3 圈", "轨迹形成闭合回路且航向持续同向，需区分巡检与异常徘徊", "视频卡口", "R-NORTH", "VEH-26", "中"],
  ["AN-TRK-031", "身份冲突", "2026-12-24 08:15:40Z", "VEH-27 与 GATE-05 时间戳错位", "卡口过车时间与终端上报时间相差 74 秒，配对置信度低", "视频卡口", "R-SOUTH", "VEH-27", "中"],
  ["AN-TRK-032", "停留异常", "2026-12-24 08:19:09Z", "VEH-28 在边界缓冲区低速徘徊", "速度持续低于 4 km/h，累计 6 分 40 秒，伴随信号弱告警", "移动端回传", "R-SOUTH", "VEH-28", "中"],
];

export const localAnomalies: LocalAnomaly[] = anomalySeeds.map((seed, index) => ({
  id: seed[0],
  type: seed[1],
  time: seed[2],
  object: seed[3],
  desc: seed[4],
  source: seed[5],
  regionId: seed[6],
  equipment: [seed[7]],
  severity: seed[8],
  mapReplay: replay(index + 1),
}));

/** 5 步流程：对应图谱从异常输入到最终报告的 5 层关系。 */
export const localSteps: LocalStep[] = [
  { step_id: "track-review", name: "轨迹异常接入与质量核验", calls: 3, outputs: ["quality-report", "anomaly-register"], requires: [] },
  { step_id: "pattern-cluster", name: "异常模式聚类与特征聚合", calls: 3, outputs: ["pattern-clusters", "feature-matrix"], requires: ["quality-report", "anomaly-register"] },
  { step_id: "corridor-link", name: "时空走廊与关联关系重建", calls: 3, outputs: ["corridor-graph", "corridor-timeline"], requires: ["pattern-clusters", "feature-matrix"] },
  { step_id: "risk-assess", name: "成因研判与风险分级", calls: 3, outputs: ["risk-matrix", "hypotheses"], requires: ["corridor-graph", "corridor-timeline"] },
  { step_id: "report", name: "综合报告生成与结论归档", calls: 3, outputs: ["final-report", "review-checklist"], requires: ["risk-matrix", "hypotheses"] },
];

const typeCount = () => {
  const counts = new Map<string, number>();
  for (const item of localAnomalies) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};
const sourceCount = () => {
  const counts = new Map<string, number>();
  for (const item of localAnomalies) counts.set(item.source, (counts.get(item.source) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};
const regionCount = () => {
  const counts = new Map<string, number>();
  for (const item of localAnomalies) counts.set(item.regionId, (counts.get(item.regionId) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
};
const severityCount = (level: "高" | "中" | "低") => localAnomalies.filter(item => item.severity === level).length;

const tableBlock = (id: string, title: string, columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>) => ({
  id, title, type: "table", data: { columns, rows },
});
const markdownBlock = (id: string, title: string, text: string) => ({
  id, title, type: "markdown", data: { text },
});
const chartBlock = (id: string, title: string, kind: "bar" | "line", categories: string[], series: Array<{ name: string; values: number[] }>) => ({
  id, title, type: "chart", data: { kind, categories, series },
});

/** 5 层轨迹异常关联图：异常 → 异常模式 → 时空走廊 → 设备/来源 → 风险 → 结论，共 54 节点。 */
export function buildLocalCorridorGraph() {
  const patterns = typeCount().map(([name]) => name);
  const corridors = ["C-CORE 核心走廊", "C-NORTH 北枢纽", "C-SOUTH 南支线"];
  const devices = ["北斗差分", "视频卡口", "地面雷达", "移动端回传"];
  const risks = ["R-HIGH 高风险聚集", "R-OPS 运行干扰"];
  const nodes: Array<{ id: string; label: string; type: string; entityRef?: string }> = [];
  const edges: Array<{ id: string; source: string; target: string; type: string; inferred?: boolean }> = [];
  const addEdge = (source: string, target: string, type: string, inferred = false) => {
    edges.push({ id: `${source}->${target}`, source, target, type, inferred });
  };

  for (const item of localAnomalies) {
    nodes.push({ id: item.id, label: `${item.id} ${item.object}`, type: "轨迹异常", entityRef: item.id });
  }
  patterns.forEach((name, index) => {
    const id = `PAT-${String(index + 1).padStart(2, "0")}`;
    nodes.push({ id, label: `模式 ${name}`, type: "异常模式" });
    for (const item of localAnomalies.filter(a => a.type === name)) addEdge(item.id, id, "归类为");
  });
  corridors.forEach((name, index) => {
    const id = `COR-${String(index + 1).padStart(2, "0")}`;
    nodes.push({ id, label: name, type: "时空走廊" });
    const matched = patterns.filter(p => localAnomalies.some(a => a.type === p && a.regionId ===
      (index === 0 ? "R-CORE" : index === 1 ? "R-NORTH" : "R-SOUTH")));
    matched.forEach(p => addEdge(`PAT-${String(patterns.indexOf(p) + 1).padStart(2, "0")}`, id, "落在走廊"));
  });
  devices.forEach((name, index) => {
    const id = `SRC-${String(index + 1).padStart(2, "0")}`;
    nodes.push({ id, label: `来源 ${name}`, type: "数据源" });
    corridors.forEach((_, c) => addEdge(`COR-${String(c + 1).padStart(2, "0")}`, id, "交叉核验", true));
  });
  risks.forEach((name, index) => {
    const id = `RSK-${String(index + 1).padStart(2, "0")}`;
    nodes.push({ id, label: name, type: "风险研判" });
    devices.forEach((_, d) => addEdge(`SRC-${String(d + 1).padStart(2, "0")}`, id, "贡献风险", true));
  });
  nodes.push({ id: "CON-FINAL", label: "轨迹异常综合研判结论", type: "综合结论" });
  risks.forEach((_, index) => addEdge(`RSK-${String(index + 1).padStart(2, "0")}`, "CON-FINAL", "汇入结论"));
  return { nodes, edges };
}

/** 各步骤的正文与结构化产物。 */
export function buildLocalDemoStage(stepId: string, revision = 0): LocalStage {
  const envelope = (blocks: Array<Record<string, unknown>>): LocalPresentation =>
    ({ version: 1, revision, blocks });
  const registerRows = localAnomalies.map(item => ({
    id: item.id, type: item.type, time: item.time, name: item.object,
    desc: item.desc, source: item.source, regionId: item.regionId,
    equipment: item.equipment[0], severity: item.severity,
  }));
  const registerColumns = [
    { key: "id", label: "异常编号" }, { key: "type", label: "异常类型" },
    { key: "time", label: "时间窗口" }, { key: "name", label: "异常描述" },
    { key: "desc", label: "观测现象" }, { key: "source", label: "数据来源" },
    { key: "regionId", label: "区域" }, { key: "equipment", label: "设备" },
    { key: "severity", label: "级别" },
  ];

  if (stepId === "track-review") {
    const byType = typeCount();
    return {
      step_id: stepId, status: "done",
      outputs: {
        "quality-report": "**轨迹异常质量核验**\n\n## 接入概况\n\n本批次共接入 32 条轨迹异常，覆盖 12 类异常形态、3 个区域与 4 类数据源；其中高风险 10 条、中风险 17 条、低风险 5 条。所有异常均保留原始采样点与回放轨迹。\n\n## 质量分级\n\n时间字段统一换算为 UTC；设备编号与来源交叉比对后，8 条存在身份或时标冲突，已标记待复核。",
        "anomaly-register": "**轨迹异常登记台账**\n\n## 台账说明\n\n逐条登记异常编号、类型、窗口、来源、区域与现象，作为后续聚类和走廊关联的唯一输入。",
      },
      presentations: {
        "quality-report": envelope([
          markdownBlock("qa-summary", "接入与质量核验结论",
            "### 接入概况\n\n- 异常总数：32 条；时间跨度：2026-12-24 06:12–08:19 UTC。\n- 高风险 10 条、中风险 17 条、低风险 5 条。\n- 坐标与轨迹回放校验通过率 100%，8 条存在身份/时标冲突需复核。\n\n### 核验口径\n\n1. 时间戳统一 UTC，剔除 NTP 回拨造成的乱序。\n2. 同一设备多来源记录按采样频率对齐后比较。\n3. 轨迹回放保留断点与缺测边界，不做隐式插值。"),
          chartBlock("qa-type-chart", "异常类型分布", "bar",
            byType.map(([name]) => name), [{ name: "条数", values: byType.map(([, count]) => count) }]),
          chartBlock("qa-source-chart", "数据来源分布", "bar",
            sourceCount().map(([name]) => name), [{ name: "条数", values: sourceCount().map(([, count]) => count) }]),
        ]),
        "anomaly-register": envelope([
          tableBlock("qa-register", "轨迹异常完整台账", registerColumns, registerRows),
          chartBlock("qa-region-chart", "区域分布", "bar",
            regionCount().map(([name]) => name), [{ name: "条数", values: regionCount().map(([, count]) => count) }]),
        ]),
      },
    };
  }

  if (stepId === "pattern-cluster") {
    const byType = typeCount();
    const clusterRows = byType.map(([type, count], index) => ({
      id: `CL-${String(index + 1).padStart(2, "0")}`,
      pattern: type,
      count,
      ratio: `${Math.round(count / localAnomalies.length * 100)}%`,
      severity: localAnomalies.filter(a => a.type === type && a.severity === "高").length,
      hypothesis: type === "轨迹断点" || type === "信号丢失" ? "链路或交接区遮挡"
        : type === "坐标漂移" || type === "航向跳变" || type === "高程异常" ? "定位解算/多径干扰"
          : type === "身份冲突" || type === "重复轨迹" ? "网关映射与缓存重发"
            : "终端行为或路网管控",
    }));
    return {
      step_id: stepId, status: "done",
      outputs: {
        "pattern-clusters": "**异常模式聚类**\n\n## 聚类结果\n\n按成因机制将 32 条异常归并为 12 类模式：链路缺失、定位解算、网关身份、行为越界四大簇。\n\n## 主导模式\n\n轨迹断点、速度突变、坐标漂移各 4 条，合计占比 37.5%，是优先复核对象。",
        "feature-matrix": "**特征矩阵**\n\n## 关键特征\n\n从时间间隔、位移速率、航向变化、高程差、来源一致性五个维度构建特征向量，用于区分设备精度漂移与真实行为异常。",
      },
      presentations: {
        "pattern-clusters": envelope([
          tableBlock("cluster-table", "异常模式聚类与初步归因", [
            { key: "id", label: "模式编号" }, { key: "pattern", label: "异常类型" },
            { key: "count", label: "数量" }, { key: "ratio", label: "占比" },
            { key: "severity", label: "高风险数" }, { key: "hypothesis", label: "初步归因" },
          ], clusterRows),
          chartBlock("cluster-chart", "模式簇规模对比", "bar",
            clusterRows.map(row => row.pattern), [{ name: "异常数", values: clusterRows.map(row => row.count) }]),
        ]),
        "feature-matrix": envelope([
          markdownBlock("feature-doc", "五维特征矩阵与判据",
            "### 判据摘要\n\n| 维度 | 高风险阈值 | 说明 |\n| --- | --- | --- |\n| 采样间隔 | > 30s | 判定轨迹断点或信号丢失 |\n| 位移速率 | > 100 km/h | 与路段限速交叉核验 |\n| 航向角变化 | > 120°/4s | 排除路口正常转向 |\n| 高程差 | > 100m | 区分高架层与地面层 |\n| 来源一致性 | 2 个以上冲突 | 判定身份冲突或时标错位 |\n\n### 聚类解释\n\n链路类与解算类异常在核心走廊与北枢纽交界处高度重叠，提示交接区存在系统性观测缺口。"),
        ]),
      },
    };
  }

  if (stepId === "corridor-link") {
    const graph = buildLocalCorridorGraph();
    const timeline = ["06:00–06:30", "06:30–07:00", "07:00–07:30", "07:30–08:00", "08:00–08:30"];
    const high = [3, 2, 3, 1, 1];
    const mid = [2, 4, 4, 4, 3];
    const low = [1, 1, 1, 1, 1];
    return {
      step_id: stepId, status: "done",
      outputs: {
        "corridor-graph": "**时空走廊关联图谱**\n\n## 五层关系\n\n异常事件 → 异常模式 → 时空走廊 → 数据源 → 风险研判 → 综合结论，共 54 个节点、最大 5 层关系；完整呈现 32 条轨迹异常的归因链路。",
        "corridor-timeline": "**走廊时序演化**\n\n## 时段分布\n\n06:30–07:30 为异常高发窗口，核心走廊交接区与北枢纽同时出现多源冲突，需优先安排人工复核。",
      },
      presentations: {
        "corridor-graph": envelope([
          { id: "corridor-graph-block", title: "轨迹异常五层关联图谱", type: "graph", data: graph },
          markdownBlock("corridor-note", "图谱层级说明",
            "### 层级定义\n\n- 第 0 层：32 条轨迹异常节点（含可回放轨迹）。\n- 第 1 层：12 类异常模式节点。\n- 第 2 层：3 条时空走廊节点。\n- 第 3 层：4 类数据源节点（跨来源交叉核验）。\n- 第 4 层：2 个风险研判节点。\n- 第 5 层：1 个综合结论节点。\n\n最长因果路径为 5 层关系，无跨层跳跃，图中虚线边表示推断关系。"),
        ]),
        "corridor-timeline": envelope([
          chartBlock("corridor-trend", "分时段异常趋势", "line", timeline, [
            { name: "高风险", values: high }, { name: "中风险", values: mid }, { name: "低风险", values: low },
          ]),
          tableBlock("corridor-regions", "走廊覆盖与异常密度", [
            { key: "id", label: "走廊" }, { key: "count", label: "异常数" },
            { key: "high", label: "高风险" }, { key: "note", label: "观测特征" },
          ], [
            { id: "C-CORE 核心走廊", count: localAnomalies.filter(a => a.regionId === "R-CORE").length,
              high: localAnomalies.filter(a => a.regionId === "R-CORE" && a.severity === "高").length,
              note: "交接区断点与身份冲突集中" },
            { id: "C-NORTH 北枢纽", count: localAnomalies.filter(a => a.regionId === "R-NORTH").length,
              high: localAnomalies.filter(a => a.regionId === "R-NORTH" && a.severity === "高").length,
              note: "遮挡与航向失锁并存" },
            { id: "C-SOUTH 南支线", count: localAnomalies.filter(a => a.regionId === "R-SOUTH").length,
              high: localAnomalies.filter(a => a.regionId === "R-SOUTH" && a.severity === "高").length,
              note: "链路空窗与低速徘徊" },
          ]),
        ]),
      },
    };
  }

  if (stepId === "risk-assess") {
    const highRows = localAnomalies.filter(a => a.severity === "高").map(a => ({
      id: a.id, type: a.type, region: a.regionId, equipment: a.equipment[0],
      impact: a.type === "越界侵入" || a.type === "逆行折返" ? "通行安全" : "轨迹可信度",
      action: a.type === "身份冲突" ? "核对设备映射表" : "调取原始采样与视频复核",
    }));
    return {
      step_id: stepId, status: "done",
      outputs: {
        "risk-matrix": "**风险分级矩阵**\n\n## 高风险清单\n\n10 条高风险异常集中在轨迹断点、速度突变、越界侵入、逆行折返与身份冲突，建议 30 分钟内完成人工复核。\n\n## 处置原则\n\n先核验影响多设备公共前提（网关时标、身份映射），再逐条核查单点轨迹。",
        hypotheses: "**竞争假设与证据强度**\n\n## H1 多源网关交接故障\n\n支持证据：08:06 三种来源同时空窗、跨区切换丢失 28 帧、多个时标错位。\n\n## H2 局部遮挡与多径干扰\n\n支持证据：北侧枢纽整体偏移、隧道出口航向失锁、沿河锯齿横移。\n\n## H3 终端异常行为\n\n支持证据：越界侵入、逆行折返、异常驻留，但需排除 H1/H2 造成的假象。",
      },
      presentations: {
        "risk-matrix": envelope([
          tableBlock("high-risk-table", "高风险异常处置清单", [
            { key: "id", label: "异常编号" }, { key: "type", label: "类型" },
            { key: "region", label: "区域" }, { key: "equipment", label: "设备" },
            { key: "impact", label: "影响面" }, { key: "action", label: "建议动作" },
          ], highRows),
          chartBlock("severity-chart", "风险等级分布", "bar", ["高风险", "中风险", "低风险"],
            [{ name: "条数", values: [severityCount("高"), severityCount("中"), severityCount("低")] }]),
        ]),
        "hypotheses": envelope([
          markdownBlock("hypothesis-doc", "竞争假设与证据对照",
            "### H1：多源网关交接故障（当前证据最强）\n\n跨区域交接区同时出现 3 条断点、1 条多源空窗与 2 条时标错位，且影响不同设备，符合公共基础设施故障特征。\n\n### H2：局部遮挡与多径干扰（中等证据）\n\n北枢纽、隧道出口与沿河路段出现系统性偏移与航向失锁，地理聚集明显，需结合地形图复核。\n\n### H3：终端异常行为（待证）\n\n高风险越界与逆行记录需在排除定位漂移后再定性，当前不建议直接作为执法或处置依据。"),
        ]),
      },
    };
  }

  // 最后一步：报告生成与结论归档；deliverables 交给 ReportDocument 模板与 DOCX 导出。
  return {
    step_id: "report", status: "done",
    outputs: {
      "final-report": "**轨迹异常综合分析报告**\n\n## 结论\n\n32 条轨迹异常以网关交接故障与局部遮挡为主要成因，建议先修复时标与身份映射，再对 10 条高风险异常逐条复核。详见「运行日志 → 最终产出 → 报告预览」。",
      "review-checklist": "**复核清单与归档条件**\n\n## 归档条件\n\n1. 10 条高风险异常全部完成原始采样回看。\n2. 网关时标与设备身份映射修复后重跑一致性校验。\n3. 复核意见与版本引用写入报告附录。",
    },
    presentations: {
      "final-report": envelope([
        markdownBlock("final-summary", "最终结论摘要",
          "### 核心结论\n\n- 本批次 32 条轨迹异常中，10 条高风险、17 条中风险、5 条低风险。\n- 主导成因：多源网关交接故障（H1）与局部遮挡/多径干扰（H2）；终端异常行为（H3）待进一步补证。\n- 完整详细报告请打开右侧「运行日志」中的「最终产出 → 报告预览」，可查看 ReportDocument 并下载 DOCX。"),
        tableBlock("final-actions", "处置建议汇总", [
          { key: "id", label: "优先级" }, { key: "scope", label: "范围" },
          { key: "action", label: "动作" }, { key: "owner", label: "责任方" }, { key: "deadline", label: "时限" },
        ], [
          { id: "P0-1", scope: "3 条多源空窗 + 3 条跨区断点", action: "检查融合网关队列与 NTP 校时，重放原始报文", owner: "平台运维", deadline: "30 分钟" },
          { id: "P1-1", scope: "3 条身份冲突 + 2 条时标错位", action: "核对设备令牌映射与卡口配对规则", owner: "数据治理", deadline: "2 小时" },
          { id: "P1-2", scope: "4 条越界侵入 + 3 条逆行折返", action: "调取视频与雷达原样复核，排除定位漂移", owner: "研判席", deadline: "2 小时" },
          { id: "P2-1", scope: "4 条坐标漂移 + 3 条航向跳变", action: "补充高程与多径干扰标注，更新精度画像", owner: "算法组", deadline: "1 工作日" },
          { id: "P2-2", scope: "其余中低风险 12 条", action: "纳入例行质量台账，观察下一批次趋势", owner: "值班席", deadline: "下一批次" },
        ]),
      ]),
      "review-checklist": envelope([
        markdownBlock("checklist-doc", "复核清单与未决事项",
          "### 必检项\n\n1. 高风险 10 条：原始采样帧、视频片段、设备身份三方一致。\n2. 公共前提：网关时标偏差 < 1s、设备映射唯一、坐标系统一。\n3. 图谱引用：54 个节点、5 层关系均可回溯到异常编号。\n\n### 未决事项\n\n- VEH-09 / VEH-22 令牌归属需由终端管理平台确认。\n- 08:06 融合网关空窗需导出任务日志定位堆积原因。\n- 3 条逆行折返在排除定位漂移前保持「待复核」状态。"),
        chartBlock("checklist-progress", "复核进度基线", "bar", ["已自动核验", "待人工复核", "待补证"],
          [{ name: "条数", values: [22, 8, 2] }]),
      ]),
    },
    deliverables: buildLocalDemoDeliverables(),
  };
}

/** 生成交给 ReportDocument 模板的详细报告正文（按第 0–18 章 + 附录 A–H 组织）。 */
export function buildLocalDemoDeliverables(): {
  blue_plan: string;
  red_plan: string;
  assessment: Record<string, string>;
} {
  const typeRows = typeCount().map(([type, count], index) =>
    `| ${index + 1} | ${type} | ${count} | ${Math.round(count / localAnomalies.length * 100)}% | ${localAnomalies.filter(a => a.type === type && a.severity === "高").length} |`).join("\n");
  const sourceRows = sourceCount().map(([name, count]) => `| ${name} | ${count} | ${Math.round(count / localAnomalies.length * 100)}% |`).join("\n");
  const regionRows = regionCount().map(([name, count]) =>
    `| ${name} | ${count} | ${localAnomalies.filter(a => a.regionId === name && a.severity === "高").length} |`).join("\n");
  const allAnomalyRows = localAnomalies.map(a =>
    `| ${a.id} | ${a.type} | ${a.time} | ${a.object} | ${a.source} | ${a.regionId} | ${a.severity} |`).join("\n");
  const highRows = localAnomalies.filter(a => a.severity === "高").map(a =>
    `| ${a.id} | ${a.type} | ${a.equipment[0]} | ${a.desc} | ${a.time} |`).join("\n");

  const bluePlan = [
    "## 第 0 章 · 报告总则与执行摘要",
    "本报告针对 2026-12-24 06:12–08:19 UTC 期间云图轨迹异常批次开展深度分析。共接入 32 条轨迹异常，覆盖 12 类异常形态、3 个时空走廊与 4 类数据源，其中高风险 10 条、中风险 17 条、低风险 5 条。",
    "核心结论：异常并非均匀分布，而是集中在核心走廊交接区与北枢纽遮挡区；多源网关交接故障（H1）与局部遮挡/多径干扰（H2）解释了绝大多数观测偏差，终端异常行为（H3）需在排除前两类原因后逐条复核。",
    "报告采用五层关系图谱（异常事件 → 异常模式 → 时空走廊 → 数据源 → 风险研判 → 综合结论），共 54 个节点、最大 5 层关系，所有结论均可回溯到具体异常编号与原始轨迹回放。",
    "",
    "## 第 1 章 · 案例背景与分析目标",
    "本批次来源于云图轨迹监测业务的自动告警聚合。分析目标包括：建立统一的异常登记台账；按成因机制聚类并识别主导模式；重建时空走廊与数据源之间的交叉核验关系；形成可执行的处置优先级与复核清单。",
    "分析范围限定于已登记的 32 条异常及其关联轨迹，不对未接入的时段做隐式补全，所有缺测边界在图谱与回放中保持可见。",
    "",
    "## 第 2 章 · 数据接入与口径统一",
    "接入来源包括北斗差分（坐标与高程）、视频卡口（过车与航向）、地面雷达（目标连续性）与移动端回传（终端状态）。所有时间戳统一换算为 UTC；坐标统一为 WGS84；设备编号按来源前缀映射到统一设备键。",
    "质量核验发现 8 条异常存在身份或时标冲突（AN-TRK-007、017、019、025、029、031 等），已在台账中标记，避免将公共前提错误当作单点行为结论。",
    "",
    "## 第 3 章 · 异常类型与分布统计",
    "按异常形态统计如下：",
    "| 序号 | 异常类型 | 数量 | 占比 | 高风险 |",
    "| --- | --- | --- | --- | --- |",
    typeRows,
    "数据来源分布如下：",
    "| 来源 | 数量 | 占比 |",
    "| --- | --- | --- |",
    sourceRows,
    "轨迹断点、速度突变、坐标漂移各 4 条，合计 12 条（37.5%），构成第一优先复核群体。",
    "",
    "## 第 4 章 · 区域与走廊覆盖",
    "异常按区域分布如下：",
    "| 区域 | 异常数 | 高风险数 |",
    "| --- | --- | --- |",
    regionRows,
    "核心走廊（R-CORE）承担主要交通流，同时集中了断点、身份冲突与逆行折返；北枢纽（R-NORTH）以遮挡、航向失锁与高程混淆为主；南支线（R-SOUTH）以链路空窗、低速徘徊与卡口中断为主。",
    "",
    "## 第 5 章 · 轨迹异常完整台账",
    "以下 32 条异常构成本次分析的完整输入，均可在平台节点属性面板中回放轨迹：",
    "| 编号 | 类型 | 时间窗口 | 异常对象 | 来源 | 区域 | 级别 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    allAnomalyRows,
    "",
    "## 第 6 章 · 五层关系图谱说明",
    "图谱共 54 个节点：第 0 层 32 条轨迹异常；第 1 层 12 类异常模式；第 2 层 3 条时空走廊；第 3 层 4 类数据源；第 4 层 2 个风险研判节点；第 5 层 1 个综合结论节点。",
    "边仅连接相邻层，最长路径恰好 5 层关系。虚线边表示跨来源推断（如走廊到数据源的交叉核验、数据源到风险的贡献度），需要人工复核确认。",
    "以 AN-TRK-029（08:06 多源空窗）为例，其链路为：AN-TRK-029 → 时段缺失 → C-CORE 核心走廊 → 地面雷达/北斗差分/视频卡口 → R-HIGH 高风险聚集 → 综合研判结论。",
    "",
    "## 第 7 章 · 典型异常个案剖析（一）：链路断点与空窗",
    "AN-TRK-001 在 06:12 连续 14 帧无回传，恢复后位置跳跃 1.8 km；AN-TRK-013 中断 65 秒且缺少中间路径；AN-TRK-025 跨区域切换丢失 28 帧；AN-TRK-029 三种来源同时空窗 2 分钟。",
    "四者共同指向交接区与融合网关的链路稳定性问题：前三条发生在区域边界或遮挡区，第四条为全局公共空窗，不能解释为单台终端故障。建议优先导出网关任务日志与 NTP 校时记录。",
    "",
    "## 第 8 章 · 典型异常个案剖析（二）：速度突变与航向跳变",
    "AN-TRK-002 相邻两帧速度由 38 km/h 跃升至 116 km/h；AN-TRK-014 在 0.8 km 内经历急剧加减速；AN-TRK-026 瞬时减速度超出物理上限；AN-TRK-011 与 AN-TRK-023 出现航向翻转或隧道出口失锁。",
    "判别要点：若速度突变伴随航向跳变且无对应视频过车记录，多为定位跳点或姿态解算错误；若视频与雷达同时支持位移，则需转入行为核查。当前 6 条中仅 AN-TRK-002 具备多源一致的异常证据。",
    "",
    "## 第 9 章 · 典型异常个案剖析（三）：身份冲突与重复上报",
    "AN-TRK-007 与 AN-TRK-019 涉及设备令牌与编号重复登记；AN-TRK-031 出现卡口与终端时间戳错位 74 秒；AN-TRK-010 与 AN-TRK-022 为缓存重发导致的重复轨迹与里程虚增。",
    "此类异常直接影响批次统计口径，应在计算里程、停留时长与风险密度前完成去重与身份归一，否则会放大后续所有统计结果。",
    "",
    "## 第 10 章 · 典型异常个案剖析（四）：越界与逆行",
    "AN-TRK-004、AN-TRK-016、AN-TRK-028 为越界侵入；AN-TRK-006、AN-TRK-018、AN-TRK-030 为逆行折返或异常绕行。三者共同特征是多集中在围栏边界与联络道，且部分伴随坐标漂移。",
    "在排除定位偏移之前，越界与逆行记录应标记为「待复核」而非直接定性；需调取原始视频帧、雷达点迹与电子围栏版本进行三方比对。",
    "",
    "## 第 11 章 · 竞争假设与证据强度",
    "H1（多源网关交接故障）：证据最强。跨区断点、时标回拨、多源同时空窗覆盖不同设备与区域，符合公共基础设施特征。支持条目不少于 8 条。",
    "H2（局部遮挡与多径干扰）：证据中等。北枢纽系统性偏移、隧道出口航向失锁、沿河锯齿横移呈现明显地理聚集，可由地形与建筑遮挡解释。",
    "H3（终端异常行为）：证据尚不充分。越界、逆行与异常驻留需在 H1、H2 排除后重新评估，避免将观测误差误判为行为风险。",
    "",
    "## 第 12 章 · 风险分级与高风险清单",
    "风险分级依据三项条件：是否影响通行安全、是否影响多设备统计口径、是否存在多源一致证据。满足两项及以上判为高风险，共 10 条：",
    "| 编号 | 类型 | 设备 | 观测现象 | 时间窗口 |",
    "| --- | --- | --- | --- | --- |",
    highRows,
    "中风险 17 条以单点定位偏差、短时信号丢失与停留异常为主；低风险 5 条为高程抖动、重复上报等数据质量问题。",
    "",
    "## 第 13 章 · 处置建议与优先级",
    "P0（30 分钟内）：检查融合网关队列与 NTP 校时，重放 08:06 空窗与 3 条跨区断点的原始报文，恢复轨迹连续性。",
    "P1（2 小时内）：核对 VEH-09 / VEH-22 等设备令牌映射与卡口配对规则；对 4 条越界与 3 条逆行调取视频复核。",
    "P2（1 工作日内）：补充高程与多径干扰标注，更新设备精度画像；其余中低风险纳入例行质量台账。",
    "",
    "## 第 14 章 · 复核方法与通过条件",
    "复核采用「原始采样 → 多源对齐 → 图谱回溯」三步法。通过条件包括：时间戳偏差小于 1 秒、设备身份唯一、轨迹回放与视频/雷达一致、图谱节点与异常编号一一对应。",
    "未满足任一条件时保持「待复核」状态，并在报告附录登记差异，不得直接出具行为定性结论。",
    "",
    "## 第 15 章 · 未决事项与补证需求",
    "1. 终端管理平台确认 VEH-09 与 VEH-22 的令牌归属。\n2. 平台运维导出 08:06 融合网关任务日志与校时变更记录。\n3. 研判席补充 3 条逆行折返对应路口的视频片段。\n4. 地图组提供北枢纽与沿河路段的高精度遮挡标注图层。",
    "",
    "## 第 16 章 · 指标与验收口径",
    "批次验收指标：轨迹完整性 ≥ 98%、身份映射唯一率 100%、时标一致性偏差 < 1s、高风险复核闭环率 100%。当前自动核验已覆盖 22 条，8 条待人工复核，2 条待补证。",
    "",
    "## 第 17 章 · 版本与引用链",
    "本报告绑定运行批次的所有 5 个步骤产物：quality-report、anomaly-register、pattern-clusters、feature-matrix、corridor-graph、corridor-timeline、risk-matrix、hypotheses、final-report、review-checklist。",
    "上游版本变化后应生成新的报告版本，并在附录 H 保留旧版引用，确保结论可追溯到当时的图谱快照。",
    "",
    "## 第 18 章 · 结论与签署",
    "综合判断：本批次异常以系统性观测问题为主，建议按 P0/P1/P2 顺序完成网关与身份映射修复后再评估行为类告警。报告提交研判席与平台运维联合会签，复核完成后归档。",
    "",
    "## 附录 A · 术语与缩略语",
    "AN：轨迹异常；R-CORE / R-NORTH / R-SOUTH：核心走廊 / 北枢纽 / 南支线；PAT：异常模式节点；COR：时空走廊节点；SRC：数据源节点；RSK：风险研判节点；CON：综合结论节点。",
    "",
    "## 附录 B · 数据源与字段字典",
    "北斗差分提供经纬度、高程与速度；视频卡口提供过车时间、车牌与航向；地面雷达提供目标连续性与回波强度；移动端回传提供终端令牌与状态。所有条目均含 id、type、time、object、desc、source、regionId、severity 字段。",
    "",
    "## 附录 C · 五层图谱节点清单",
    "第 0 层 32 个异常节点（AN-TRK-001 至 AN-TRK-032）；第 1 层 12 个模式节点（PAT-01 至 PAT-12）；第 2 层 3 个走廊节点（COR-01 至 COR-03）；第 3 层 4 个来源节点（SRC-01 至 SRC-04）；第 4 层 2 个风险节点（RSK-01 至 RSK-02）；第 5 层 1 个结论节点（CON-FINAL）。合计 54 个节点。",
    "",
    "## 附录 D · 高风险异常逐条复核表",
    highRows,
    "",
    "## 附录 E · 轨迹回放与缺测边界说明",
    "每条异常均附带 MapReplay 轨迹（分段插值或 GeoJSON 多线段），回放保留原始采样时间戳与缺测边界。断点区间不做隐式连接，便于复核人员识别真实轨迹缺口。",
    "",
    "## 附录 F · 自动核验与人工复核分界",
    "自动核验覆盖格式、时标、去重、坐标范围与图谱引用完整性（22 条）；人工复核覆盖身份归属、视频比对、围栏版本与行为定性（8 条）；待补证条目（2 条）在取得原始日志前不作结论。",
    "",
    "## 附录 G · 处置任务与责任人",
    "P0 由平台运维负责网关与校时；P1 由数据治理与研判席分别负责身份映射与现场复核；P2 由算法组与值班席负责精度画像和例行台账。所有任务在复核清单中留痕。",
    "",
    "## 附录 H · 修订与版本记录",
    "v1.0：基于 32 条轨迹异常、5 步深度分析与 54 节点五层图谱生成初始详细报告；后续补证完成后以 v1.1 追加复核结论并保留 v1.0 引用。",
  ].join("\n\n");

  const redPlan = [
    "## 第 0 章 · 独立复核视角",
    "本报告从对抗复核角度审视蓝方轨迹异常分析结论，重点检查公共前提是否稳固、高风险定性是否过早、以及图谱推断边是否具备独立证据。",
    "",
    "## 第 1 章 · 公共前提质疑",
    "H1（网关交接故障）虽覆盖 8 条以上异常，但 08:06 多源空窗也可能是同步任务调度而非故障。需核对同一时段其他未接入设备是否同样缺失，以排除选择性上报。",
    "",
    "## 第 2 章 · 高风险条目复核意见",
    "4 条越界侵入与 3 条逆行折返中，AN-TRK-016 与 AN-TRK-018 存在同区域坐标漂移记录，建议降级为「待补证」直至视频比对完成。AN-TRK-002 具备视频与北斗一致的速度突变证据，可维持高风险。",
    "",
    "## 第 3 章 · 图谱推断边审查",
    "第 3 层（数据源）到第 4 层（风险）及第 4 层到第 5 层的边均为推断边，不应作为自动化处置依据；需以人工确认的权重替换默认均分贡献。",
    "",
    "## 第 4 章 · 复核通过条件",
    "在设备令牌归属、网关日志、路口视频三项补证齐备前，不建议对任何终端采取限制措施；保持蓝方 P0 网关处置优先，暂停 P1 行为类定性。",
  ].join("\n\n");

  return {
    blue_plan: bluePlan,
    red_plan: redPlan,
    assessment: {
      consistency: "蓝方 32 条异常与台账、五层图谱（54 节点）及高风险清单引用一致；8 条身份/时标冲突已显式标记。",
      adversary: "红方指出 H1 需排除选择性上报，3 条越界/逆行受同区域漂移影响应暂缓定性；推断边不得直接驱动处置。",
      summary: "建议先执行 P0 网关与校时修复，再完成 P1 身份映射与视频复核；报告整体可作为详细研判底稿使用。",
    },
  };
}

export type LocalRun = {
  name: string;
  anomalies: unknown[];
  revisions: Map<string, number>;
};

export function localStatus(id: string, run: LocalRun) {
  const current = localSteps.find(step => !run.revisions.has(step.step_id));
  return {
    run_id: id, case_name: run.name, anomalies: run.anomalies,
    status: current ? "ready" : "done", current_step: current?.step_id ?? "",
    done_calls: run.revisions.size, total_calls: localSteps.length,
    steps: localSteps.map(step => ({ ...step, status: run.revisions.has(step.step_id) ? "done" : "pending" })),
  };
}

export function localStage(run: LocalRun, stepId: string): LocalStage {
  const revision = run.revisions.get(stepId) ?? 0;
  return buildLocalDemoStage(stepId, revision);
}
